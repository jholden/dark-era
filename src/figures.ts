// Sculpts the soldiers, horses and guns. Figures face +z, stand on y = 0 and are about 1.8 tall.
import type * as THREE from 'three';
import type { Nation } from './protocol';
import { ball, bend, hoop, limb, merge, pad, posable, turned, vec, type V3 } from './shapes';

/** Every figure has these poses, in this order. The first is the base; the rest are blended in. */
export const FIGURE_POSES = ['march', 'ready', 'aim', 'reload', 'strike', 'strideLeft', 'strideRight', 'fallen'] as const;
type FigurePose = (typeof FIGURE_POSES)[number];
export type FigureKind = 'infantry' | 'infantryFlag' | 'cavalry' | 'cavalryFlag' | 'crew';

interface Uniform { coat: number; front: number; trim: number; legs: number; boots: number; hat: number; plume: number; cloth: number; horse: number }
const UNIFORMS: Record<Nation, Uniform> = {
  france: { coat: 0x24386b, front: 0xf0ebdd, trim: 0xb3262b, legs: 0xf0ebdd, boots: 0x201d1c, hat: 0x1c1b1d, plume: 0xc42a2c, cloth: 0x234a35, horse: 0x5b3820 },
  britain: { coat: 0xa3262b, front: 0xa3262b, trim: 0xd0ac4a, legs: 0x8d9096, boots: 0x26221f, hat: 0x1c1b1d, plume: 0xf3efe4, cloth: 0x27386e, horse: 0x3f2a1c },
};
const SKIN = 0xd6a07c, LEATHER = 0xefe9da, BRASS = 0xd8a93c, STEEL = 0xb9bec6, WOOD = 0x6a4023, DARK = 0x1f1a18;

/** What the hands do in each pose. A long tool runs from `butt` in direction `along`; hands grip it. */
interface Hold { butt: V3; along: V3; right: number | V3; left: number | V3; lean?: number; tilt?: V3 }
const MUSKET: Record<FigurePose, Hold> = (() => {
  const march: Hold = { butt: [0.2, 0.93, 0.13], along: [0.02, 1, -0.16], left: 0.03, right: [-0.31, 0.87, 0.04] };
  return {
    march, strideLeft: march, strideRight: march,
    ready: { butt: [0.03, 0.86, 0.27], along: [-0.06, 1, 0.12], right: 0.3, left: 0.68 },
    aim: { butt: [-0.15, 1.45, 0.08], along: [0.03, 0.01, 1], right: 0.3, left: 0.74, lean: 0.05, tilt: [-0.05, -0.02, 0.03] },
    reload: { butt: [0.1, 0.03, 0.34], along: [-0.04, 1, 0.04], left: 1.18, right: [0.03, 1.68, 0.4] },
    strike: { butt: [-0.2, 1.02, -0.22], along: [0.12, 0.08, 1], right: 0.34, left: 0.82, lean: 0.12 },
    fallen: { butt: [-0.62, 0.35, -0.09], along: [-0.12, 1, 0], right: [-0.52, 1.15, -0.03], left: [0.55, 1.72, -0.03] },
  };
})();
const POLE: Record<FigurePose, Hold> = (() => {
  const carry: Hold = { butt: [-0.02, 0.86, 0.27], along: [0, 1, 0], right: 0.2, left: 0.58 };
  return {
    march: carry, ready: carry, aim: carry, reload: carry, strike: carry, strideLeft: carry, strideRight: carry,
    fallen: { butt: [-0.5, 0.3, -0.09], along: [-0.1, 1, 0], right: [-0.5, 1.15, -0.03], left: [0.55, 1.6, -0.03] },
  };
})();
const SABER: Record<FigurePose, Hold> = (() => {
  const carry: Hold = { butt: [-0.3, 1.06, 0.3], along: [-0.02, 1, -0.12], right: 0.02, left: [0.08, 1.06, 0.34] };
  return {
    march: carry, ready: carry, aim: carry, reload: carry, strideLeft: carry, strideRight: carry, fallen: { ...carry, right: 0.02 },
    strike: { butt: [-0.34, 1.62, 0.42], along: [0.1, 0.25, 1], right: 0.02, left: [0.08, 1.06, 0.34], lean: 0.16 },
  };
})();

/** Where a flag's cloth meets its pole, relative to the bearer's feet (or his horse's). */
export const FLAG_TOP: Record<'foot' | 'horse', V3> = { foot: [-0.02, 3.72, 0.27], horse: [-0.02, 4.47, 0.27] };
const POLE_LENGTH = 2.95;

const along = (hold: Hold, distance: number): V3 =>
  vec(hold.butt).addScaledVector(vec(hold.along).normalize(), distance).toArray() as V3;
const grip = (hold: Hold, hand: number | V3): V3 => (typeof hand === 'number' ? along(hold, hand) : hand);

function musket(hold: Hold): THREE.BufferGeometry[] {
  const at = (d: number, drop = 0): V3 => { const p = along(hold, d); return [p[0], p[1] - drop * Math.abs(hold.along[2]), p[2] - drop * Math.abs(hold.along[1])]; };
  return [
    limb([at(0, 0.05), at(0.18, 0.03), at(0.36), at(1.3)], [0.045, 0.036, 0.024, 0.017], WOOD, { sides: 7, rings: 9 }),
    limb([at(0.38, -0.02), at(1.48, -0.02)], [0.014, 0.011], STEEL, { sides: 6, rings: 2 }),
    limb([at(1.46, -0.02), at(1.88, -0.02)], [0.009, 0.002], 0xdfe4ea, { sides: 5, rings: 2 }),
    ball(at(0.4, -0.03), [0.025, 0.03, 0.025], STEEL, 5),
  ];
}
function flagPole(hold: Hold, nation: Nation): THREE.BufferGeometry[] {
  const tip = along(hold, POLE_LENGTH + 0.1);
  const finial = nation === 'france'
    // The imperial eagle: body, spread wings and head.
    ? [
      ball(tip, [0.06, 0.1, 0.05], BRASS, 7), ball([tip[0], tip[1] + 0.11, tip[2] + 0.03], [0.035, 0.035, 0.045], BRASS, 6),
      limb([[tip[0] + 0.04, tip[1], tip[2]], [tip[0] + 0.13, tip[1] + 0.1, tip[2]], [tip[0] + 0.17, tip[1] - 0.05, tip[2]]], [0.03, 0.035, 0.008], BRASS, { sides: 6, rings: 5 }),
      limb([[tip[0] - 0.04, tip[1], tip[2]], [tip[0] - 0.13, tip[1] + 0.1, tip[2]], [tip[0] - 0.17, tip[1] - 0.05, tip[2]]], [0.03, 0.035, 0.008], BRASS, { sides: 6, rings: 5 }),
    ]
    : [limb([along(hold, POLE_LENGTH), along(hold, POLE_LENGTH + 0.1), along(hold, POLE_LENGTH + 0.28)], [0.015, 0.045, 0.004], BRASS, { sides: 7, rings: 6 })];
  return [limb([along(hold, 0), along(hold, POLE_LENGTH)], [0.02, 0.018], WOOD, { sides: 7, rings: 2 }), ...finial];
}
function saber(hold: Hold): THREE.BufferGeometry[] {
  const curve = (d: number, back: number): V3 => { const p = along(hold, d); return [p[0], p[1] + back * hold.along[2], p[2] - back * hold.along[1]]; };
  return [
    limb([along(hold, -0.06), along(hold, 0.08)], [0.022, 0.02], DARK, { sides: 6, rings: 2 }),
    hoop(along(hold, 0.09), 0.045, 0.012, BRASS),
    limb([along(hold, 0.1), curve(0.5, 0.02), curve(0.95, 0.12)], [0.02, 0.019, 0.004], 0xdfe4ea, { sides: 6, rings: 7, flatten: 0.3 }),
  ];
}
function rammer(hold: Hold): THREE.BufferGeometry[] {
  return [
    limb([along(hold, 0), along(hold, 1.75)], [0.017, 0.017], WOOD, { sides: 6, rings: 2 }),
    limb([along(hold, 1.7), along(hold, 1.92)], [0.05, 0.05], 0xd9d3c4, { sides: 8, rings: 3 }),
  ];
}

/** Body from the waist up, with arms reaching for whatever is held. */
function upperBody(u: Uniform, hold: Hold, nation: Nation, hat: 'shako' | 'helmet', pack: boolean): THREE.BufferGeometry[] {
  const lean = hold.lean ?? 0;
  const tilt = hold.tilt ?? [0, 0, 0];
  const torso = [
    turned([[0.02, 0.87], [0.186, 0.835], [0.183, 0.87], [0.168, 0.95], [0.146, 1.05], [0.165, 1.2], [0.19, 1.33], [0.178, 1.43], [0.09, 1.5], [0.065, 1.54]], u.coat, { depth: 0.74, steps: 22 }),
    ...(u.front === u.coat ? [] : [ball([0, 1.25, 0.052], [0.118, 0.205, 0.104], u.front, 14)]),
    // White cross belts, a waist belt and a high collar.
    hoop([0, 1.2, 0], 0.252, 0.017, LEATHER, [0, 0, 0.86], [1, 1.6, 0.6]),
    hoop([0, 1.2, 0], 0.254, 0.017, LEATHER, [0, 0, -0.86], [1, 1.6, 0.6]),
    ball([0, 1.2, 0.153], [0.028, 0.034, 0.012], BRASS, 6),
    hoop([0, 1.49, 0], 0.078, 0.028, u.trim, [0, 0, 0], [1, 1.3, 0.9]),
    // Coat tails with turned-back corners.
    ...[-1, 1].flatMap((s) => [
      limb([[s * 0.075, 0.95, -0.085], [s * 0.095, 0.76, -0.125], [s * 0.085, 0.58, -0.135]], [0.075, 0.07, 0.035], u.coat, { flatten: 0.42 }),
      limb([[s * 0.04, 0.78, -0.15], [s * 0.055, 0.6, -0.158]], [0.022, 0.028], u.trim, { sides: 6, rings: 3, flatten: 0.4 }),
      ball([s * 0.215, 1.435, 0], [0.078, 0.034, 0.07], u.trim, 8),
    ]),
    pad([-0.19, 0.88, -0.07], [0.1, 0.13, 0.17], DARK),
    ...(pack ? [
      pad([0, 1.23, -0.205], [0.29, 0.29, 0.13], 0x6b4a33),
      limb([[-0.16, 1.41, -0.2], [0.16, 1.41, -0.2]], [0.058, 0.058], 0xa8a294, { rings: 4 }),
    ] : []),
  ];
  const head = [
    ball([0, 1.655, 0.005], [0.094, 0.122, 0.106], SKIN, 13),
    ball([0, 1.63, 0.105], [0.018, 0.026, 0.026], SKIN, 6),
    ball([0, 1.565, 0.05], [0.052, 0.034, 0.048], SKIN, 7),
    ...[-1, 1].flatMap((s) => [
      ball([s * 0.036, 1.665, 0.095], [0.013, 0.01, 0.01], DARK, 5),
      limb([[s * 0.086, 1.7, 0.03], [s * 0.09, 1.62, 0.035], [s * 0.075, 1.58, 0.05]], [0.016, 0.017, 0.008], 0x4a3020, { sides: 6, rings: 4 }),
      limb([[0, 1.608, 0.112], [s * 0.032, 1.6, 0.104]], [0.009, 0.005], 0x4a3020, { sides: 5, rings: 3 }),
    ]),
    ball([0, 1.665, -0.03], [0.099, 0.11, 0.095], 0x4a3020, 9),
    ...(hat === 'shako' ? shako(u, nation) : helmet(nation)),
  ];
  for (const g of head) g.translate(...tilt);
  if (lean) for (const g of [...torso, ...head]) g.translate(0, -0.9, 0).rotateX(lean * 1.5).translate(0, 0.9, 0);

  const arm = (side: 1 | -1, hand: V3) => {
    const shoulder: V3 = [side * 0.205, 1.41, lean * 0.7];
    const elbow = bend(shoulder, hand, 0.31, 0.3, [side * 0.7, -0.8, -0.25]);
    const wrist = vec(elbow).lerp(vec(hand), 0.86).toArray() as V3;
    const cuff = vec(elbow).lerp(vec(hand), 0.68).toArray() as V3;
    return [
      limb([shoulder, vec(shoulder).lerp(vec(elbow), 0.5).toArray() as V3, elbow, wrist], [0.074, 0.066, 0.056, 0.046], u.coat, { rings: 12 }),
      limb([cuff, wrist], [0.055, 0.057], u.trim, { rings: 2 }),
      ball(hand, [0.042, 0.05, 0.046], SKIN, 7),
    ];
  };
  return [...torso, ...head, ...arm(-1, grip(hold, hold.right)), ...arm(1, grip(hold, hold.left))];
}

function shako(u: Uniform, nation: Nation): THREE.BufferGeometry[] {
  const top = nation === 'france' ? 0.142 : 0.118;
  return [
    turned([[0.104, 1.7], [0.108, 1.74], [top - 0.012, 1.9], [top, 1.955], [top - 0.012, 1.97], [0.001, 1.965]], u.hat, { steps: 16 }),
    ball([0, 1.715, 0.085], [0.09, 0.011, 0.068], 0x0f0f10, 8),
    hoop([0, 1.725, 0], 0.108, 0.01, BRASS),
    ball([0, 1.82, 0.108], [0.042, 0.05, 0.018], BRASS, 7),
    // White cords looped across the front.
    limb([[-0.115, 1.89, 0.02], [0, 1.79, 0.128], [0.115, 1.89, 0.02]], [0.009, 0.01, 0.009], LEATHER, { sides: 5, rings: 9 }),
    ...(nation === 'france'
      ? [ball([0, 1.99, 0.1], [0.035, 0.035, 0.035], u.plume, 7), limb([[0, 2, 0.1], [0, 2.1, 0.1], [0, 2.21, 0.09]], [0.022, 0.036, 0.012], u.plume, { rings: 6 })]
      : [limb([[0.105, 1.9, 0.04], [0.112, 2.0, 0.04]], [0.024, 0.03], 0xc42a2c, { rings: 4 }), limb([[0.112, 2.0, 0.04], [0.112, 2.13, 0.035]], [0.032, 0.012], u.plume, { rings: 4 })]),
  ];
}
function helmet(nation: Nation): THREE.BufferGeometry[] {
  const [shell, crest] = nation === 'france' ? [BRASS, 0x15120f] : [0x1d1c1f, 0x2a211b];
  return [
    turned([[0.112, 1.68], [0.118, 1.73], [0.108, 1.81], [0.06, 1.87], [0.001, 1.885]], shell, { steps: 14, depth: 1.12 }),
    ball([0, 1.7, 0.1], [0.085, 0.012, 0.06], shell, 8),
    limb([[0, 1.79, 0.13], [0, 1.95, 0.06], [0, 1.94, -0.08], [0, 1.78, -0.16]], [0.028, 0.05, 0.05, 0.028], crest, { rings: 12, flatten: 0.8 }),
    ...(nation === 'france'
      ? [limb([[0, 1.86, -0.14], [0, 1.68, -0.21], [0, 1.44, -0.19]], [0.04, 0.045, 0.012], crest, { rings: 8 })]
      : [limb([[0.1, 1.78, 0.02], [0.13, 1.95, 0.0], [0.12, 2.06, -0.02]], [0.018, 0.028, 0.01], 0xf3efe4, { rings: 6 })]),
  ];
}

const FEET: Record<FigurePose, { left: V3; right: V3 }> = (() => {
  const stand = { left: [0.095, 0.09, 0.02] as V3, right: [-0.095, 0.09, 0] as V3 };
  const braced = { left: [0.11, 0.09, 0.2] as V3, right: [-0.12, 0.09, -0.18] as V3 };
  return {
    march: stand, ready: stand, aim: braced, reload: stand,
    strike: { left: [0.1, 0.09, 0.36], right: [-0.13, 0.1, -0.3] },
    strideLeft: { left: [0.09, 0.11, 0.36], right: [-0.09, 0.2, -0.34] },
    strideRight: { left: [0.09, 0.2, -0.34], right: [-0.09, 0.11, 0.36] },
    fallen: { left: [0.24, 0.12, 0.02], right: [-0.12, 0.24, 0.2] },
  };
})();

function legs(u: Uniform, feet: { left: V3; right: V3 }): THREE.BufferGeometry[] {
  return ([[1, feet.left], [-1, feet.right]] as const).flatMap(([side, ankle]) => {
    const hip: V3 = [side * 0.085, 0.9, 0];
    const knee = bend(hip, ankle, 0.42, 0.42, [0, 0, 1]);
    const calf = vec(knee).lerp(vec(ankle), 0.35).toArray() as V3;
    return [
      limb([hip, vec(hip).lerp(vec(knee), 0.5).toArray() as V3, knee, calf], [0.092, 0.084, 0.062, 0.062], u.legs, { rings: 10 }),
      limb([vec(knee).lerp(vec(ankle), 0.18).toArray() as V3, calf, ankle], [0.078, 0.072, 0.046], u.boots, { rings: 8 }),
      limb([[ankle[0], ankle[1] - 0.03, ankle[2] - 0.04], [ankle[0], ankle[1] - 0.045, ankle[2] + 0.15]], [0.046, 0.036], u.boots, { rings: 5, flatten: 1 }),
    ];
  });
}

// --- Horses

const SADDLE = 0.75; // how much higher a rider sits than a man stands
interface Stance { front: [V3, V3]; hind: [V3, V3] }
const STANCES: Record<'stand' | 'reach' | 'gather', Stance> = {
  stand: { front: [[0.17, 0.09, 0.52], [-0.17, 0.09, 0.5]], hind: [[0.18, 0.09, -0.78], [-0.18, 0.09, -0.74]] },
  reach: { front: [[0.16, 0.42, 1.08], [-0.16, 0.6, 0.98]], hind: [[0.17, 0.32, -1.32], [-0.17, 0.2, -1.22]] },
  gather: { front: [[0.16, 0.2, 0.18], [-0.16, 0.42, 0.3]], hind: [[0.17, 0.2, -0.2], [-0.17, 0.32, -0.34]] },
};
function horse(u: Uniform, stance: Stance): THREE.BufferGeometry[] {
  const coat = u.horse, mane = 0x1d1511;
  const leg = (hip: V3, hoof: V3, pole: V3) => {
    const joint = bend(hip, hoof, 0.56, 0.6, pole);
    const fetlock = vec(joint).lerp(vec(hoof), 0.85).toArray() as V3;
    return [
      limb([hip, vec(hip).lerp(vec(joint), 0.5).toArray() as V3, joint, fetlock], [0.17, 0.115, 0.062, 0.045], coat, { rings: 13 }),
      limb([fetlock, [hoof[0], hoof[1] - 0.03, hoof[2] + 0.02]], [0.05, 0.068], 0x17120f, { rings: 3 }),
    ];
  };
  return [
    limb([[0, 1.32, -0.86], [0, 1.36, -0.55], [0, 1.27, -0.05], [0, 1.3, 0.42], [0, 1.36, 0.66]], [0.23, 0.315, 0.3, 0.31, 0.2], coat, { sides: 14, rings: 18, flatten: 1.08 }),
    limb([[0, 1.38, 0.5], [0, 1.7, 0.78], [0, 2.02, 0.98]], [0.25, 0.17, 0.118], coat, { sides: 11, rings: 9 }),
    limb([[0, 2.03, 0.93], [0, 1.97, 1.13], [0, 1.78, 1.4]], [0.122, 0.108, 0.066], coat, { sides: 10, rings: 9 }),
    ball([0, 1.77, 1.41], [0.062, 0.055, 0.06], 0x2a1d16, 7),
    ...[-1, 1].flatMap((s) => [
      limb([[s * 0.06, 2.1, 0.94], [s * 0.075, 2.24, 0.95]], [0.034, 0.007], coat, { sides: 6, rings: 4 }),
      ball([s * 0.093, 2.0, 1.1], [0.016, 0.022, 0.024], 0x0c0908, 6),
      limb([[s * 0.1, 1.88, 1.25], [s * 0.2, 1.75, 0.85], [s * 0.1, 1.83, 0.36]], [0.011, 0.011, 0.011], 0x2b1a12, { sides: 5, rings: 7 }),
      // Stirrup leathers.
      limb([[s * 0.33, 1.5, 0.05], [s * 0.37, 1.02, 0.12]], [0.014, 0.014], 0x2b1a12, { sides: 5, rings: 3 }),
    ]),
    hoop([0, 1.88, 1.25], 0.1, 0.012, 0x2b1a12, [1.0, 0, 0]),
    limb([[0, 2.17, 0.98], [0, 1.98, 0.76], [0, 1.7, 0.54], [0, 1.58, 0.36]], [0.045, 0.085, 0.09, 0.03], mane, { rings: 12, flatten: 0.42 }),
    limb([[0, 1.5, -1.03], [0, 1.38, -1.26], [0, 0.98, -1.34], [0, 0.62, -1.28]], [0.05, 0.085, 0.1, 0.02], mane, { rings: 12 }),
    // Saddlecloth with a colored edge, and the saddle.
    ball([0, 1.36, -0.24], [0.352, 0.3, 0.5], u.trim, 18), ball([0, 1.385, -0.24], [0.366, 0.288, 0.455], u.cloth, 18),
    limb([[0, 1.64, -0.34], [0, 1.6, -0.08], [0, 1.68, 0.17]], [0.13, 0.17, 0.09], 0x3c2417, { rings: 8, flatten: 0.55 }),
    ...leg([0.15, 1.24, 0.48], stance.front[0], [0, 0, 1]), ...leg([-0.15, 1.24, 0.48], stance.front[1], [0, 0, 1]),
    ...leg([0.17, 1.26, -0.68], stance.hind[0], [0, 0, -1]), ...leg([-0.17, 1.26, -0.68], stance.hind[1], [0, 0, -1]),
  ];
}
function riderLegs(u: Uniform): THREE.BufferGeometry[] {
  return [1, -1].flatMap((s) => [
    limb([[s * 0.09, 0.9, -0.05], [s * 0.27, 0.88, 0.12], [s * 0.36, 0.7, 0.24]], [0.1, 0.094, 0.07], u.legs, { rings: 9 }),
    limb([[s * 0.36, 0.72, 0.24], [s * 0.38, 0.5, 0.17], [s * 0.38, 0.3, 0.1]], [0.074, 0.072, 0.05], u.boots, { rings: 8 }),
    limb([[s * 0.38, 0.27, 0.07], [s * 0.38, 0.26, 0.26]], [0.046, 0.035], u.boots, { rings: 4 }),
  ]);
}

export function sculptFigure(nation: Nation, kind: FigureKind): THREE.BufferGeometry {
  const u = { ...UNIFORMS[nation] };
  const mounted = kind === 'cavalry' || kind === 'cavalryFlag';
  if (kind === 'crew') Object.assign(u, { coat: 0x22305c, front: 0x22305c, legs: nation === 'france' ? 0x22305c : 0x8d9096, trim: nation === 'france' ? 0xb3262b : 0xb3262b });
  if (mounted) Object.assign(u, nation === 'france' ? { coat: 0x2c5a3f, front: 0xb3262b } : { coat: 0x26386c, front: 0xf0ebdd, legs: 0xe9e4d6 });

  return posable(FIGURE_POSES.map((pose) => {
    const hold = (kind.endsWith('Flag') ? POLE : kind === 'cavalry' ? SABER : MUSKET)[pose];
    const tool = kind.endsWith('Flag') ? flagPole(hold, nation) : kind === 'cavalry' ? saber(hold) : kind === 'crew' ? rammer(hold) : musket(hold);
    const man = [...upperBody(u, hold, nation, mounted ? 'helmet' : 'shako', kind === 'infantry'), ...tool];
    if (!mounted) return merge([...man, ...legs(u, FEET[pose])]);
    const stance = pose === 'strideLeft' ? 'reach' : pose === 'strideRight' || pose === 'fallen' ? 'gather' : 'stand';
    return merge([merge([...man, ...riderLegs(u)]).translate(0, SADDLE, 0), ...horse(u, STANCES[stance])]);
  }));
}

/** A bronze field gun on its carriage. The muzzle points along +z. */
export function sculptGun(nation: Nation): THREE.BufferGeometry {
  const paintwork = nation === 'france' ? 0x5d6b46 : 0x6c7682;
  const iron = 0x2c2c30;
  const barrel = [
    turned([[0.001, -0.98], [0.055, -0.96], [0.06, -0.9], [0.045, -0.87], [0.16, -0.82], [0.172, -0.78], [0.16, -0.74], [0.15, -0.2], [0.162, -0.16], [0.15, -0.12], [0.125, 0.75], [0.14, 0.8], [0.155, 0.9], [0.13, 0.95], [0.075, 0.95], [0.07, 0.7]], 0xc08f3a, { sides: 22 }),
    limb([[-0.27, -0.1, 0], [0.27, -0.1, 0]], [0.045, 0.045], 0xc08f3a, { rings: 3 }),
  ].map((g) => g.rotateX(Math.PI / 2 - 0.05).translate(0, 1.0, 0.25));
  const wheels = [-1, 1].flatMap((s) => {
    const spokes = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return limb([[0, Math.cos(a) * 0.08, Math.sin(a) * 0.08], [0, Math.cos(a) * 0.62, Math.sin(a) * 0.62]], [0.034, 0.024], paintwork, { sides: 6, rings: 2 });
    });
    return [
      hoop([0, 0, 0], 0.63, 0.046, paintwork, [0, 0, Math.PI / 2]), hoop([0, 0, 0], 0.675, 0.022, iron, [0, 0, Math.PI / 2], [1, 2.2, 1]),
      limb([[-0.12, 0, 0], [0, 0, 0], [0.12, 0, 0]], [0.07, 0.105, 0.07], paintwork, { rings: 6 }), ...spokes,
    ].map((g) => g.translate(s * 0.62, 0.7, 0));
  });
  return merge([
    ...barrel, ...wheels,
    limb([[-0.6, 0.7, 0], [0.6, 0.7, 0]], [0.055, 0.055], iron, { rings: 3 }),
    ...[-1, 1].map((s) => limb([[s * 0.21, 0.9, 0.35], [s * 0.2, 0.84, -0.2], [s * 0.14, 0.5, -1.0], [s * 0.09, 0.14, -1.85]], [0.07, 0.1, 0.085, 0.07], paintwork, { rings: 12, flatten: 0.6 })),
    limb([[-0.13, 0.42, -1.2], [0.13, 0.42, -1.2]], [0.04, 0.04], iron, { rings: 2 }),
    hoop([0, 0.16, -1.95], 0.08, 0.02, iron),
  ]);
}
