// The title music: an original slow march in D minor for strings, horns, timpani and drums.
const BEAT = 60 / 76;
const BARS = 16;

// One chord to a bar, as notes for the strings (MIDI numbers).
const Dm = [38, 50, 57, 62, 65], Bb = [34, 46, 58, 62, 65], F = [41, 53, 57, 60, 65], Gm = [43, 50, 58, 62, 67], A = [33, 45, 57, 61, 64], C = [36, 48, 55, 60, 64];
const CHORDS = [Dm, Dm, Bb, F, Gm, Dm, A, A, Dm, C, Bb, F, Gm, A, Dm, Dm];
// The tune as [note, beats]. 0 is a rest.
const TUNE: [number, number][] = [
  [62, 2], [65, 1], [69, 1], [67, 1.5], [65, 0.5], [64, 1], [62, 1], [65, 2], [62, 1], [58, 1], [60, 3], [0, 1],
  [58, 1], [62, 1], [67, 2], [65, 1.5], [64, 0.5], [62, 2], [61, 1], [64, 1], [69, 2], [69, 3], [0, 1],
  [69, 2], [74, 2], [72, 1.5], [70, 0.5], [69, 1], [67, 1], [65, 1], [67, 1], [69, 1], [70, 1], [69, 3], [0, 1],
  [67, 1], [70, 1], [74, 2], [73, 1], [69, 1], [64, 1], [67, 1], [65, 1.5], [64, 0.5], [62, 2], [62, 4],
];
const SNARE = [0, 1, 1.5, 2, 3, 3.25, 3.5, 3.75];
const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12);

export class Music {
  private readonly out: GainNode;
  private readonly fade: GainNode;
  private readonly hall: ConvolverNode;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextPass = 0;
  private pass = 0;
  private playing = new Set<AudioScheduledSourceNode>();

  constructor(private readonly context: AudioContext, destination: AudioNode, echo: AudioBuffer, private readonly noise: AudioBuffer) {
    this.out = context.createGain();
    this.fade = context.createGain();
    this.hall = context.createConvolver();
    this.hall.buffer = echo;
    const wet = context.createGain();
    wet.gain.value = 0.5;
    this.fade.connect(this.out);
    this.fade.connect(this.hall).connect(wet).connect(this.out);
    this.out.connect(destination);
  }

  setLevel(level: number) { this.out.gain.setTargetAtTime(level, this.context.currentTime, 0.05); }

  play() {
    if (this.timer) return;
    this.silence();
    this.fade.gain.cancelScheduledValues(this.context.currentTime);
    this.fade.gain.setValueAtTime(0.0001, this.context.currentTime);
    this.fade.gain.exponentialRampToValueAtTime(1, this.context.currentTime + 1.5);
    this.nextPass = this.context.currentTime + 0.2;
    this.pass = 0;
    const schedule = () => {
      if (this.context.currentTime < this.nextPass - 1.5) return;
      this.arrange(this.nextPass, this.pass++);
      this.nextPass += BARS * 4 * BEAT;
    };
    schedule();
    this.timer = setInterval(schedule, 500);
  }

  stop() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    const now = this.context.currentTime;
    this.fade.gain.cancelScheduledValues(now);
    this.fade.gain.setTargetAtTime(0, now, 0.5);
    setTimeout(() => { if (!this.timer) this.silence(); }, 2500);
  }
  private silence() {
    for (const source of this.playing) source.stop();
    this.playing.clear();
  }

  /** Schedules one time through. Horns and strings take turns with the tune, and the drums build. */
  private arrange(start: number, pass: number) {
    const at = (beats: number) => start + beats * BEAT;
    const full = pass % 3 > 0;
    CHORDS.forEach((chord, bar) => {
      chord.forEach((note, voice) => this.strings(at(bar * 4), 4.25 * BEAT, note, voice === 0 ? 0.07 : 0.034));
      // A pulse in the low strings: long, short, short, long, long.
      for (const [beat, length] of [[0, 0.9], [1, 0.4], [1.5, 0.4], [2, 0.9], [3, 0.9]]) this.pluck(at(bar * 4 + beat), length * BEAT, chord[1], full ? 0.1 : 0.07);
      this.timpani(at(bar * 4), chord[0], full ? 0.5 : 0.3);
      if (bar % 4 === 3) for (let i = 0; i < 8; i++) this.timpani(at(bar * 4 + 2 + i * 0.25), chord[0], 0.1 + i * 0.045);
      if (full || bar >= 8) for (const beat of SNARE) this.snare(at(bar * 4 + beat), beat % 2 === 0 ? 0.11 : 0.055);
    });
    let beat = 0;
    for (const [note, length] of TUNE) {
      if (note) {
        if (pass % 2 === 0) this.horn(at(beat), length * BEAT, note, 0.15);
        else { this.strings(at(beat), length * BEAT * 1.05, note + 12, 0.075); this.horn(at(beat), length * BEAT, note - 12, 0.09); }
        if (pass % 3 === 2) this.horn(at(beat), length * BEAT, note + 12, 0.06);
      }
      beat += length;
    }
  }

  private voice(start: number, length: number, frequency: number, type: OscillatorType, detune: number, into: AudioNode) {
    const source = this.context.createOscillator();
    source.type = type;
    source.frequency.value = frequency;
    source.detune.value = detune;
    source.connect(into);
    this.run(source, start, start + length);
  }
  private run(source: AudioScheduledSourceNode, start: number, stop: number) {
    source.start(start);
    source.stop(stop);
    this.playing.add(source);
    source.onended = () => this.playing.delete(source);
  }
  private shaped(start: number, attack: number, hold: number, release: number, level: number): GainNode {
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + attack);
    gain.gain.setValueAtTime(level, start + Math.max(attack, hold));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(attack, hold) + release);
    gain.connect(this.fade);
    return gain;
  }
  private filter(type: BiquadFilterType, frequency: number, into: AudioNode, q = 0.7): BiquadFilterNode {
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    filter.connect(into);
    return filter;
  }

  private strings(start: number, length: number, note: number, level: number) {
    const body = this.filter('lowpass', 900 + note * 14, this.shaped(start, 0.28, length - 0.25, 0.5, level));
    for (const detune of [-9, 0, 8]) this.voice(start, length + 0.4, pitch(note), 'sawtooth', detune, body);
  }
  private pluck(start: number, length: number, note: number, level: number) {
    const body = this.filter('lowpass', 620, this.shaped(start, 0.03, 0.05, length, level));
    for (const detune of [-5, 5]) this.voice(start, length + 0.15, pitch(note), 'sawtooth', detune, body);
  }
  private horn(start: number, length: number, note: number, level: number) {
    const body = this.filter('lowpass', 500, this.shaped(start, 0.07, length * 0.82, 0.22, level), 1);
    body.frequency.setValueAtTime(420, start);
    body.frequency.exponentialRampToValueAtTime(1500, start + 0.12);
    body.frequency.exponentialRampToValueAtTime(850, start + length);
    for (const detune of [-4, 5]) this.voice(start, length + 0.3, pitch(note), 'sawtooth', detune, body);
    this.voice(start, length + 0.3, pitch(note), 'triangle', 0, body);
  }
  private timpani(start: number, note: number, level: number) {
    const skin = this.shaped(start, 0.006, 0.01, 0.9, level);
    this.voice(start, 1, pitch(note + 12), 'sine', 0, skin);
    this.voice(start, 1, pitch(note + 12) * 1.5, 'sine', 0, this.shaped(start, 0.004, 0.005, 0.3, level * 0.35));
  }
  private snare(start: number, level: number) {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.connect(this.filter('bandpass', 2300, this.shaped(start, 0.003, 0.004, 0.13, level), 0.6));
    this.run(source, start, start + 0.2);
  }
}
