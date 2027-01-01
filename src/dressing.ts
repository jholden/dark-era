// The craft in the buildings, for the highest graphics: every tile, slate, plank and block of stone, thatch and straw, ivy and flower boxes. It lies over the plainer houses that everyone sees.
import * as THREE from 'three';
import type { Building } from './battlefields';
import type { FogOfWar } from './fog';
import { WINDOW, groundHeight, houseSize, looksOf, roofsOf } from './landscape';
import { FLOOR_HEIGHT, MAP, randomFrom, type Ground } from './map';

type Piece = 'tile' | 'ridge' | 'block' | 'straw' | 'leaf';
const UP = new THREE.Vector3(0, 1, 0);

/** The shapes everything is put together from, each about one meter in size. */
function shapes(): Record<Piece, THREE.BufferGeometry> {
  // A clay tile, bowed across and thicker at its lower edge. It lies on x and z, and its lower edge is at +z.
  const tile = new THREE.PlaneGeometry(1, 1, 4, 1).rotateX(-Math.PI / 2), t = tile.attributes.position;
  for (let i = 0; i < t.count; i++) t.setY(i, 0.16 * Math.cos(t.getX(i) * Math.PI) + (t.getZ(i) > 0 ? 0.1 : 0));
  const lip = new THREE.PlaneGeometry(1, 0.14, 4, 1), l = lip.attributes.position;
  for (let i = 0; i < l.count; i++) l.setXYZ(i, l.getX(i), l.getY(i) + 0.03 + 0.16 * Math.cos(l.getX(i) * Math.PI), 0.5);
  const both = new THREE.BufferGeometry(), n = t.count;
  both.setAttribute('position', new THREE.Float32BufferAttribute([...t.array, ...l.array], 3));
  both.setIndex([...tile.index!.array, ...Array.from(lip.index!.array).map((v) => v + n)]);
  both.computeVertexNormals();
  const card = (points: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
  return {
    tile: both, ridge: new THREE.CylinderGeometry(0.5, 0.56, 1, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), block: new THREE.BoxGeometry(1, 1, 1),
    straw: card([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.3, 0.03, 0.5, -0.3, 0.03, 0.5]), leaf: card([0, 0, -0.5, 0.42, 0.06, -0.05, 0, 0, 0.5, -0.42, 0.06, -0.05]),
  };
}

export function dressBuildings(fog: FogOfWar, ground: Ground, relief: string | undefined): THREE.Mesh[] {
  const random = randomFrom(97), lists: Record<Piece, { matrix: THREE.Matrix4; color: THREE.Color }[]> = { tile: [], ridge: [], block: [], straw: [], leaf: [] };
  const base = new THREE.Matrix4(), turn = new THREE.Quaternion(), tip = new THREE.Euler(), at = new THREE.Vector3(), size = new THREE.Vector3();
  const vary = (hex: number, spread: number) => new THREE.Color(hex).multiplyScalar(1 - spread / 2 + random() * spread);
  /** Adds a piece to the building at hand: where it is, how it is turned about x, y and z, how big it is, and its color. `within` is something it lies on, like the slope of a roof. */
  const add = (piece: Piece, [x, y, z]: number[], [rx, ry, rz]: number[], [sx, sy, sz]: number[], color: THREE.Color, within?: THREE.Matrix4) => {
    const own = new THREE.Matrix4().compose(at.set(x, y, z), turn.setFromEuler(tip.set(rx, ry, rz, 'YXZ')), size.set(sx, sy, sz));
    if (within) own.premultiply(within);
    lists[piece].push({ matrix: own.premultiply(base), color });
  };

  /** Covers a wall with blocks in courses. `x` runs along it and it faces +z before `ry` turns it. Nothing is laid where `open` says so. */
  const courses = (from: number, to: number, low: number, high: number, out: number, ry: number, [long, tall]: [number, number], color: number, open: (x: number, y: number) => boolean, spread = 0.36, deep = 0.09) => {
    const face = new THREE.Matrix4().makeRotationY(ry);
    for (let row = 0, y = low; y + tall * 0.5 < high; row++, y += tall) for (let x = from - (row % 2 ? long / 2 : 0); x < to; ) {
      const own = long * (0.75 + random() * 0.5), a = Math.max(from, x), b = Math.min(to, x + own), middle = (a + b) / 2;
      x += own;
      if (b - a < 0.08 || open(middle, y + tall / 2)) continue;
      add('block', [middle, y + tall / 2, out + random() * 0.02], [0, 0, (random() - 0.5) * 0.02], [b - a - 0.025, tall - 0.025, deep], vary(color, spread), face);
    }
  };

  const coverRoofs = (b: Building) => {
    for (const { length, half, eaves, height, color, shift, turned } of roofsOf(b)) {
      const straight = base.clone();
      if (turned) base.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
      const slope = Math.atan2(height, half), long = Math.hypot(half, height) + 0.45, wide = length + 0.9, thatch = color === 0x9a8250 || color === 0x7b6a48, slate = color === 0x5f5a58 || color === 0x4c5358 || color === 0x4a5157;
      for (const s of [0, Math.PI]) {
        // On this slope, x runs along the ridge, z down to the eaves, and y stands up from it.
        const plane = new THREE.Matrix4().makeTranslation(shift, eaves + height, 0).multiply(new THREE.Matrix4().makeRotationY(s)).multiply(new THREE.Matrix4().makeRotationX(slope)).multiply(new THREE.Matrix4().makeTranslation(0, 0.215, 0));
        if (thatch) {
          const straws = Math.round(wide * long * 62);
          for (let i = 0; i < straws; i++) { const down = Math.min(long, random() * (long + 0.3)), edge = down > long - 0.35; add('straw', [(random() - 0.5) * wide, 0.02 + random() * 0.05 - (edge ? 0.05 : 0), down], [0.05 + random() * 0.1 + (edge ? 0.25 : 0), (random() - 0.5) * 0.5, (random() - 0.5) * 0.5], [0.035 + random() * 0.05, 1, 0.45 + random() * 0.5], vary(random() < 0.12 ? 0x7a7a4a : color, 0.7), plane); }
          for (let i = 0; i < wide * 9; i++) add('straw', [(random() - 0.5) * wide, 0.12 + random() * 0.05, (random() - 0.4) * 0.3], [0.12, (random() - 0.5) * 0.9, 0], [0.06, 1, 0.75], vary(color, 0.6), plane); // the ridge, bound over
          continue;
        }
        const [w, d] = slate ? [0.31, 0.27] : [0.23, 0.27], columns = Math.round(wide / w), rows = Math.round(long / d);
        for (let r = 0; r < rows; r++) for (let c = 0; c < columns + (r % 2); c++) {
          const x = -wide / 2 + (c + (r % 2 ? 0 : 0.5)) * (wide / columns), mossy = random() < 0.05 + 0.1 * (r / rows);
          if (Math.abs(x) > wide / 2) continue;
          const place = [x, 0.012 + random() * 0.012, (r + 0.55) * (long / rows)];
          if (slate) add('block', place, [0.075 + random() * 0.02, (random() - 0.5) * 0.05, 0], [w * 0.96, 0.024, d * 1.35], vary(mossy ? 0x5a6150 : color, 0.42), plane);
          else add('tile', place, [0.085, (random() - 0.5) * 0.06, (random() - 0.5) * 0.03], [w * 1.06, 0.3, d * 1.3], vary(mossy ? 0x6b6a45 : color, 0.55), plane);
        }
      }
      if (!thatch) for (let x = -wide / 2 + 0.2; x < wide / 2; x += 0.4) add('ridge', [shift + x, eaves + height + 0.13, 0], [0, 0, (random() - 0.5) * 0.04], [0.43, 0.3, 0.36], vary(slate ? 0x55585a : color, 0.4));
      base.copy(straight);
    }
  };

  /** Ivy that has climbed up from the foot of a wall. */
  const ivy = (x: number, out: number, ry: number, high: number, open: (x: number, y: number) => boolean) => {
    const face = new THREE.Matrix4().makeRotationY(ry);
    for (let vine = 0; vine < 9; vine++) {
      let vx = x + (random() - 0.5) * 1.2, vy = 0, way = (random() - 0.5) * 0.9;
      const reach = high * (0.45 + random() * 0.6);
      while (vy < reach) {
        vy += 0.05; way += (random() - 0.5) * 0.5; way *= 0.97; vx += Math.sin(way) * 0.05;
        if (open(vx, vy)) continue;
        for (let k = 0; k < 3; k++) { const s = 0.09 + random() * 0.09; add('leaf', [vx + (random() - 0.5) * 0.26, vy + (random() - 0.5) * 0.2, out + 0.03 + random() * 0.07], [Math.PI / 2 - 0.5 - random() * 0.5, (random() - 0.5) * 1.4, random() * 0.8 - 0.4], [s, s, s * 1.15], vary(random() < 0.06 ? 0x8a4a2a : 0x3f5f2a, 0.7), face); }
      }
    }
  };

  const none = () => false;
  for (const b of ground.buildings) {
    if (Math.abs(b.x) > MAP.halfWidth + 4 || Math.abs(b.z) > MAP.halfDepth + 4) continue; // too far off to see it
    const { kind, look, halfWidth: w, halfDepth: d } = b;
    base.compose(at.set(b.x, groundHeight(b.x, b.z), b.z), turn.setFromAxisAngle(UP, b.turn), size.set(1, 1, 1));
    if (kind === 'house') {
      const { tall, steep, chimney } = houseSize(b), { stony, shutter } = looksOf(b), openings = ground.openingsOf(b), { half, sill, top } = WINDOW;
      const isOpen = (wall: number) => (x: number, y: number) => openings.some((o) => o.wall === wall && Math.abs(x - (wall === 1 || wall === 2 ? -o.along : o.along)) < half + (shutter ? 0.62 : 0.2) && y > o.floor * FLOOR_HEIGHT + sill - 0.2 && y < o.floor * FLOOR_HEIGHT + top + 0.2) || (wall === 0 && Math.abs(x) < 0.62 && y < 2.25);
      coverRoofs(b);
      [[w, d], [w, d], [d, w], [d, w]].forEach(([long, out], wall) => {
        const ry = [0, Math.PI, Math.PI / 2, -Math.PI / 2][wall];
        courses(-long - 0.08, long + 0.08, -0.5, 0.52, out + 0.07, ry, [0.52, 0.26], 0x8f897c, isOpen(wall));
        if (stony) courses(-long, long, 0.52, tall, out, ry, [0.5, 0.27], 0x9c9484, isOpen(wall));
        // Where the plaster has come off, the bricks show.
        else for (let i = 0; i < 2; i++) if (random() < 0.45) { const cx = (random() - 0.5) * long * 1.7, cy = 0.75 + random() * (tall - 1.3), open = isOpen(wall), wide = 0.35 + random() * 0.45; courses(cx - wide, cx + wide, cy - 0.3, cy + 0.3, out - 0.03, ry, [0.24, 0.085], 0x9a5a42, (x, y) => open(x, y) || ((x - cx) / wide) ** 2 + ((y - cy) / 0.3) ** 2 > 0.75 + random() * 0.4, 0.4, 0.08); }
        for (const o of openings) if (o.wall === wall) {
          const x = wall === 1 || wall === 2 ? -o.along : o.along, up = o.floor * FLOOR_HEIGHT, face = new THREE.Matrix4().makeRotationY(ry);
          for (const s of [-1, 1]) for (let k = 0; k < 11; k++) add('block', [x + s * (half + 0.24), up + sill + 0.07 + (k * (top - sill - 0.1)) / 10, out + 0.1], [0.55, 0, 0], [0.31, 0.075, 0.018], vary(shutter, 0.35), face); // slats
          if (wall < 2 && !o.floor && look % 2 === 0) { // a box of flowers
            add('block', [x, up + sill - 0.14, out + 0.2], [0, 0, 0], [1.02, 0.17, 0.2], vary(0x6a4a30, 0.2), face);
            for (let k = 0; k < 60; k++) { const s = 0.06 + random() * 0.07, bloom = k % 3 === 0; add('leaf', [x + (random() - 0.5) * 1.02, up + sill - 0.05 + random() * (bloom ? 0.2 : 0.14), out + 0.2 + (random() - 0.5) * 0.24], [random() * 1.2 - 0.6, random() * 6, random() * 1.2 - 0.6], [s, s, s], vary(bloom ? [0xc23a3a, 0xe2b23a, 0xd9d3e8][(look + k) % 3] : 0x4a6b30, 0.5), face); }
          }
        }
        if (wall > 1 && (look + wall) % 3 === 0) ivy((random() - 0.5) * long, out + 0.02, ry, tall + steep * 0.5, isOpen(wall));
      });
      if (look % 5 === 1) ivy(-w * 0.95, d + 0.02, 0, tall, isOpen(0));
      // A worn step in front of the door.
      add('block', [0, 0.02, d + 0.4], [0, 0, 0], [1.3, 0.16, 0.55], vary(0x8f897c, 0.2));
      const c = [chimney, tall + steep * 0.81, -0.5];
      for (let row = 0; row < 25; row++) for (const [side, ry] of [[0, 0], [1, Math.PI / 2], [2, Math.PI], [3, -Math.PI / 2]]) for (let k = 0; k < 3; k++) {
        const off = (k - 1) * 0.255 + ((row + side) % 2 ? 0.06 : -0.06), face = new THREE.Matrix4().makeTranslation(c[0], c[1] - 1.15 + row * 0.094, c[2]).multiply(new THREE.Matrix4().makeRotationY(ry));
        add('block', [THREE.MathUtils.clamp(off, -0.27, 0.27), 0, 0.37], [0, 0, 0], [0.235, 0.078, 0.07], vary(row > 21 ? 0x4f3a30 : 0x8f5a45, 0.4), face);
      }
    } else if (kind === 'barn') {
      coverRoofs(b);
      const rise = 2.5, tall = 2.7, board = 0.21;
      for (const [long, out, ry] of [[w, d, 0], [w, d, Math.PI], [d, w, Math.PI / 2], [d, w, -Math.PI / 2]]) {
        const face = new THREE.Matrix4().makeRotationY(ry), gable = long === d && out === w, count = Math.round((long * 2) / board);
        for (let i = 0; i < count; i++) {
          const x = -long + ((i + 0.5) * long * 2) / count, high = gable ? tall + rise * (1 - Math.abs(x) / long) - 0.08 : tall;
          if (ry === Math.PI && Math.abs(x) < 1.45) { add('block', [x, 2.52, out + 0.03], [0, 0, 0], [board * 0.94, 0.4, 0.05], vary(0x6d553a, 0.5), face); continue; }
          const foot = 0.5 + random() * 0.08;
          add('block', [x, (foot + high) / 2, out + 0.03 + random() * 0.012], [0, 0, (random() - 0.5) * 0.008], [board * (0.9 + random() * 0.05), high - foot, 0.05], vary(random() < 0.1 ? 0x8a7a60 : 0x6d553a, 0.55), face);
        }
        courses(-long - 0.1, long + 0.1, -0.5, 0.58, out + 0.09, ry, [0.5, 0.27], 0x8f897c, ry === Math.PI ? (x) => Math.abs(x) < 1.5 : none);
      }
      for (const s of [-1, 1]) for (let i = 0; i < 6; i++) add('block', [s * 0.72 + (i - 2.5) * 0.222, 1.15, -d - 0.115], [0, 0, 0], [0.21, 2.26, 0.03], vary(0x4c3723, 0.4)); // the doors
    } else if (kind === 'hall') coverRoofs(b);
    else if (kind === 'church') {
      coverRoofs(b);
      const side = d * 0.92, tower = -w + side, nave = w * 2 - side * 2, middle = w - nave / 2, stone = 0xa9a08e, windows = (x: number, y: number) => [-0.32, 0, 0.32].some((k) => Math.abs(x - k * nave) < 0.6 && y > 1.3 && y < 4.35), towerHoles = (front: boolean) => (x: number, y: number) => (Math.abs(x) < 0.75 && y > 8 && y < 10.6 && front) || (front && Math.abs(x) < 0.95 && y < 3.5);
      for (const [ry, sign] of [[0, 1], [Math.PI, -1]]) { const face = (x: number) => sign * middle + x; courses(face(-nave / 2), face(nave / 2), 0, 5.2, d, ry, [0.62, 0.34], stone, (x, y) => windows(sign * (x - face(0)), y)); }
      courses(-d, d, 0, 5.2, w, Math.PI / 2, [0.62, 0.34], stone, none);
      for (const [ry, cx, out, front] of [[0, tower, side, true], [Math.PI, -tower, side, true], [-Math.PI / 2, 0, -tower + side, false], [Math.PI / 2, 0, tower + side, false]] as const) { const holes = towerHoles(front); courses(cx - side, cx + side, ry === Math.PI / 2 ? 5.4 : 0, 11.5, out, ry, [0.6, 0.34], stone, (x, y) => holes(x - cx, y) || Math.abs(y - 5.6) < 0.2); }
    }
  }
  base.identity();
  for (const { kind, x, z } of ground.props) if (kind === 'haystack') for (let i = 0; i < 1500; i++) {
    const t = random(), outline = [[1.3, 0], [1.5, 0.35], [1.35, 1.1], [0.8, 1.9], [0.2, 2.4]], along = t * 4, k = Math.min(3, Math.floor(along)), f = along - k, r = outline[k][0] + (outline[k + 1][0] - outline[k][0]) * f, y = outline[k][1] + (outline[k + 1][1] - outline[k][1]) * f, a = random() * Math.PI * 2, steep = Math.atan2(outline[k + 1][1] - outline[k][1], outline[k][0] - outline[k + 1][0]);
    add('straw', [x + Math.sin(a) * r, groundHeight(x, z) + y + 0.02, z + Math.cos(a) * r], [Math.min(1.45, steep) + (random() - 0.5) * 0.3, a + (random() - 0.5) * 0.5, (random() - 0.5) * 0.5], [0.025 + random() * 0.03, 1, 0.35 + random() * 0.5], vary(0xb5964c, 0.8));
  }

  const made = shapes(), grain = 'diffuseColor.rgb *= 0.78 + 0.3 * noise(vec2(vField.x + vField.z, vField.y * 1.4) * 7.0) + 0.2 * noise(vField.xz * 23.0 + vField.y * 17.0);';
  return (Object.keys(lists) as Piece[]).flatMap((piece) => {
    const list = lists[piece], thin = piece === 'straw' || piece === 'leaf';
    if (!list.length) return [];
    const mesh = new THREE.InstancedMesh(made[piece], fog.apply(new THREE.MeshStandardMaterial({ roughness: piece === 'leaf' ? 0.6 : 0.9, side: thin || piece === 'tile' ? THREE.DoubleSide : THREE.FrontSide }), { relief, color: thin ? undefined : grain, litFromAbove: thin }), list.length);
    list.forEach(({ matrix, color }, i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, color); });
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return [mesh];
  });
}
