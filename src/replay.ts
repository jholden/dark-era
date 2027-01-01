// A battle that is over, shown again from the beginning.
import type { BattleView } from './protocol';
import { TICK } from './sim';

async function unpack(data: string): Promise<BattleView[]> {
  const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).json();
}

export class Replay {
  speed = 1;
  paused = false;
  private readonly frames: BattleView[] = [];
  private unpacking: Promise<void> = Promise.resolve();
  private whole = false; // whether all of it has arrived
  private at = 0; // the next frame to show
  private clock = 0; // in frames

  /** Takes in the next part of it. They come in order, and so they are unpacked. */
  add(data: string, last: boolean) {
    this.unpacking = this.unpacking.then(async () => { this.frames.push(...await unpack(data)); this.whole = last; });
  }
  get isReady() { return this.frames.length > 0; }
  get isOver() { return this.whole && this.at >= this.frames.length; }
  /** How much of the battle is over, from 0 to 1, and its time. */
  get progress() { return this.frames.length ? this.at / this.frames.length : 0; }
  get seconds() { return this.frames[Math.max(0, this.at - 1)]?.time ?? 0; }
  /** How fast everything should move right now. */
  get tempo() { return this.paused || this.isOver || this.at >= this.frames.length ? 0 : this.speed; }

  /** Shows what happened in the time that has passed. */
  advance(dt: number, show: (view: BattleView) => void) {
    if (!this.paused) this.clock = Math.min(this.frames.length, this.clock + (dt * this.speed) / TICK);
    while (this.at < this.clock) show(this.frames[this.at++]);
  }
  restart() { this.at = this.clock = 0; this.paused = false; }
}
