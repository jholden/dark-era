// Every sound is synthesized here, so the game needs no audio files.
import { Music } from './music';

const HEARING = 75;
const MOST_VOICES = 34;
/** The band's own quick march, in eighth notes (MIDI numbers, 0 for a rest). */
const MARCH = [
  70, 0, 70, 74, 77, 0, 74, 70, 75, 0, 75, 79, 77, 0, 0, 0, 74, 0, 74, 77, 82, 0, 77, 74, 75, 74, 72, 69, 70, 0, 0, 0,
  77, 0, 77, 79, 77, 0, 74, 70, 75, 0, 75, 77, 75, 0, 72, 69, 70, 74, 77, 82, 81, 0, 79, 77, 75, 74, 72, 69, 70, 0, 70, 0,
];
const MARCH_STEP = 0.26; // seconds to an eighth note
const DRUMMING = [1, 0.35, 0.6, 0.35, 0.9, 0.45, 0.65, 0.5];

export class Sound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private noise!: AudioBuffer;
  private hall!: ConvolverNode;
  private music: Music | null = null;
  private levels = { effects: 0.8, music: 0.6 };
  private voices = 0;
  private nextStep = 0;
  private nextBird = 0;
  muted = false;
  /** Where the camera looks and how far away it is. Sounds fade with distance from here. */
  ear = { x: 0, z: 0, zoom: 50 };

  /** Browsers only allow sound after a click, so call this from one. */
  start() {
    if (this.context) return void this.context.resume();
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 9;
    this.master.connect(limiter).connect(context.destination);
    this.noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.effects = context.createGain();
    this.effects.gain.value = this.levels.effects;
    this.effects.connect(this.master);
    // Echoes of a large open space.
    const echo = context.createBuffer(2, context.sampleRate * 2.6, context.sampleRate);
    for (const channel of [0, 1]) {
      const wave = echo.getChannelData(channel);
      for (let i = 0; i < wave.length; i++) wave[i] = (Math.random() * 2 - 1) * (1 - i / wave.length) ** 3.2;
    }
    this.hall = context.createConvolver();
    this.hall.buffer = echo;
    this.hall.connect(this.effects);
    this.breeze(context);
    this.music = new Music(context, this.master, echo, this.noise);
    this.music.setLevel(this.levels.music);
    if (this.wantsMusic) this.music.play();
  }

  private wantsMusic = false;
  playMusic(on: boolean) {
    this.wantsMusic = on;
    if (on) this.music?.play();
    else this.music?.stop();
  }
  /** Volumes from 0 to 1. */
  setLevels(effects: number, music: number) {
    this.levels = { effects, music };
    if (!this.context) return;
    this.effects.gain.setTargetAtTime(effects, this.context.currentTime, 0.05);
    this.music?.setLevel(music);
  }

  toggle(): boolean {
    this.muted = !this.muted;
    if (this.context) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.context.currentTime, 0.05);
    return this.muted;
  }

  /** Soft wind through the leaves, always running. */
  private breeze(context: AudioContext) {
    const source = context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const level = context.createGain();
    level.gain.value = 0.035;
    const swell = context.createOscillator(), depth = context.createGain();
    swell.frequency.value = 0.13;
    depth.gain.value = 0.018;
    swell.connect(depth).connect(level.gain);
    source.connect(filter).connect(level).connect(this.effects);
    source.start();
    swell.start();
  }

  /** An output placed on the battlefield, or null if it's too far away to hear or too much is playing. */
  private at(x: number, z: number, loudness: number, seconds: number, delay = 0): { out: AudioNode; when: number; far: number } | null {
    const context = this.context;
    if (!context || this.muted || context.state !== 'running' || this.voices >= MOST_VOICES) return null;
    const far = Math.hypot(x - this.ear.x, z - this.ear.z) / HEARING;
    if (far > 1) return null;
    const gain = context.createGain();
    gain.gain.value = loudness * (1 - far) ** 1.4 * (35 / (20 + this.ear.zoom * 0.6));
    const pan = context.createStereoPanner();
    pan.pan.value = Math.max(-0.8, Math.min(0.8, (x - this.ear.x) / 45));
    gain.connect(pan).connect(this.effects);
    this.voices++;
    setTimeout(() => { this.voices--; pan.disconnect(); }, (seconds + delay) * 1000 + 100);
    return { out: gain, when: context.currentTime + delay, far };
  }

  private burst(out: AudioNode, when: number, seconds: number, type: BiquadFilterType, from: number, to: number, level: number, q = 0.8) {
    const context = this.context!;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, when);
    filter.frequency.exponentialRampToValueAtTime(to, when + seconds);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + seconds);
    source.connect(filter).connect(gain).connect(out);
    source.start(when, Math.random());
    source.stop(when + seconds);
  }
  private tone(out: AudioNode, when: number, seconds: number, type: OscillatorType, from: number, to: number, level: number) {
    const context = this.context!;
    const source = context.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(from, when);
    source.frequency.exponentialRampToValueAtTime(to, when + seconds);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + seconds);
    source.connect(gain).connect(out);
    source.start(when);
    source.stop(when + seconds);
  }

  musket(x: number, z: number) {
    const v = this.at(x, z, 0.55, 0.7, Math.random() * 0.09);
    if (!v) return;
    this.burst(v.out, v.when, 0.05, 'highpass', 2600, 1500, 0.9 * (1 - v.far));
    this.burst(v.out, v.when, 0.22, 'bandpass', 1500 + Math.random() * 500, 320, 1);
    this.burst(v.out, v.when + 0.03, 0.6, 'lowpass', 700, 120, 0.35);
    this.tone(v.out, v.when, 0.13, 'sine', 170, 55, 0.7);
  }
  cannon(x: number, z: number) {
    const v = this.at(x, z, 1.5, 2.4);
    if (!v) return;
    this.burst(v.out, v.when, 0.14, 'lowpass', 3800, 500, 1);
    this.tone(v.out, v.when, 0.9, 'sine', 105, 28, 1.3);
    this.burst(v.out, v.when + 0.04, 2.2, 'lowpass', 460, 60, 0.75);
  }
  /** One exchange of blows. Real fights mix parries, scraping blades, misses and hits on wood and cloth. */
  clash(x: number, z: number) {
    const v = this.at(x, z, 0.42, 1, Math.random() * 0.14);
    if (!v) return;
    const kind = Math.random();
    this.swish(v.out, v.when);
    const hit = v.when + 0.07;
    if (kind < 0.45) {
      this.steel(v.out, hit, 1);
      if (Math.random() < 0.4) this.steel(v.out, hit + 0.1 + Math.random() * 0.09, 0.55); // a quick answering parry
    } else if (kind < 0.65) {
      this.steel(v.out, hit, 0.6);
      this.scrape(v.out, hit + 0.015);
    } else if (kind < 0.85) this.thud(v.out, hit);
    // Otherwise he swings and misses.
  }
  /** Two blades meeting. A steel bar rings at these uneven multiples, and the high ones die first. */
  private steel(out: AudioNode, when: number, force: number) {
    const context = this.context!;
    this.burst(out, when, 0.012, 'highpass', 5200, 3800, 0.9 * force);
    this.burst(out, when, 0.05, 'bandpass', 2900, 1700, 0.5 * force, 1.4);
    for (const blade of [430 + Math.random() * 170, 610 + Math.random() * 240]) {
      for (const [multiple, level, seconds] of [[1, 0.1, 0.13], [2.76, 0.24, 0.34], [5.4, 0.2, 0.25], [8.93, 0.11, 0.14], [13.34, 0.05, 0.07]]) {
        const ring = context.createOscillator(), gain = context.createGain();
        ring.frequency.value = blade * multiple * (0.99 + Math.random() * 0.02);
        const lasts = seconds * (0.7 + Math.random() * 0.6); // held blades ring only briefly
        gain.gain.setValueAtTime(level * force, when);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + lasts);
        ring.connect(gain).connect(out);
        ring.start(when);
        ring.stop(when + lasts);
      }
    }
  }
  /** One edge sliding down another. */
  private scrape(out: AudioNode, when: number) {
    const seconds = 0.2 + Math.random() * 0.16, pitch = 3000 + Math.random() * 900;
    this.burst(out, when, seconds, 'bandpass', pitch, pitch * 1.7, 0.5, 9);
    this.burst(out, when, seconds * 0.9, 'bandpass', pitch * 1.62, pitch * 2.4, 0.28, 12);
  }
  /** A blade cutting the air. */
  private swish(out: AudioNode, when: number) {
    this.burst(out, when, 0.13, 'bandpass', 700, 2100, 0.16, 1.6);
  }
  /** A blow landing on a coat, a pack or a musket stock. */
  private thud(out: AudioNode, when: number) {
    this.burst(out, when, 0.09, 'lowpass', 900, 160, 0.9);
    this.tone(out, when, 0.1, 'sine', 170, 75, 0.6);
    if (Math.random() < 0.5) this.burst(out, when, 0.035, 'bandpass', 1250, 800, 0.7, 5);
  }
  fall(x: number, z: number, horse: boolean) {
    const v = this.at(x, z, 0.5, 1.2);
    if (!v) return;
    // A short cry, then the body hitting the ground.
    const pitch = horse ? 620 : 150 + Math.random() * 90;
    const throat = this.context!.createBiquadFilter();
    throat.type = 'bandpass';
    throat.frequency.value = horse ? 1300 : 720;
    throat.Q.value = 1.6;
    throat.connect(v.out);
    this.tone(throat, v.when, horse ? 0.5 : 0.28, 'sawtooth', pitch * 1.25, pitch * 0.7, 0.5);
    this.burst(v.out, v.when + 0.55, 0.2, 'lowpass', 320, 70, 0.9);
  }
  /** Muskets coming up to the ready, or down to aim: wood, leather and the click of the lock. */
  drill(x: number, z: number) {
    for (let i = 0; i < 4; i++) {
      const v = this.at(x, z, 0.3, 0.15, Math.random() * 0.22);
      if (!v) return;
      this.burst(v.out, v.when, 0.045, 'bandpass', 2400 + Math.random() * 1500, 1300, 0.9, 4);
      this.tone(v.out, v.when, 0.05, 'triangle', 420, 190, 0.35);
    }
  }
  ramrod(x: number, z: number) {
    const v = this.at(x, z, 0.16, 0.3, Math.random() * 0.3);
    if (!v) return;
    for (const t of [0, 0.12]) this.burst(v.out, v.when + t, 0.09, 'bandpass', 3000, 5200, 0.7, 7);
  }
  /** A great war horn: stacked brass that swells, holds and falls away. */
  horn() {
    const context = this.context;
    if (!context || this.muted) return;
    const start = context.currentTime + 0.03;
    const throat = context.createBiquadFilter();
    throat.type = 'lowpass';
    throat.Q.value = 1.1;
    const level = context.createGain();
    level.gain.value = 0;
    throat.connect(level);
    level.connect(this.effects);
    level.connect(this.hall);
    for (const [at, pitch, length] of [[0, 87.3, 1.05], [1.15, 116.5, 2.9]]) {
      level.gain.setValueAtTime(0.0001, start + at);
      level.gain.exponentialRampToValueAtTime(0.3, start + at + 0.16);
      level.gain.setValueAtTime(0.32, start + at + length * 0.7);
      level.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
      throat.frequency.setValueAtTime(220, start + at);
      throat.frequency.exponentialRampToValueAtTime(1500, start + at + 0.28);
      throat.frequency.exponentialRampToValueAtTime(500, start + at + length);
      for (const [ratio, share, detune] of [[1, 0.6, -7], [1, 0.6, 8], [1.5, 0.34, 3], [2, 0.36, -4], [3, 0.14, 5]]) {
        const pipe = context.createOscillator(), share_ = context.createGain();
        pipe.type = 'sawtooth';
        pipe.frequency.setValueAtTime(pitch * ratio * 0.965, start + at);
        pipe.frequency.exponentialRampToValueAtTime(pitch * ratio, start + at + 0.14);
        pipe.detune.value = detune;
        share_.gain.value = share;
        pipe.connect(share_).connect(throat);
        pipe.start(start + at);
        pipe.stop(start + at + length);
      }
    }
  }
  /** One beat of the countdown. */
  beat() { this.drum([0, 0.12]); }
  /** A roar from the ranks as they break into a charge. */
  charge(x: number, z: number) {
    for (let i = 0; i < 7; i++) {
      const v = this.at(x, z, 0.3, 1.7, Math.random() * 0.25);
      if (!v) return;
      const mouth = this.context!.createBiquadFilter();
      mouth.type = 'bandpass';
      mouth.Q.value = 1.3;
      mouth.frequency.setValueAtTime(480, v.when);
      mouth.frequency.exponentialRampToValueAtTime(950, v.when + 0.35);
      mouth.connect(v.out);
      const pitch = 120 + Math.random() * 90;
      this.tone(mouth, v.when, 1.2 + Math.random() * 0.4, 'sawtooth', pitch, pitch * 1.28, 0.4);
    }
    const v = this.at(x, z, 0.12, 1.6);
    if (v) this.burst(v.out, v.when, 1.5, 'bandpass', 700, 1300, 0.7, 0.7);
  }

  /** Drum taps that answer your orders. */
  drum(beats: number[]) {
    const v = this.at(this.ear.x, this.ear.z, 0.4, 1.2);
    if (!v) return;
    for (const beat of beats) {
      this.burst(v.out, v.when + beat, 0.11, 'highpass', 1700, 1100, 0.45);
      this.tone(v.out, v.when + beat, 0.12, 'sine', 215, 130, 0.8);
    }
  }
  private marchNote = 0;
  private nextNote = 0;
  /** Plays the march for the nearest bands. Call every frame with those that can be heard. */
  band(now: number, bands: { x: number; z: number; drums: boolean; brass: boolean }[]) {
    if (now < this.nextNote) return;
    this.nextNote = now - this.nextNote > 1 ? now + MARCH_STEP : this.nextNote + MARCH_STEP; // keep time, or start afresh after a gap
    const step = this.marchNote++ % MARCH.length;
    for (const b of bands.slice(0, 2)) {
      if (b.drums) {
        const v = this.at(b.x, b.z, 0.34 * DRUMMING[step % DRUMMING.length], 0.2);
        if (v) {
          this.burst(v.out, v.when, 0.09, 'bandpass', 2300, 1500, 0.8);
          if (step % 4 === 0) this.tone(v.out, v.when, 0.17, 'sine', 120, 62, 1.1);
        }
      }
      const note = MARCH[step];
      if (!b.brass || !note) continue;
      const long = MARCH[(step + 1) % MARCH.length] === 0 ? 1.8 : 0.95;
      const v = this.at(b.x, b.z, 0.2, 0.7);
      if (!v) continue;
      const bell = this.context!.createBiquadFilter();
      bell.type = 'lowpass';
      bell.frequency.setValueAtTime(700, v.when);
      bell.frequency.exponentialRampToValueAtTime(2300, v.when + 0.05);
      bell.connect(v.out);
      // Trumpets on the tune, bugles a sixth below, horns at the octave.
      for (const [apart, level] of [[0, 0.5], [-9, 0.26], [-12, 0.36]]) {
        const pitch = 440 * 2 ** ((note + apart - 69) / 12);
        this.tone(bell, v.when, MARCH_STEP * long, 'sawtooth', pitch, pitch, level);
      }
    }
  }

  /** Marching feet and hooves. Call every frame with a few men who are moving nearby. */
  footsteps(now: number, walkers: { x: number; z: number; mounted: boolean }[]) {
    if (now >= this.nextStep && walkers.length) {
      this.nextStep = now + (walkers.some((w) => w.mounted) ? 0.13 : 0.24);
      for (const w of walkers.slice(0, 3)) {
        const v = this.at(w.x, w.z, w.mounted ? 0.3 : 0.13, 0.12, Math.random() * 0.05);
        if (!v) return;
        this.burst(v.out, v.when, w.mounted ? 0.09 : 0.07, 'lowpass', w.mounted ? 520 : 850, 130, 1);
      }
    }
    if (now >= this.nextBird) {
      this.nextBird = now + 3 + Math.random() * 7;
      const v = this.at(this.ear.x + (Math.random() - 0.5) * 60, this.ear.z - 20, 0.07, 1);
      if (v) for (let i = 0; i < 2 + Math.random() * 4; i++) this.tone(v.out, v.when + i * 0.14, 0.09, 'sine', 2900 + Math.random() * 1300, 3700 + Math.random() * 900, 0.6);
    }
  }
}
