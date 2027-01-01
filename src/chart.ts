// Draws a battlefield as an old hand-colored war map.
import { MAP, RIVER, distance, groundOf, randomFrom, type Ground } from './map';
import type { MapId } from './battlefields';

type Ink = [number, number, number];
const PAPER: Ink = [226, 208, 166], GRASS: Ink = [152, 166, 98], WOODS: Ink = [84, 106, 58], WATER: Ink = [98, 134, 148], ICE: Ink = [176, 198, 206], MARSH: Ink = [118, 138, 104], HILL: Ink = [188, 152, 98], HOLLOW: Ink = [92, 78, 52], SNOW: Ink = [226, 224, 214], SAND: Ink = [222, 190, 128], ROAD: Ink = [186, 150, 98], INK = '#4a3420';

export function drawChart(ground: Ground, width: number): HTMLCanvasElement {
  const height = Math.round((width * MAP.halfDepth) / MAP.halfWidth), scale = width / (MAP.halfWidth * 2);
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), pen = canvas.getContext('2d')!;
  const picture = pen.createImageData(width, height), random = randomFrom(9);
  const onMap = (x: number, y: number) => ({ x: x / scale - MAP.halfWidth, z: y / scale - MAP.halfDepth });
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = onMap(x + 0.5, y + 0.5), color: Ink = [...(ground.spec.snowy ? SNOW : ground.spec.desert ? SAND : GRASS)];
    const wash = (ink: Ink, amount: number) => { for (const i of [0, 1, 2]) color[i] += (ink[i] - color[i]) * amount; };
    const rise = ground.rise(p);
    wash(HILL, Math.min(0.55, rise * 0.1));
    if (ground.woodsDepth(p) > 1) wash(WOODS, 0.6);
    if (ground.marshDepth(p) < 1) wash(MARSH, (y % 4 < 2 ? 0.8 : 0.4));
    if (ground.iceDepth(p) < 1) wash(ICE, 0.85);
    if (ground.isInHollow(p)) wash(HOLLOW, 0.4);
    if (ground.toRoad(p) < 1.4 || ground.spec.town || ground.spec.span) wash(ROAD, 0.8);
    if (ground.toRiver(p) < RIVER.half || ground.overWater(p) > 0) wash(WATER, 0.9);
    // Light from the upper left, a line at every step up a hill, and the grain of the paper.
    const slope = ground.rise({ x: p.x + 1.2, z: p.z + 1.2 }) - ground.rise({ x: p.x - 1.2, z: p.z - 1.2 });
    let light = 1 + Math.max(-0.22, Math.min(0.2, slope * 0.16)) + (random() - 0.5) * 0.05;
    if (Math.floor(rise / 1.6) !== Math.floor(ground.rise({ x: p.x + 1 / scale, z: p.z + 1 / scale }) / 1.6)) light *= 0.78;
    const edge = Math.min(x, y, width - x, height - y) / (width * 0.09);
    light *= edge < 1 ? 0.78 + 0.22 * edge : 1; // darker toward the edges, as if by age
    picture.data.set([color[0] * light, color[1] * light, color[2] * light, 255], (y * width + x) * 4);
  }
  pen.putImageData(picture, 0, 0);
  pen.save();
  pen.scale(scale, scale);
  pen.translate(MAP.halfWidth, MAP.halfDepth);
  pen.fillStyle = '#38482acc';
  for (const tree of ground.trees) { pen.beginPath(); pen.arc(tree.x, tree.z, 1.5 * tree.size, 0, 7); pen.fill(); }
  for (const { from, to, earth, rampart } of ground.walls) { pen.strokeStyle = earth ? '#7a4a22' : INK; pen.lineWidth = rampart ? 2.4 : earth ? 1.7 : 0.7; pen.beginPath(); pen.moveTo(from.x, from.z); pen.lineTo(to.x, to.z); pen.stroke(); }
  pen.strokeStyle = INK;
  pen.lineWidth = 0.7;
  for (const b of ground.buildings) {
    pen.save();
    pen.translate(b.x, b.z);
    pen.rotate(-b.turn);
    pen.fillStyle = b.kind === 'tower' ? '#6b6357' : b.kind === 'church' ? '#5b2a22' : b.kind === 'pyramid' ? '#c79a55' : '#96432f';
    pen.fillRect(-b.halfWidth, -b.halfDepth, b.halfWidth * 2, b.halfDepth * 2);
    pen.strokeRect(-b.halfWidth, -b.halfDepth, b.halfWidth * 2, b.halfDepth * 2);
    pen.restore();
  }
  pen.fillStyle = '#c9b48c';
  for (const { from, to, kind } of ground.reaches) if (kind === 'bridge') { pen.beginPath(); pen.arc((from.x + to.x) / 2, (from.z + to.z) / 2, distance(from, to) / 2, 0, 7); pen.fill(); pen.stroke(); }
  pen.restore();
  return canvas;
}

/** A small picture of a map for its button. Nobody knows yet what a random one looks like. */
export function chartPicture(id: MapId, width: number): string {
  if (id !== 'random') return drawChart(groundOf(id), width).toDataURL();
  const canvas = Object.assign(document.createElement('canvas'), { width, height: Math.round((width * MAP.halfDepth) / MAP.halfWidth) }), pen = canvas.getContext('2d')!;
  pen.fillStyle = `rgb(${PAPER.join()})`;
  pen.fillRect(0, 0, width, canvas.height);
  pen.fillStyle = INK;
  pen.font = `700 ${Math.round(canvas.height * 0.7)}px Cinzel, Georgia, serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText('?', width / 2, canvas.height * 0.54);
  return canvas.toDataURL();
}
