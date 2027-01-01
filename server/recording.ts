// Keeps a whole battle as if someone had watched both armies, so that the players can see it again once it is over.
import { deflateRawSync } from 'node:zlib';

const FRAMES = 20; // in each part, which is two seconds of battle

export class Recording {
  private parts: string[] = [];
  private frames: string[] = [];

  add(view: unknown) {
    this.frames.push(JSON.stringify(view));
    if (this.frames.length === FRAMES) this.pack();
  }
  private pack() {
    if (this.frames.length) this.parts.push(deflateRawSync(`[${this.frames.join()}]`, { level: 4 }).toString('base64'));
    this.frames = [];
  }
  /** All of it, in parts small enough to send one after another. */
  get all(): readonly string[] { this.pack(); return this.parts; }
}
