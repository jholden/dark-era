// Sword clashes, musket drill, the bands and the victory fanfare are recordings from public/audio; everything else is synthesized here.
import { Music } from './music';
import { NATIONS, type Nation } from './protocol';

const HEARING = 75;
const BAND_HEARING = 85;
const MOST_VOICES = 34;
const CLASHES = 16, SCRAPES = 4, DRILLS = 6;
/** Each nation's band has its own march, with brass and drums recorded separately. */
type Stems = Record<'brass' | 'drums', { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }>;
export interface PlayingBand { nation: Nation; x: number; z: number; brass: boolean; drums: boolean }

export class Sound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private noise!: AudioBuffer;
  private hall!: ConvolverNode;
  private music: Music | null = null;
  private readonly recordings = new Map<string, AudioBuffer>();
  private readonly bands = new Map<Nation, Stems>();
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
    const names = [
      ...Array.from({ length: CLASHES }, (_, i) => `clash-${i + 1}`), ...Array.from({ length: SCRAPES }, (_, i) => `scrape-${i + 1}`),
      ...(['ready', 'aim'] as const).flatMap((step) => Array.from({ length: DRILLS }, (_, i) => `${step}-${i + 1}`)),
      'victory', 'cheer',
      ...Object.keys(NATIONS).flatMap((nation) => [`band-${nation}-brass`, `band-${nation}-drums`]),
    ];
    for (const name of names) void this.record(context, name);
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

  private async record(context: AudioContext, name: string) {
    const response = await fetch(`/audio/${name}.ogg`);
    if (!response.ok) throw new Error(`Missing recording ${name}`);
    this.recordings.set(name, await context.decodeAudioData(await response.arrayBuffer()));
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
    const v = this.at(x, z, 0.75, 1.2, Math.random() * 0.14);
    if (!v) return;
    const kind = Math.random(), hit = v.when + 0.07;
    this.swish(v.out, v.when);
    if (kind < 0.6) {
      this.replay(v.out, hit, `clash-${1 + Math.floor(Math.random() * CLASHES)}`, 1);
      if (Math.random() < 0.35) this.replay(v.out, hit + 0.13 + Math.random() * 0.12, `clash-${1 + Math.floor(Math.random() * CLASHES)}`, 0.6); // a quick answering parry
    } else if (kind < 0.75) this.replay(v.out, hit, `scrape-${1 + Math.floor(Math.random() * SCRAPES)}`, 0.8);
    else if (kind < 0.9) this.thud(v.out, hit);
    // Otherwise he swings and misses.
  }
  /** Plays a recording, a little faster or slower each time so it never sounds copied. */
  private replay(out: AudioNode, when: number, name: string, level: number) {
    const recording = this.recordings.get(name);
    if (!recording) return; // still loading
    const source = this.context!.createBufferSource(), gain = this.context!.createGain();
    source.buffer = recording;
    source.playbackRate.value = 0.9 + Math.random() * 0.22;
    gain.gain.value = level * (0.75 + Math.random() * 0.25);
    source.connect(gain).connect(out);
    source.start(when);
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
  /** Muskets being cocked, or the stock coming up into the shoulder. Two men a moment apart sound like a rank. */
  drill(x: number, z: number, step: 'ready' | 'aim') {
    for (let i = 0; i < 2; i++) {
      const v = this.at(x, z, step === 'ready' ? 0.55 : 0.5, 0.9, Math.random() * 0.28);
      if (!v) return;
      this.replay(v.out, v.when, `${step}-${1 + Math.floor(Math.random() * DRILLS)}`, 1);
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
  /** Horns, trumpets and drums, with the whole army roaring behind them. */
  victory() {
    const context = this.context;
    if (!context) return;
    for (const [name, level, delay] of [['victory', 0.95, 0], ['cheer', 0.5, 2.6], ['cheer', 0.6, 8]] as const) {
      const recording = this.recordings.get(name);
      if (!recording) continue; // still loading
      const source = context.createBufferSource(), gain = context.createGain();
      source.buffer = recording;
      gain.gain.value = level;
      source.connect(gain).connect(this.effects);
      source.start(context.currentTime + delay);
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
  /** Keeps each band's march playing from where the band is. Call every frame with those in sight. */
  playBands(playing: PlayingBand[]) {
    const context = this.context;
    if (!context) return;
    for (const { nation } of playing) if (!this.bands.has(nation)) this.strikeUp(context, nation);
    for (const [nation, stems] of this.bands) {
      const near = playing.filter((b) => b.nation === nation)
        .sort((a, b) => Math.hypot(a.x - this.ear.x, a.z - this.ear.z) - Math.hypot(b.x - this.ear.x, b.z - this.ear.z))[0];
      for (const part of ['brass', 'drums'] as const) {
        const { gain, pan } = stems[part];
        const far = near ? Math.hypot(near.x - this.ear.x, near.z - this.ear.z) / BAND_HEARING : 1;
        const loud = near?.[part] ? 0.62 * Math.max(0, 1 - far) ** 1.5 * (35 / (24 + this.ear.zoom * 0.5)) : 0;
        gain.gain.setTargetAtTime(loud, context.currentTime, 0.12);
        if (near) pan.pan.setTargetAtTime(Math.max(-0.7, Math.min(0.7, (near.x - this.ear.x) / 50)), context.currentTime, 0.12);
      }
    }
  }
  private strikeUp(context: AudioContext, nation: Nation) {
    const brass = this.recordings.get(`band-${nation}-brass`), drums = this.recordings.get(`band-${nation}-drums`);
    if (!brass || !drums) return; // still loading
    const begin = context.currentTime + 0.1; // together, so they stay in step
    const start = (buffer: AudioBuffer) => {
      const source = context.createBufferSource(), gain = context.createGain(), pan = context.createStereoPanner();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.value = 0;
      source.connect(gain).connect(pan).connect(this.effects);
      source.start(begin);
      return { source, gain, pan };
    };
    this.bands.set(nation, { brass: start(brass), drums: start(drums) });
  }
  /** Ends every march, so the next battle starts from the first bar. */
  stopBands() {
    for (const stems of this.bands.values()) for (const { source } of Object.values(stems)) source.stop();
    this.bands.clear();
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
