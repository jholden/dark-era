// The title music: the Allegretto of Beethoven's Seventh Symphony. It is long, so it streams instead of loading whole.
export class Music {
  private readonly out: GainNode;
  private readonly fade: GainNode;
  private readonly player = new Audio('/audio/title.ogg');

  constructor(private readonly context: AudioContext, destination: AudioNode) {
    this.out = context.createGain();
    this.fade = context.createGain();
    this.fade.gain.value = 0;
    this.player.loop = true;
    context.createMediaElementSource(this.player).connect(this.fade).connect(this.out).connect(destination);
  }

  setLevel(level: number) { this.out.gain.setTargetAtTime(level, this.context.currentTime, 0.05); }

  play() {
    // A browser refuses until the first click, which tries again.
    if (this.player.paused) this.player.play().catch(() => {});
    this.fade.gain.setTargetAtTime(1, this.context.currentTime, 0.8);
  }

  stop() {
    this.fade.gain.setTargetAtTime(0, this.context.currentTime, 0.5);
    setTimeout(() => { if (this.fade.gain.value < 0.05) { this.player.pause(); this.player.currentTime = 0; } }, 2500);
  }
}
