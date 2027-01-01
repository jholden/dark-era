// Gunshots, shouted orders, sword clashes, musket drill, horns, drums and bands are recordings from public/audio; everything else is synthesized here.
import { Music } from './music';
import { NATIONS, type Nation } from './protocol';

const HEARING = 75;
const BAND_HEARING = 85;
const MOST_VOICES = 56;
const GUNSHOTS = {
  musket: { takes: 8, level: 0.6, seconds: 1.5, delay: 0.09 }, rifle: { takes: 4, level: 0.6, seconds: 1.5, delay: 0.09 }, cannon: { takes: 4, level: 1.4, seconds: 3.6, delay: 0 },
};
const RAIN_LEVEL = 0.3; // soft enough to stay behind the battle
const CLASHES = 16, SCRAPES = 4, DRILLS = 6, SHOUTS = 3, CRIES = 12, YELLS = 10, BIRDS = 6;
const FEW_MEN = 10, MOST_WALKERS = 12; // up to so many men yell with a voice of their own, and the steps of so many are heard
/** Each nation's band has its own march, with brass and drums recorded separately. */
type Stems = Record<'brass' | 'drums', { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }>;
export interface PlayingBand { nation: Nation; x: number; z: number; brass: boolean; drums: boolean }

export class Sound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private noise!: AudioBuffer;
  private music: Music | null = null;
  private readonly recordings = new Map<string, AudioBuffer>();
  private readonly bands = new Map<Nation, Stems>();
  private levels = { effects: 0.8, music: 0.6 };
  private voices = 0;
  private stepped = new Map<number, number>();
  private nextBird = 0;
  muted = false;
  /** Silences the battlefield, for the battles behind the menus. */
  quiet = false;
  /** Where the camera looks and how far away it is. Sounds fade with distance from here. */
  ear = { x: 0, z: 0, zoom: 50, turned: 0 };
  /** How far to the player's right something is. */
  private toRight(x: number, z: number) { return (x - this.ear.x) * Math.cos(this.ear.turned) - (z - this.ear.z) * Math.sin(this.ear.turned); }

  /** Browsers only allow sound after a click, so call this from one. */
  start() {
    if (this.context) {
      if (this.context.state === 'running') return;
      void this.context.resume();
      if (this.wantsMusic) this.music?.play();
      return;
    }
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
    this.breeze(context);
    this.gale = this.hiss(context, 'bandpass', 480, 1.1);
    const names = [
      ...Array.from({ length: CLASHES }, (_, i) => `clash-${i + 1}`), ...Array.from({ length: SCRAPES }, (_, i) => `scrape-${i + 1}`),
      ...(['ready', 'aim'] as const).flatMap((step) => Array.from({ length: DRILLS }, (_, i) => `${step}-${i + 1}`)),
      ...Object.entries(GUNSHOTS).flatMap(([kind, { takes }]) => Array.from({ length: takes }, (_, i) => `${kind}-${i + 1}`)),
      ...Array.from({ length: CRIES }, (_, i) => `cry-${i + 1}`), ...Array.from({ length: YELLS }, (_, i) => `yell-${i + 1}`), ...Array.from({ length: BIRDS }, (_, i) => `bird-${i + 1}`), 'rain', 'thunder', 'victory', 'cheer', 'horn', 'beat', 'order-roll',
      ...['charge', ...[...new Set(Object.values(NATIONS).map(({ language }) => language))].flatMap((language) => [`march-${language}`, `fire-${language}`])]
        .flatMap((order) => Array.from({ length: SHOUTS }, (_, i) => `order-${order}-${i + 1}`)),
      ...Object.keys(NATIONS).flatMap((nation) => [`band-${nation}-brass`, `band-${nation}-drums`]),
    ];
    for (const name of names) void this.record(context, name);
    this.music = new Music(context, this.master);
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

  toggle() {
    this.muted = !this.muted;
    if (this.context) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.context.currentTime, 0.05);
  }

  private async record(context: AudioContext, name: string) {
    const response = await fetch(`/audio/${name}.ogg`);
    if (!response.ok) throw new Error(`Missing recording ${name}`);
    this.recordings.set(name, await context.decodeAudioData(await response.arrayBuffer()));
  }

  /** Rain on the ground, or a howling wind, from 0 to 1. */
  setWeather(storm: number, dry: boolean) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const recording = this.recordings.get('rain');
    if (!this.rain && recording && storm > 0 && !dry) {
      const source = this.context.createBufferSource();
      this.rain = this.context.createGain();
      this.rain.gain.value = 0;
      Object.assign(source, { buffer: recording, loop: true });
      source.connect(this.rain).connect(this.effects);
      source.start();
    }
    this.rain?.gain.setTargetAtTime(dry ? 0 : storm * RAIN_LEVEL, now, 0.8);
    this.gale.gain.setTargetAtTime(dry ? storm * 0.11 : 0, now, 0.5);
  }
  private rain: GainNode | null = null;
  private gale!: GainNode;
  /** A sound that never stops, made from filtered noise. */
  private hiss(context: AudioContext, type: BiquadFilterType, frequency: number, q: number): GainNode {
    const source = context.createBufferSource(), filter = context.createBiquadFilter(), level = context.createGain();
    source.buffer = this.noise;
    source.loop = true;
    Object.assign(filter, { type });
    filter.frequency.value = frequency;
    filter.Q.value = q;
    level.gain.value = 0;
    source.connect(filter).connect(level).connect(this.effects);
    source.start();
    return level;
  }
  /** Thunder rolling in from far away, a little different each time. */
  thunder(delay: number) {
    const recording = this.recordings.get('thunder');
    if (!this.context || !recording || this.quiet) return;
    const source = this.context.createBufferSource(), gain = this.context.createGain();
    source.buffer = recording;
    source.playbackRate.value = 0.75 + Math.random() * 0.25;
    gain.gain.value = 0.5;
    source.connect(gain).connect(this.effects);
    source.start(this.context.currentTime + delay);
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
    if (!context || this.muted || this.quiet || context.state !== 'running' || this.voices >= MOST_VOICES) return null;
    const far = Math.hypot(x - this.ear.x, z - this.ear.z) / HEARING;
    if (far > 1) return null;
    const gain = context.createGain();
    gain.gain.value = loudness * (1 - far) ** 1.4 * (35 / (20 + this.ear.zoom * 0.6));
    const pan = context.createStereoPanner();
    pan.pan.value = Math.max(-0.8, Math.min(0.8, this.toRight(x, z) / 45));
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

  /** A shot from the field: a musket's boom, the sharper crack of a rifle, or a cannon. */
  gunshot(kind: keyof typeof GUNSHOTS, x: number, z: number) {
    const { takes, level, seconds, delay } = GUNSHOTS[kind];
    const v = this.at(x, z, level, seconds, Math.random() * delay);
    if (v) this.replay(v.out, v.when, `${kind}-${1 + Math.floor(Math.random() * takes)}`, 1);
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
  /** Steel on steel, as the blow is knocked aside. */
  parry(x: number, z: number) {
    const v = this.at(x, z, 0.6, 1.2, 0.15);
    if (v) this.replay(v.out, v.when, `clash-${1 + Math.floor(Math.random() * CLASHES)}`, 0.8);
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
  /** A stone wall coming down. */
  /** A letter torn down the middle: many small rips that grow louder, and the last one. */
  tear() {
    if (!this.context) return;
    const now = this.context.currentTime, out = this.context.createGain();
    out.gain.value = 0.5;
    out.connect(this.effects);
    for (let i = 0; i < 26; i++) this.burst(out, now + (i / 26) ** 0.8 * 0.5 + Math.random() * 0.012, 0.03, 'bandpass', 2600 + Math.random() * 2600, 1900, 0.16 + (i / 26) * 0.3, 1.4);
    this.burst(out, now + 0.1, 0.45, 'highpass', 2600, 5200, 0.16);
    this.burst(out, now + 0.53, 0.09, 'bandpass', 3000, 900, 0.6, 1.2);
  }
  timber(x: number, z: number) {
    const v = this.at(x, z, 0.7, 1.4);
    if (!v) return;
    for (let i = 0; i < 7; i++) this.burst(v.out, v.when + (i / 7) ** 0.7 * 1.5 + Math.random() * 0.08, 0.05, 'bandpass', 1500 - i * 110, 500, 0.35 + i * 0.05, 4); // the wood cracks
    this.burst(v.out, v.when + 1.3, 0.7, 'highpass', 1800, 3200, 0.25); // the leaves rush down
    this.burst(v.out, v.when + 1.85, 0.5, 'lowpass', 260, 50, 1.3);
  }
  rubble(x: number, z: number) {
    const v = this.at(x, z, 0.7, 1.4);
    if (!v) return;
    for (let i = 0; i < 9; i++) {
      const when = v.when + (i / 9) ** 1.5 * 0.9 + Math.random() * 0.06;
      this.burst(v.out, when, 0.12, 'bandpass', 700 + Math.random() * 900, 240, 0.9 - i * 0.07, 2.5);
      this.burst(v.out, when, 0.16, 'lowpass', 380, 90, 0.8 - i * 0.06);
    }
  }
  /** A man cries out as he is hit, then his body strikes the ground. */
  fall(x: number, z: number, cries: boolean) {
    const v = this.at(x, z, 0.5, 1.5, Math.random() * 0.2);
    if (!v) return;
    if (cries) this.replay(v.out, v.when, `cry-${1 + Math.floor(Math.random() * CRIES)}`, 0.9);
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
  /** The horn that opens a battle. */
  horn() { this.announce('horn', 0.8); }
  /** Horns, trumpets and drums, with the whole army roaring behind them. */
  victory() {
    this.announce('victory', 0.95);
    this.announce('cheer', 0.5, 2.6);
    this.announce('cheer', 0.6, 8);
  }
  /** One beat of the countdown. */
  beat() { this.announce('beat', 0.8); }
  /** The shouted order, or the drum, that passes your order to the men. */
  order(kind: 'march' | 'fire' | 'roll', nation: Nation) {
    const take = 1 + Math.floor(Math.random() * SHOUTS);
    if (kind === 'roll') this.announce('order-roll', 0.045);
    else if (kind === 'fire') this.announce(`order-fire-${NATIONS[nation].language}-${take}`, 0.065);
    else this.announce(`order-march-${NATIONS[nation].language}-${take}`, 0.045); // you give this one often, so it stays below the others
  }
  /** Men yell as they charge: one voice for each of a few men, and the roar of a crowd for each legion. */
  charge(men: number, legions: number) {
    const some = (count: number, level: number, last: number) => { for (let i = 0; i < count; i++) this.announce(`yell-${1 + Math.floor(Math.random() * YELLS)}`, level * (0.7 + Math.random() * 0.3), i ? Math.random() * last : 0, 0.88 + Math.random() * 0.2); };
    if (men <= FEW_MEN) return some(men, 0.075 / Math.sqrt(men) ** 0.7, 0.45);
    for (let i = 0; i < Math.min(3, Math.max(1, legions)); i++) this.announce(`order-charge-${1 + ((i + Math.floor(Math.random() * SHOUTS)) % SHOUTS)}`, 0.07, i * (0.15 + Math.random() * 0.25));
    some(2, 0.035, 0.6);
  }
  /** Plays a recording that belongs to no place on the field. */
  private announce(name: string, level: number, delay = 0, speed = 1) {
    const recording = this.recordings.get(name);
    if (!this.context || !recording) return; // still loading
    const source = this.context.createBufferSource(), gain = this.context.createGain();
    source.buffer = recording;
    source.playbackRate.value = speed;
    gain.gain.value = level;
    source.connect(gain).connect(this.effects);
    source.start(this.context.currentTime + delay);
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
        if (near) pan.pan.setTargetAtTime(Math.max(-0.7, Math.min(0.7, this.toRight(near.x, near.z) / 50)), context.currentTime, 0.12);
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

  /** A bird sings somewhere around you now and then. Call every frame while birds would. */
  birdsong(now: number) {
    if (now < this.nextBird) return;
    if (this.nextBird) {
      const v = this.at(this.ear.x + (Math.random() - 0.5) * 60, this.ear.z - 20, 0.25, 5);
      if (v) this.replay(v.out, v.when, `bird-${1 + Math.floor(Math.random() * BIRDS)}`, 1);
    }
    this.nextBird = now + 20 + Math.random() * 10;
  }

  /** One sound for each foot or hoof that comes down near the camera, so a single man sounds like one. `steps` counts how many he has taken. */
  footsteps(walkers: { id: number; x: number; z: number; mounted: boolean; steps: number }[]) {
    const near = walkers.map((w) => ({ ...w, away: Math.hypot(w.x - this.ear.x, w.z - this.ear.z) })).sort((a, b) => a.away - b.away).slice(0, MOST_WALKERS), before = this.stepped;
    this.stepped = new Map(near.map(({ id, steps }) => [id, steps]));
    for (const { id, x, z, mounted, steps } of near) {
      if ((before.get(id) ?? steps) === steps) continue;
      const v = this.at(x, z, mounted ? 0.3 : 0.13, 0.12, Math.random() * 0.03);
      if (!v) return;
      this.burst(v.out, v.when, mounted ? 0.09 : 0.07, 'lowpass', (mounted ? 520 : 850) * (0.85 + Math.random() * 0.3), 130, 1);
    }
  }
}
