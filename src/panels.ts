// The war map in the corner, and a card for each of your legions.
import type { Figure } from './army';
import { drawChart } from './chart';
import { MAP, type Ground, type Mark, type Point } from './map';
import { isMounted, type Side, type SlotType } from './sim';

const SHAKEN_BELOW = 50; // morale at which a legion's card warns you that it fights worse
const CHART_WIDTH = 460; // drawn at twice its size on screen, so it stays sharp

export class WarMap {
  private chart: HTMLCanvasElement | null = null;
  private readonly pen: CanvasRenderingContext2D;

  /** `go` moves the camera, `march` sends the selected men there. */
  constructor(private readonly canvas: HTMLCanvasElement, go: (p: Point) => void, march: (p: Point) => void) {
    canvas.width = CHART_WIDTH;
    canvas.height = (CHART_WIDTH * MAP.halfDepth) / MAP.halfWidth;
    this.pen = canvas.getContext('2d')!;
    const at = (event: PointerEvent): Point => {
      const box = canvas.getBoundingClientRect();
      return { x: ((event.clientX - box.left) / box.width - 0.5) * MAP.halfWidth * 2, z: ((event.clientY - box.top) / box.height - 0.5) * MAP.halfDepth * 2 };
    };
    canvas.onpointerdown = (event) => {
      if (event.button === 2) return march(at(event));
      canvas.setPointerCapture(event.pointerId);
      go(at(event));
    };
    canvas.onpointermove = (event) => { if (event.buttons & 1) go(at(event)); };
    canvas.oncontextmenu = (event) => event.preventDefault();
  }

  setGround(ground: Ground) { this.chart = drawChart(ground, CHART_WIDTH); }
  /** Craters, and what sappers have built, are marked for the rest of the battle. */
  addMarks(marks: Mark[]) {
    const pen = this.chart?.getContext('2d');
    if (!pen) return;
    pen.fillStyle = '#4a342055';
    for (const { x, z, raised, bridge, planks, battered } of marks) {
      if (battered || (planks && !planks.sinks)) continue;
      if (raised) { pen.strokeStyle = '#7a4a22'; pen.lineWidth = 3; pen.beginPath(); pen.moveTo(...this.place(raised.from.x, raised.from.z)); pen.lineTo(...this.place(raised.to.x, raised.to.z)); pen.stroke(); continue; }
      if (bridge || planks) { const at = this.place((planks ?? { x, z }).x, (planks ?? { x, z }).z); pen.save(); pen.fillStyle = bridge ? '#a9834f' : '#62868f'; pen.beginPath(); pen.arc(...at, 6, 0, 7); pen.fill(); pen.restore(); continue; }
      pen.beginPath(); pen.arc(...this.place(x, z), 3.4, 0, 7); pen.fill();
    }
  }
  private place(x: number, z: number): [number, number] { return [(x / MAP.halfWidth / 2 + 0.5) * this.canvas.width, (z / MAP.halfDepth / 2 + 0.5) * this.canvas.height]; }

  draw(men: Figure[], side: Side, seat: number, selected: Set<number>, view: Point[]) {
    const { pen } = this;
    if (!this.chart) return;
    pen.drawImage(this.chart, 0, 0);
    let you: Figure | undefined;
    for (const f of men) {
      const own = f.recruit.side === side, size = f.recruit.role === 'gun' ? 8 : isMounted(f.recruit.type) ? 7 : 5, [x, y] = this.place(f.x, f.z);
      if (own && f.recruit.role === 'leader' && f.recruit.seat === seat) you = f;
      pen.fillStyle = own ? (selected.has(f.recruit.id) ? '#fff6d8' : f.routing ? '#8b93a0' : f.recruit.seat === seat ? '#1d3f7d' : '#4d8fcf') : '#a11d1a';
      pen.fillRect(x - size / 2, y - size / 2, size, size);
    }
    if (you) {
      const [x, y] = this.place(you.x, you.z);
      pen.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 5 : 12, a = (i * Math.PI) / 5 - Math.PI / 2; pen.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      pen.closePath();
      pen.fillStyle = '#f2c14e';
      pen.strokeStyle = '#2a1c0c';
      pen.lineWidth = 2;
      pen.fill();
      pen.stroke();
    }
    // What the camera sees.
    pen.beginPath();
    for (const p of view) pen.lineTo(...this.place(p.x, p.z));
    pen.closePath();
    pen.strokeStyle = '#fff3cfcc';
    pen.lineWidth = 2.5;
    pen.stroke();
  }
}

interface Card { button: HTMLButtonElement; most: number; men: HTMLElement; morale: HTMLElement; count: HTMLElement; doing: HTMLElement }
export class LegionCards {
  private readonly cards = new Map<number, Card>();
  constructor(private readonly box: HTMLElement, private readonly pick: (regiment: number, add: boolean) => void, private readonly visit: (regiment: number) => void) {}

  clear() { this.cards.clear(); this.box.replaceChildren(); }

  /** `morale` is from 0 to 100 for each regiment. */
  show(men: Figure[], selected: Set<number>, morale: Map<number, number>, picture: (man: Figure) => string, names: Record<SlotType, { name: string }>) {
    const legions = new Map<number, Figure[]>();
    for (const f of men) if (f.recruit.type !== 'general') legions.set(f.recruit.regiment, [...(legions.get(f.recruit.regiment) ?? []), f]);
    for (const [id, own] of legions) if (!this.cards.has(id)) {
      const type = own[0].recruit.type as SlotType, button = Object.assign(document.createElement('button'), { type: 'button', className: 'legion', title: `${names[type].name}. Click to select, double-click to go there` });
      button.innerHTML = '<em></em><b></b><i class="men"><u></u></i><i class="morale"><u></u></i>';
      button.style.backgroundImage = picture(own[0]);
      button.onclick = (event) => { this.pick(id, event.shiftKey); button.blur(); };
      button.ondblclick = () => this.visit(id);
      this.box.append(button);
      const [doing, count] = [button.querySelector('em')!, button.querySelector('b')!], [bar, heart] = button.querySelectorAll('u');
      this.cards.set(id, { button, most: 0, men: bar, morale: heart, count, doing });
    }
    for (const [id, card] of this.cards) {
      const own = legions.get(id) ?? [], alive = own.filter((f) => f.recruit.role !== 'gun'), part = (test: (f: Figure) => boolean) => alive.filter(test).length / (alive.length || 1);
      card.most = Math.max(card.most, alive.length);
      const heart = morale.get(id) ?? 0, runs = part((f) => f.routing) > 0.5;
      const doing = !alive.length ? 'Lost' : runs ? 'Running' : part((f) => f.pose === 'strike' || f.pose === 'charge') > 0.25 ? 'Fighting' : heart < SHAKEN_BELOW ? 'Shaken' : part((f) => f.pose === 'reload') > 0.4 ? 'Loading' : '';
      if (card.doing.textContent !== doing) card.doing.textContent = doing;
      if (card.count.textContent !== String(alive.length)) card.count.textContent = String(alive.length);
      card.men.style.width = `${(alive.length / card.most) * 100}%`;
      card.morale.style.width = `${heart}%`;
      card.button.disabled = !alive.length || runs;
      card.button.className = `legion${alive.length ? '' : ' lost'}${runs ? ' runs' : ''}${heart < SHAKEN_BELOW && alive.length ? ' shaken' : ''}${doing === 'Fighting' ? ' fights' : ''}${own.some((f) => selected.has(f.recruit.id)) ? ' chosen' : ''}`;
    }
  }
}
