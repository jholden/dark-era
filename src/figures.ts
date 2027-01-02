// Sculpts the soldiers, horses and guns. Figures face +z, stand on y = 0 and are about 1.8 tall.
import * as THREE from 'three';
import { paintHorse } from './horse';
import type { Nation } from './protocol';
import { MUSICIANS } from './sim';
import { BLADE, BRASS, BRONZE, EYE, GUN_STEEL, HAIR, LIPS, NAIL, SKIN, STEEL, ball, bend, fewer, hoop, isDetailed, limb, merge, pad, paint, posable, turned, vec, type V3 } from './shapes';

/** Every figure has these poses, in this order. The first is the base; the rest are blended in. */
export const FIGURE_POSES = ['march', 'ready', 'aim', 'reload', 'bite', 'ramUp', 'ramDown', 'strike', 'charge', 'kick', 'cheer', 'kneel', 'kneelAim', 'strideLeft', 'strideRight', 'sprawled', 'crumpled', 'spread', 'twisted'] as const;
export type FigurePose = (typeof FIGURE_POSES)[number];
/** Ways a body can end up. Each of the dead gets his own mixture. */
export const DEATH_POSES = ['sprawled', 'crumpled', 'spread', 'twisted'] as const;
const isDead = (pose: FigurePose) => (DEATH_POSES as readonly string[]).includes(pose);
/** Poses that only men with a musket to load or level have. The others copy 'reload'. */
type MusketOnly = 'bite' | 'ramUp' | 'ramDown' | 'kneel' | 'kneelAim';
type PerPose<T> = Record<Exclude<FigurePose, MusketOnly>, T> & Partial<Record<MusketOnly, T>>;
type Musician = (typeof MUSICIANS)[number];
export type FigureKind = 'infantry' | 'infantryFlag' | 'rifleman' | 'mercenary' | 'sabers' | 'lancers' | 'cavalryFlag' | 'crew' | 'leader' | 'guard' | 'sapper' | Musician;
/** How many different looks each kind of man has. */
export const LOOKS: Record<FigureKind, number> = { infantry: 6, infantryFlag: 1, rifleman: 3, mercenary: 4, sabers: 3, lancers: 3, cavalryFlag: 1, crew: 2, leader: 1, guard: 1, drummer: 1, bugler: 1, hornist: 1, trumpeter: 1, sapper: 4 };
export const isRider = (kind: FigureKind) => ['sabers', 'lancers', 'cavalryFlag', 'leader', 'guard'].includes(kind);
const isMusician = (kind: FigureKind): kind is Musician => (MUSICIANS as readonly string[]).includes(kind);

type Hat = 'shako' | 'bearskin' | 'covered' | 'dragoon' | 'tarleton' | 'czapka' | 'colpack' | 'guardHelmet' | 'bicorne' | 'mitre';
interface Outfit {
  coat: number; front: number; trim: number; legs: number; boots: number; plume: number; cloth: number; horse: number;
  hat: Hat; fringed: boolean; armor: number; cape: number; hair: number; belts: number; sidearm: boolean; apron: number;
}
const DARK = 0x1f1a18, LEATHER = 0xefe9da, WOOD = 0x6a4023, FUR = 0x1a1512;
const GRENADE_RED = 0xb3262b, GOLD_LACE = 0xd0ac4a;
const PLAIN = { boots: 0x201d1c, plume: 0xc42a2c, cloth: 0x234a35, horse: 0x5b3820, fringed: false, armor: 0, cape: 0, hair: 0, belts: LEATHER, sidearm: false, apron: 0 };
const FRANCE: Outfit = { ...PLAIN, coat: 0x24386b, front: 0xf0ebdd, trim: GRENADE_RED, legs: 0xf0ebdd, hat: 'shako' };
const BRITAIN: Outfit = { ...PLAIN, coat: 0xa3262b, front: 0xa3262b, trim: GOLD_LACE, legs: 0x8d9096, plume: 0xf3efe4, cloth: 0x27386e, horse: 0x3f2a1c, hat: 'shako' };

const PRUSSIA: Outfit = { ...PLAIN, coat: 0x1e2c52, front: 0x1e2c52, trim: 0xb3262b, legs: 0x7f8387, plume: 0x16161a, cloth: 0x1e2c52, horse: 0x33221a, hat: 'covered' };
const RUSSIA: Outfit = { ...PLAIN, coat: 0x23492f, front: 0x23492f, trim: 0xb3262b, legs: 0xe9e4d6, plume: 0x16161a, cloth: 0x23492f, horse: 0x4a3222, hat: 'shako' };
const AUSTRIA: Outfit = { ...PLAIN, coat: 0xe9e4d6, front: 0xe9e4d6, trim: 0xb3262b, legs: 0xe9e4d6, plume: 0xe0b040, cloth: 0xa3262b, horse: 0x5b3820, hat: 'shako' };
const ARMY: Record<Nation, Outfit> = { france: FRANCE, britain: BRITAIN, prussia: PRUSSIA, russia: RUSSIA, austria: AUSTRIA };

/** Three outfits for each kind of soldier. Infantry also cycles through six hairstyles. */
const INFANTRY: Record<Nation, Partial<Outfit>[]> = {
  france: [{}, { hat: 'bearskin', fringed: true }, { hat: 'covered', trim: 0x3f7a3a, legs: 0xcfc7b2, plume: 0x3f7a3a }],
  britain: [{}, { hat: 'bearskin', fringed: true, trim: 0x2b3f77, plume: 0xf3efe4 }, { hat: 'covered', trim: 0x2f5a3a, legs: 0xe4dfd0, plume: 0x3f7a3a }],
  prussia: [{}, { hat: 'shako', plume: 0xf3efe4, fringed: true }, { trim: 0xe0b040, legs: 0x5f666d }],
  russia: [{}, { hat: 'mitre', plume: 0xb3262b, fringed: true }, { hat: 'covered', trim: 0x3a5f94, legs: 0x23492f }], // the Pavlovsk Grenadiers kept their old brass caps
  austria: [{}, { hat: 'bearskin', trim: 0x3a5f94 }, { hat: 'covered', trim: 0x3f7a3a, legs: 0x4a78a8, plume: 0x3f7a3a }], // Hungarian regiments wore sky-blue breeches
};
const SABERS: Record<Nation, Partial<Outfit>[]> = {
  france: [{ coat: 0x2c5a3f, front: GRENADE_RED, hat: 'dragoon' }, { coat: 0x2c5a3f, front: 0xd9a441, hat: 'dragoon', horse: 0x2a1c15, cape: 0x3a5a48 }, { coat: 0x24386b, front: GRENADE_RED, hat: 'shako', horse: 0x8a5a35, fringed: true }],
  britain: [{ coat: 0x26386c, front: LEATHER, legs: 0xe9e4d6, hat: 'tarleton' }, { coat: 0x26386c, front: 0xd9a441, legs: 0x8d9096, hat: 'shako', horse: 0x6b4327 }, { coat: 0xa3262b, front: 0x26386c, legs: 0xe9e4d6, hat: 'tarleton', horse: 0x231914, cape: 0x7c2024 }],
  prussia: [{ coat: 0x18181b, front: 0xf0ebdd, trim: 0xb3262b, hat: 'covered', horse: 0x1f1512 }, { coat: 0xe9e4d6, front: 0xe9e4d6, trim: 0x3a5f94, legs: 0xe9e4d6, hat: 'dragoon' }, { coat: 0x5d84ad, front: 0x5d84ad, hat: 'shako', plume: 0xf3efe4 }], // Death's Head Hussars, cuirassiers, dragoons
  russia: [{ hat: 'dragoon', horse: 0x2a1c15 }, { coat: 0xe9e4d6, front: 0xe9e4d6, armor: 0x26262a, hat: 'dragoon', horse: 0x5b3820 }, { coat: 0x24386b, front: 0xe0b040, trim: 0xe0b040, legs: 0x24386b, hat: 'shako', plume: 0xf3efe4 }],
  austria: [{ armor: 0x26262a, hat: 'dragoon', horse: 0x2a1c15 }, { coat: 0x2a4a80, front: 0xe0b040, trim: 0xe0b040, legs: 0x2a4a80, hat: 'shako' }, { coat: 0x2f5a3a, front: 0x2f5a3a, hat: 'tarleton', plume: 0xe0b040 }],
};
const LANCERS: Record<Nation, Partial<Outfit>[]> = {
  france: [{ coat: 0xb0282d, front: 0x24386b, legs: 0xb0282d, hat: 'czapka', cloth: 0x24386b }, { coat: 0x24386b, front: GRENADE_RED, legs: 0x24386b, hat: 'czapka', horse: 0x8a857c, cloth: 0x7c2024 }, { coat: 0x2c5a3f, front: 0xd9a441, legs: 0x2c5a3f, hat: 'czapka', horse: 0x2a1c15 }],
  britain: [{ coat: 0x26386c, front: 0xa3262b, legs: 0x8d9096, hat: 'czapka' }, { coat: 0x26386c, front: LEATHER, legs: 0x26386c, hat: 'czapka', horse: 0x8a857c }, { coat: 0xa3262b, front: 0x26386c, legs: 0x8d9096, hat: 'czapka', horse: 0x6b4327, cape: 0x1d2b57 }],
  prussia: [{ front: 0xb3262b, hat: 'czapka', plume: 0xf3efe4 }, { front: 0xe0b040, trim: 0xe0b040, hat: 'czapka', plume: 0xf3efe4 }, { hat: 'covered', legs: 0x5f666d }],
  russia: [{ coat: 0x24386b, front: 0x24386b, legs: 0x24386b, hat: 'colpack', horse: 0x6b4327 }, { coat: 0x24386b, front: 0xb3262b, hat: 'czapka', plume: 0xf3efe4 }, { coat: 0x7a2024, front: 0x7a2024, legs: 0x24386b, hat: 'colpack', horse: 0x3f2a1c }], // Cossacks and uhlans
  austria: [{ coat: 0x2f5a3a, front: 0xb3262b, legs: 0x2f5a3a, hat: 'czapka' }, { coat: 0x2f5a3a, front: 0xe0b040, legs: 0x2f5a3a, hat: 'czapka', horse: 0x8a857c }, { coat: 0x2f5a3a, front: 0x24386b, legs: 0x2f5a3a, hat: 'czapka' }],
};
const GENERAL: Record<Nation, Partial<Outfit>> = {
  france: { coat: 0x1d2b57, front: GOLD_LACE, trim: GOLD_LACE, hat: 'bicorne', horse: 0xd9d5cc, cloth: 0x8e1f28, cape: 0x8e1f28, fringed: true, plume: 0xf3efe4 },
  britain: { coat: 0xa3262b, front: GOLD_LACE, trim: GOLD_LACE, legs: 0xf0ebdd, hat: 'bicorne', horse: 0xd9d5cc, cloth: 0x1d2b57, cape: 0x1d2b57, fringed: true, plume: 0xf3efe4 },
  prussia: { front: GOLD_LACE, trim: GOLD_LACE, hat: 'bicorne', horse: 0x4a3222, cape: 0x1e2c52, fringed: true, plume: 0xf3efe4 },
  russia: { front: GOLD_LACE, trim: GOLD_LACE, hat: 'bicorne', horse: 0xd9d5cc, cape: 0x23492f, fringed: true, plume: 0xf3efe4 },
  austria: { front: GOLD_LACE, trim: GOLD_LACE, legs: 0xa3262b, hat: 'bicorne', horse: 0x5b3820, cape: 0xa3262b, fringed: true, plume: 0x3f7a3a },
};
const GUARD: Record<Nation, Partial<Outfit>> = {
  france: { coat: 0x24543c, front: GRENADE_RED, trim: 0xe0a030, legs: 0xf0ebdd, hat: 'colpack', armor: BRASS, cape: 0xb0282d, horse: 0x1c1512, cloth: 0x8e1f28, fringed: true, hair: 5 },
  britain: { coat: 0x9c1f28, front: 0x9c1f28, trim: 0xe0a030, legs: 0xf0ebdd, hat: 'guardHelmet', armor: STEEL, cape: 0x1d2b57, horse: 0x15110f, cloth: 0x1d2b57, fringed: true, hair: 5 },
  prussia: { coat: 0xe9e4d6, front: 0xe9e4d6, trim: 0xb3262b, legs: 0xe9e4d6, hat: 'dragoon', armor: 0x26262a, horse: 0x15110f, fringed: true, hair: 5 },
  russia: { coat: 0xa3262b, front: 0xa3262b, trim: 0xe0b040, legs: 0x24386b, hat: 'colpack', horse: 0x8a857c, fringed: true, hair: 1 },
  austria: { coat: 0xe9e4d6, front: 0xe9e4d6, trim: 0xe0b040, legs: 0xe9e4d6, hat: 'guardHelmet', armor: 0x26262a, cape: 0xa3262b, horse: 0x1c1512, fringed: true, hair: 5 },
};
/**
 * Foreign troops and volunteers in each army's pay: the Poles of the Vistula Legion, the King's German Legion's light infantry,
 * Lützow's black-coated Free Corps, the Russo-German Legion and the Grenzers of Austria's Croatian border.
 */
const LUTZOW = { coat: 0x19191c, front: 0x19191c, trim: 0xb3262b, legs: 0x19191c, plume: 0x26262a, belts: 0x26211d } as const;
const RUSSO_GERMAN = { front: 0xb3262b, trim: 0xe0b040, plume: 0xf3efe4 } as const;
const GRENZER = { coat: 0x5e4128, front: 0x5e4128, legs: 0x4a78a8, plume: 0xe0b040, belts: 0x1f1a18 } as const;
const VISTULA = { front: 0xe0b040, trim: 0xe0b040, hat: 'czapka' } as const;
const GERMAN = { coat: 0x1f4a30, front: 0x1f4a30, trim: 0x17181a, legs: 0x6f757c, plume: 0x2f6b3c, belts: 0x17181a } as const;
const MERCENARIES: Record<Nation, Partial<Outfit>[]> = {
  france: [
    { ...VISTULA, plume: 0xf3efe4 }, { ...VISTULA, plume: 0xc42a2c, trim: GRENADE_RED, fringed: true }, // fusilier, grenadier
    { ...VISTULA, plume: 0x3f7a3a, trim: 0x3f7a3a, fringed: true }, { ...VISTULA, plume: 0xf3efe4, legs: 0x24386b }, // voltigeur, campaign trousers
  ],
  britain: [GERMAN, { ...GERMAN, hat: 'covered' }, { ...GERMAN, fringed: true }, { ...GERMAN, hat: 'covered', fringed: true }],
  prussia: [LUTZOW, { ...LUTZOW, hat: 'shako' }, { ...LUTZOW, legs: 0x5f666d }, { ...LUTZOW, hat: 'shako', fringed: true }],
  russia: [RUSSO_GERMAN, { ...RUSSO_GERMAN, hat: 'covered' }, { ...RUSSO_GERMAN, legs: 0x5f666d, fringed: true }, { ...RUSSO_GERMAN, hat: 'covered', legs: 0x5f666d }],
  austria: [GRENZER, { ...GRENZER, hat: 'covered' }, { ...GRENZER, trim: 0xe0b040 }, { ...GRENZER, trim: 0x3f7a3a, hat: 'covered' }],
};
/** Sharpshooters: France's voltigeurs, the 95th Rifles, and the Jägers of Prussia, Russia and Austria, most of them in huntsmen's green or gray. */
const BLACK_BELTS = 0x17181a;
const RIFLEMEN: Record<Nation, Partial<Outfit>> = {
  france: { trim: 0xd9b13a, front: 0x24386b, legs: 0x24386b, plume: 0x3f7a3a, fringed: true },
  britain: { coat: 0x22402c, front: 0x22402c, trim: 0x17181a, legs: 0x22402c, plume: 0x2f6b3c, belts: BLACK_BELTS },
  prussia: { coat: 0x355a3c, front: 0x355a3c, belts: BLACK_BELTS },
  russia: { trim: 0x3a5f94, legs: 0x23492f, belts: BLACK_BELTS },
  austria: { coat: 0x8b979c, front: 0x8b979c, trim: 0x3f7a3a, legs: 0x8b979c, plume: 0x3f7a3a, belts: BLACK_BELTS },
};
const MERCENARY_HAIR = [5, 1, 0, 4];
/** Flag bearers wear their army's ordinary uniform in a color of their own. */
const FLAG_BEARER: Record<Nation, number> = { france: 0x6f9fd0, britain: 0xdcb64e, prussia: 0x9aa4ae, russia: 0x7fae62, austria: 0xa9805a };
/** Bandsmen wear the army's color, loaded with gold lace, under tall white-plumed bearskins. */
const BANDSMAN: Partial<Outfit> = { trim: GOLD_LACE, front: GOLD_LACE, fringed: true, hat: 'bearskin', plume: 0xf3efe4 };
const GUNNERS: Record<Nation, Partial<Outfit>> = {
  france: { coat: 0x22305c, front: 0x22305c, legs: 0x22305c }, britain: { coat: 0x22305c, front: 0x22305c, legs: 0x8d9096 },
  prussia: { front: 0x18181b }, russia: { front: 0x18181b }, austria: { coat: 0x6b4a30, front: 0x6b4a30 },
};
function outfitFor(nation: Nation, kind: FigureKind, look: number): Outfit {
  const base = { ...ARMY[nation], hair: look };
  if (kind === 'infantry') return { ...base, ...INFANTRY[nation][look % 3] };
  if (kind === 'rifleman') return { ...base, ...RIFLEMEN[nation], hat: look === 1 ? 'shako' : 'covered', hair: look * 2, sidearm: true };
  if (kind === 'mercenary') return { ...base, ...MERCENARIES[nation][look], hair: MERCENARY_HAIR[look], sidearm: true };
  if (kind === 'infantryFlag' || kind === 'cavalryFlag') {
    const uniform = kind === 'infantryFlag' ? INFANTRY[nation][0] : SABERS[nation][0];
    return { ...base, ...uniform, coat: FLAG_BEARER[nation], hair: 5 };
  }
  if (kind === 'sabers') return { ...base, ...SABERS[nation][look] };
  if (kind === 'lancers') return { ...base, ...LANCERS[nation][look], hair: look + 3 };
  if (kind === 'leader') return { ...base, ...GENERAL[nation], hair: 0 };
  if (kind === 'guard') return { ...base, ...GUARD[nation] };
  if (isMusician(kind)) return { ...base, ...BANDSMAN, hair: MUSICIANS.indexOf(kind) + 1 };
  if (kind === 'sapper') return { ...base, hat: look % 2 ? 'covered' : 'bearskin', fringed: true, trim: GRENADE_RED, hair: 1, apron: look % 2 ? 0xd8c8a4 : LEATHER }; // sappers wore their beards long and leather over their coats
  if (kind === 'crew') return { ...base, ...GUNNERS[nation], trim: GRENADE_RED, hat: look ? 'covered' : 'shako', hair: look * 3 + 1 };
  return { ...base, hair: 5 };
}

/** What the hands do in each pose. `elbow` is which way the right one points, if not down and back. `firing` puts his finger on the trigger. `clasp` closes both hands on something that runs from side to side. `wide` raises both elbows to the sides. A `slung` tool is strapped to his back. `thumbBack` turns the right thumb toward him instead of along the weapon. `twist` turns his chest so the left shoulder comes forward. `drop` lowers the whole man onto bent knees. `unfixed` has the bayonet back in its scabbard. `cartridge` is which way the one in his right hand points. `rod` is how far along the musket its ramrod starts. A long tool runs from `butt` in direction `along`; hands grip it. */
/** Something round between his palms. `right` and `left` point from its middle to where each palm lies, and `fingers` is the way they stretch. */
interface Round { at: V3; size: number; right: V3; left: V3; fingers: V3 }
interface Hold { butt: V3; along: V3; right: number | V3; left: number | V3; elbow?: V3; firing?: boolean; thumbBack?: boolean; clasp?: boolean; slung?: boolean; edge?: V3; lean?: number; twist?: number; tilt?: V3; rod?: number; drop?: number; unfixed?: boolean; round?: Round; wide?: boolean; cartridge?: V3 }
/** Limp arms for each death pose, with the weapon lying close along the body. */
function limp(weapon: Pick<Hold, 'butt' | 'along'>): Record<(typeof DEATH_POSES)[number], Hold> {
  return {
    sprawled: { ...weapon, right: [-0.5, 1.2, 0.02], left: [0.5, 1.74, 0.02] },
    crumpled: { ...weapon, right: [-0.05, 1.16, 0.3], left: [0.12, 1.04, 0.32], lean: 0.24, tilt: [0, -0.02, 0.04] },
    spread: { ...weapon, right: [-0.54, 1.64, -0.02], left: [0.36, 1.92, 0.05], tilt: [0.03, 0, -0.03] },
    twisted: { ...weapon, right: [0.02, 1.02, -0.26], left: [0.54, 1.14, 0.12], lean: 0.1, tilt: [0.05, -0.02, 0.02] },
  };
}
const KNEELING = 0.44;
const MUSKET: PerPose<Hold> = (() => {
  // The barrel leans on the front of his shoulder, clear of the epaulette.
  const march: Hold = { butt: [0.2, 0.93, 0.2], along: [0.02, 1, -0.1], left: 0.03, right: [-0.255, 0.83, 0.06] };
  return {
    march, strideLeft: march, strideRight: march,
    ready: { butt: [0.03, 0.86, 0.27], along: [-0.06, 1, 0.12], right: 0.3, left: 0.68 },
    aim: { butt: [-0.17, 1.45, -0.02], firing: true, elbow: [-1, -0.3, -0.2], along: [0.03, 0.01, 1], right: 0.3, left: 0.62, lean: 0.05, twist: 0.7, tilt: [-0.05, -0.02, 0.03] },
    reload: { butt: [0.1, 0.03, 0.34], along: [-0.04, 1, 0.04], left: 1.02, unfixed: true, right: [0.04, 1.6, 0.38], cartridge: [0, -1, 0.1] },
    bite: { butt: [0.1, 0.03, 0.34], along: [-0.04, 1, 0.04], left: 1.02, unfixed: true, right: [-0.02, 1.6, 0.16], tilt: [0, -0.01, 0.02], cartridge: [0.3, 0.1, -0.6] },
    ramUp: { butt: [0.1, 0.03, 0.34], along: [-0.04, 1, 0.04], left: 1.02, unfixed: true, right: 1.77, rod: 0.93 },
    ramDown: { butt: [0.1, 0.03, 0.34], along: [-0.04, 1, 0.04], left: 1.02, unfixed: true, right: 1.46, rod: 0.6, tilt: [0, -0.012, 0.02] },
    strike: { butt: [-0.2, 1.02, -0.22], along: [0.12, 0.08, 1], right: 0.34, left: 0.74, lean: 0.12, twist: 0.2 },
    charge: { butt: [-0.23, 1.04, -0.3], along: [0.13, 0.13, 1], right: 0.34, left: 0.82, lean: 0.16, twist: 0.2 },
    // The shot throws the muzzle up and the butt back into his shoulder.
    kick: { butt: [-0.17, 1.43, -0.07], firing: true, elbow: [-1, -0.3, -0.2], along: [0.03, 0.34, 1], right: 0.3, left: 0.6, lean: -0.1, twist: 0.7, tilt: [-0.03, 0, -0.06] },
    cheer: { butt: [-0.7, 1.45, 0.36], along: [0.75, 0.65, 0], right: 0.6, left: [0.36, 1.86, 0.1] },
    // On one knee, bayonet out toward the horses.
    kneel: { butt: [-0.27, 0.84, -0.36], along: [0.17, 0.4, 1], right: 0.36, left: 0.8, lean: 0.1, drop: KNEELING },
    kneelAim: { butt: [-0.17, 1.45, -0.02], firing: true, elbow: [-1, -0.3, -0.2], along: [0.03, 0.01, 1], right: 0.3, left: 0.62, lean: 0.05, twist: 0.7, tilt: [-0.05, -0.02, 0.03], drop: KNEELING },
    ...limp({ butt: [-0.24, 0.42, 0.14], along: [-0.03, 1, 0] }),
  };
})();
/** Riflemen march with the rifle at the trail: low in the right hand, nearly level, held where it balances. */
const RIFLE: PerPose<Hold> = (() => {
  const trail: Hold = { butt: [-0.285, 0.755, -0.47], along: [0.015, 0.09, 1], right: 0.52, left: [0.255, 0.83, 0.06] };
  return { ...MUSKET, march: trail, strideLeft: trail, strideRight: trail };
})();
/**
 * The gun crew sling the rammer on their backs until there is a barrel to load. They never drill with muskets, so some of
 * those poses serve other work here: 'ready' pushes a wheel, 'aim' lifts the trail, 'bite' and 'kick' hold the wheel and the trail.
 */
/** How big a cannonball is, and where a gunner has it, as he sees it himself. */
export const BALL = { size: 0.075, carried: [0, 1.12, 0.33] as V3, atMuzzle: [0, 1.045, 0.52] as V3, overMortar: [0, 1.5, 0.5] as V3, inChest: [0, 0.63, 0.42] as V3 };
const RAMMER: PerPose<Hold> = (() => {
  // Loading, he stands in front of the muzzle and a little to one side. The rod lies exactly along the bore, and only slides.
  const inBore = (z: number, right: number, left: number): Hold => ({ butt: [-0.2, 1.047 - 0.05 * (z - 1.3), z], along: [0, -0.05, 1], right, left });
  const drawn: Hold = { ...inBore(-0.45, 0.5, 0.88), twist: 0.5 }, home: Hold = { ...inBore(0.16, 0.3, 0.48), lean: 0.24, twist: 0.5 };
  const slung = { butt: [0.17, 0.42, -0.188] as V3, along: [-0.22, 1, 0.038] as V3, slung: true };
  const idle: Hold = { ...slung, right: [-0.255, 0.83, 0.06], left: [0.255, 0.83, 0.06] };
  /** Both hands on the gun, thumbs toward each other. */
  const onGun = (apart: number, y: number, z: number, more: Partial<Hold>): Hold => ({ ...slung, clasp: true, right: [-apart, y + (more.drop ?? 0), z], left: [apart, y + (more.drop ?? 0), z], ...more });
  const holding = (round: Round, lean = 0): Hold => ({ ...slung, right: round.at, left: round.at, round, lean });
  return {
    ...MUSKET, march: idle, strideLeft: idle, strideRight: idle,
    ready: { ...slung, clasp: true, right: [-0.02, 0.975, 0.44], left: [0.02, 1.214, 0.614], lean: 0.3 }, // one hand above the other on the rim
    // Under the bar of the trail, or around a ball in its chest, and turned just as when he carries one, so his hands keep their shape on the way.
    aim: { ...holding({ at: [0, 0.936, 0.418], size: 0.086, right: [-0.82, -0.57, 0], left: [0.82, -0.57, 0], fingers: [0, 0, 1] }, 0.32), drop: 0.3 },
    bite: onGun(0.2, 1.383, 0.5, { lean: 0.06 }),
    kick: onGun(0.07, 0.56, 0.5, { lean: 0.3, drop: 0.3 }),
    ramUp: drawn, ramDown: home,
    // A cannonball in both hands: carried in front of him, held at a cannon's muzzle, and held over a mortar's. Then both hands over his ears.
    kneel: holding({ at: BALL.carried, size: BALL.size, right: [-0.82, -0.57, 0], left: [0.82, -0.57, 0], fingers: [0, 0, 1] }),
    kneelAim: holding({ at: BALL.atMuzzle, size: BALL.size, right: [-0.25, -0.95, -0.1], left: [0.93, -0.3, -0.2], fingers: [0, 0.1, 1] }, 0.14),
    reload: holding({ at: BALL.overMortar, size: BALL.size, right: [-0.9, -0.42, 0], left: [0.9, -0.42, 0], fingers: [0, 0, 1] }, 0.12),
    charge: { ...holding({ at: [0, 1.64, 0.055], size: 0.094, right: [-1, 0, 0], left: [1, 0, 0], fingers: [0, 1, -0.1] }, 0.04), wide: true },
  };
})();
/** Sappers carry their tools over the right shoulder, clear of the epaulette. 'ready' is the top of a swing and 'strike' the bottom, in a fight as in digging. */
const TOOL: PerPose<Hold> = (() => {
  const march: Hold = { butt: [-0.215, 1.2, 0.35], along: [-0.05, 0.74, -0.67], right: 0.08, left: [0.255, 0.83, 0.06] };
  const across: Hold = { butt: [0.2, 0.95, 0.3], along: [-0.55, 0.7, 0.1], right: 0.5, left: 0.08 };
  return {
    march, strideLeft: march, strideRight: march, aim: across, reload: across, kick: across,
    ready: { butt: [0.05, 1.52, 0.4], along: [-0.3, 0.85, -0.12], right: 0.32, left: 0.04 },
    strike: { butt: [0.05, 0.98, 0.36], along: [-0.1, -0.5, 0.86], right: 0.4, left: 0.05, lean: 0.34 },
    // Sappers have no musket to ram, so these two are for chopping trees: the axe back over the right shoulder, and then into the side of the trunk.
    ramUp: { butt: [-0.06, 1.22, 0.36], along: [-0.72, 0.6, -0.3], right: 0.34, left: 0.04, edge: [0.3, 0.1, 1] },
    ramDown: { butt: [0.1, 1.04, 0.36], along: [-0.28, -0.16, 0.95], right: 0.34, left: 0.04, edge: [1, -0.25, 0.2], lean: 0.16 },
    charge: { ...across, lean: 0.16 }, cheer: { butt: [-0.34, 1.55, 0.2], along: [-0.05, 1, 0.05], right: 0.12, left: [0.36, 1.86, 0.1] },
    ...limp({ butt: [-0.24, 0.42, 0.14], along: [-0.03, 1, 0] }),
  };
})();
/** A flag bearer never drills with a musket, so those poses tip his pole instead: left, right, forward and back. */
export const FLAG_TILT = 0.2;
const POLE: PerPose<Hold> = (() => {
  const carry: Hold = { butt: [-0.02, 0.86, 0.27], along: [0, 1, 0], right: 0.2, left: 0.58 };
  return {
    march: carry, strike: carry, charge: carry, cheer: carry, strideLeft: carry, strideRight: carry,
    ready: { ...carry, along: [FLAG_TILT, 1, 0] }, aim: { ...carry, along: [-FLAG_TILT, 1, 0] }, reload: { ...carry, along: [0, 1, FLAG_TILT] }, kick: { ...carry, along: [0, 1, -FLAG_TILT] },
    ...limp({ butt: [-0.02, 0.86, 0.16], along: [0, 1, 0] }),
  };
})();
const SABER: PerPose<Hold> = (() => {
  const carry: Hold = { butt: [-0.3, 1.06, 0.3], along: [-0.02, 1, -0.12], right: 0.02, left: [0.08, 1.06, 0.34] };
  return {
    march: carry, ready: carry, aim: carry, reload: carry, kick: carry, strideLeft: carry, strideRight: carry, ...limp({ butt: [-0.26, 0.55, 0.08], along: [-0.03, 1, 0] }),
    charge: { butt: [-0.27, 1.5, 0.52], along: [0.02, 0.06, 1], right: 0.02, left: [0.08, 1.06, 0.38], lean: 0.18 },
    cheer: { butt: [-0.34, 1.88, 0.14], along: [-0.05, 1, 0.08], right: 0.02, left: [0.08, 1.06, 0.34] },
    // The cut comes down on the shoulders of a man on foot, clear of the horse's neck.
    strike: { butt: [-0.37, 1.2, 0.6], along: [-0.03, -0.42, 1], right: 0.02, left: [0.08, 1.06, 0.38], lean: 0.3 },
  };
})();

const LANCE: PerPose<Hold> = (() => {
  const carry: Hold = { butt: [-0.44, 0.22, 0.2], along: [0.02, 1, -0.05], right: 0.98, left: [0.08, 1.06, 0.34] };
  return {
    march: carry, ready: carry, aim: carry, reload: carry, kick: carry, strideLeft: carry, strideRight: carry, ...limp({ butt: [-0.26, 0.1, 0.1], along: [-0.02, 1, 0] }),
    charge: { butt: [-0.31, 1.13, -0.95], along: [0.03, -0.05, 1], right: 0.98, left: [0.08, 1.06, 0.38], lean: 0.2 },
    cheer: { ...carry, butt: [-0.4, 0.76, 0.2] },
    strike: { butt: [-0.3, 1.2, -0.45], along: [0.05, -0.13, 1], right: 0.9, left: [0.08, 1.06, 0.38], lean: 0.24 },
  };
})();

const MOUTH: V3 = [0, 1.5935, 0.115];
/** Bandsmen are always playing: 'march' and 'ready' are the two ends of the drumstrokes and swaying horns. */
const DRUMSTICKS: PerPose<Hold> = (() => {
  const down: Hold = { butt: [0.1, 0.98, 0.3], along: [0, 1, 0.3], right: [-0.1, 1.05, 0.33], left: [0.28, 1.2, 0.3] };
  const up: Hold = { ...down, right: [-0.1, 1.2, 0.3], left: [0.28, 1.05, 0.33] };
  return { march: down, ready: up, aim: down, reload: down, strike: up, charge: down, kick: down, cheer: up, strideLeft: down, strideRight: down, ...limp(down) };
})();
/** A trumpet or bugle is held to the lips in the right hand alone. Where the lips are depends on the man, so `butt` is only a guess here. */
const HORN: PerPose<Hold> = (() => {
  const level: Hold = { butt: MOUTH, along: [0, -0.04, 1], right: 0.24, left: [0.255, 0.83, 0.06], elbow: [-0.55, -0.8, -0.1], thumbBack: true };
  const raised: Hold = { ...level, along: [0, 0.16, 1] };
  return { march: level, ready: raised, aim: level, reload: level, strike: raised, charge: level, kick: level, cheer: raised, strideLeft: level, strideRight: level, ...limp({ butt: [-0.2, 0.7, 0.14], along: [0, 1, 0] }) };
})();
/** The coiled horn: left hand on the tubing, right hand in the bell, which points back past his right side. `along` is the way the front of the coil runs. */
const COILED_HORN: PerPose<Hold> = (() => {
  const played = (sway: number): Hold => {
    const swung = ([x, y, z]: V3): V3 => vec([x, y, z]).applyAxisAngle(vec([1, 0, 0]), -sway).add(vec(MOUTH)).toArray() as V3;
    return { butt: MOUTH, along: [0, Math.cos(sway), -Math.sin(sway)], left: swung([0.01, -0.11, 0.335]), right: swung([-0.265, -0.29, 0.06]), elbow: [-0.7, -0.4, -0.7] };
  };
  const level = played(0), raised = played(0.12);
  return { ...HORN, march: level, ready: raised, aim: level, reload: level, strike: raised, charge: level, kick: level, cheer: raised, strideLeft: level, strideRight: level };
})();

/** Where a flag's cloth meets its pole, relative to the bearer. */
export const FLAG_TOP: V3 = [-0.02, 3.72, 0.27];
export const FLAG_HEIGHT = FLAG_TOP[1] - 0.86; // above the foot of its pole
const POLE_LENGTH = 2.95;

const along = (hold: Hold, distance: number): V3 =>
  vec(hold.butt).addScaledVector(vec(hold.along).normalize(), distance).toArray() as V3;
const grip = (hold: Hold, hand: number | V3): V3 => (typeof hand === 'number' ? along(hold, hand) : hand);

function musket(hold: Hold): THREE.BufferGeometry[] {
  const at = (d: number, drop = 0): V3 => { const p = along(hold, d); return [p[0], p[1] - drop * Math.abs(hold.along[2]), p[2] - drop * Math.abs(hold.along[1])]; };
  // Paper with powder and a ball in it. In every other pose it is too small to see, inside his hand.
  const hand = vec(grip(hold, hold.right)), paper = vec(hold.cartridge ?? [0, 1, 0]).normalize().multiplyScalar(hold.cartridge ? 0.075 : 0.001), thick = hold.cartridge ? 0.013 : 0.0002;
  return [
    limb([hand.clone().addScaledVector(paper, -0.5).toArray() as V3, hand.clone().add(paper).toArray() as V3], [thick, thick], 0xe9dfc4, { sides: 6, rings: 2 }),
    limb([at(0, 0.05), at(0.18, 0.03), at(0.36), at(1.3)], [0.045, 0.036, 0.024, 0.017], WOOD, { sides: 7, rings: 9 }),
    limb([at(0.38, -0.02), at(1.48, -0.02)], [0.014, 0.011], GUN_STEEL, { sides: 6, rings: 2 }),
    limb(hold.unfixed ? [[0.172, 0.88, -0.13], [0.19, 0.46, -0.205]] : [at(1.46, -0.02), at(1.88, -0.02)], [0.009, 0.002], BLADE, { sides: 5, rings: 2 }),
    ...lockwork(hold),
    // The ramrod sits under the barrel until it is needed.
    hold.rod === undefined ? limb([at(0.5, 0.022), at(1.42, 0.022)], [0.005, 0.005], GUN_STEEL, { sides: 4, rings: 2 }) : limb([along(hold, hold.rod), along(hold, hold.rod + 0.92)], [0.007, 0.007], GUN_STEEL, { sides: 4, rings: 2 }),
  ];
}
/** The firing parts: a trigger in its guard underneath, the flint and steel on the right side, and steel bands that hold the barrel to the wood. */
function lockwork(hold: Hold): THREE.BufferGeometry[] {
  const g = vec(hold.along).normalize(), over = vec([0, Math.abs(g.z), Math.abs(g.y)]).addScaledVector(g, -2 * g.y * Math.abs(g.z)).normalize(), right = g.clone().cross(over);
  const at = (d: number, up: number, out = 0): V3 => vec(along(hold, d)).addScaledVector(over, up).addScaledVector(right, out).toArray() as V3;
  const plate = limb([at(0.345, 0.002, 0.015), at(0.4, 0.007, 0.018), at(0.465, 0.008, 0.014)], [0.009, 0.0145, 0.008], GUN_STEEL, { sides: 7, rings: 4 });
  if (!isDetailed()) return [plate];
  const band = (d: number, wide: number) => limb([at(d, 0.008), at(d + 0.02, 0.008)], [wide, wide], GUN_STEEL, { sides: 9, rings: 2, flatStart: true, hollowEnd: true });
  return [
    plate, band(0.66, 0.0275), band(0.95, 0.0255), band(1.28, 0.024),
    limb([at(0.372, 0.006, 0.03), at(0.36, 0.028, 0.034), at(0.368, 0.05, 0.031), at(0.387, 0.056, 0.027)], [0.0085, 0.0058, 0.006, 0.0062], GUN_STEEL, { sides: 6, rings: 7 }), // the cock
    limb([at(0.387, 0.055, 0.027), at(0.403, 0.05, 0.026)], [0.0052, 0.003], 0x3a3a3e, { sides: 5, rings: 2 }), // its flint
    limb([at(0.43, 0.02, 0.026), at(0.424, 0.04, 0.026), at(0.417, 0.058, 0.026)], [0.0075, 0.0058, 0.0062], GUN_STEEL, { sides: 6, rings: 3 }), // the steel it strikes
    ball(at(0.411, 0.017, 0.028), [0.0095, 0.0095, 0.0095], GUN_STEEL, 5), // the pan
    limb([at(0.35, -0.016), at(0.345, -0.03), at(0.349, -0.043)], [0.0038, 0.0032, 0.0027], GUN_STEEL, { sides: 5, rings: 5 }), // trigger
    limb([at(0.333, -0.02), at(0.338, -0.043), at(0.358, -0.052), at(0.38, -0.045), at(0.392, -0.02)], [0.0034, 0.0036, 0.0036, 0.0036, 0.0034], GUN_STEEL, { sides: 6, rings: 14 }),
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
    limb([along(hold, 0.1), curve(0.5, 0.02), curve(0.95, 0.12)], [0.02, 0.019, 0.004], BLADE, { sides: 6, rings: 7, flatten: 0.3 }),
  ];
}
function lance(hold: Hold): THREE.BufferGeometry[] {
  const drop = (d: number, down: number): V3 => { const p = along(hold, d); return [p[0], p[1] - down * Math.abs(hold.along[2]), p[2] - down * Math.abs(hold.along[1])]; };
  return [
    limb([along(hold, 0), along(hold, 3.05)], [0.02, 0.016], WOOD, { sides: 6, rings: 2 }),
    limb([along(hold, 3.03), along(hold, 3.14), along(hold, 3.36)], [0.017, 0.03, 0.003], BLADE, { sides: 6, rings: 4 }),
    // A swallow-tailed pennon, red over white.
    limb([drop(2.95, 0.05), drop(2.7, 0.08), drop(2.36, 0.05)], [0.055, 0.06, 0.012], GRENADE_RED, { sides: 6, rings: 5, flatten: 0.25 }),
    limb([drop(2.95, 0.14), drop(2.7, 0.18), drop(2.36, 0.2)], [0.05, 0.055, 0.012], 0xf3efe4, { sides: 6, rings: 5, flatten: 0.25 }),
  ];
}
function drum(hold: Hold, nation: Nation): THREE.BufferGeometry[] {
  // Slung at the hip and tipped toward the player.
  const shell = [
    turned([[0.001, -0.17], [0.165, -0.17], [0.172, -0.16], [0.172, 0.16], [0.165, 0.17], [0.001, 0.17]], { france: 0x2a4486, britain: 0xa3262b, prussia: 0xb98a3a, russia: 0x2d5a3a, austria: 0xb98a3a }[nation], { sides: 20 }),
    turned([[0.001, 0.172], [0.158, 0.174]], 0xece4cf, { sides: 20 }),
    ...[-0.155, 0.155].map((y) => hoop([0, y, 0], 0.176, 0.015, GOLD_LACE)),
    ...Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2, b = a + Math.PI / 10;
      return limb([[Math.cos(a) * 0.178, 0.15, Math.sin(a) * 0.178], [Math.cos(b) * 0.178, -0.15, Math.sin(b) * 0.178]], [0.006, 0.006], 0xefe9da, { sides: 4, rings: 2 });
    }),
  ].map((g) => g.rotateX(0.28).rotateZ(-0.12).translate(0.1, 0.82, 0.31));
  const stick = (hand: V3, tip: V3) => [limb([hand, tip], [0.011, 0.008], WOOD, { sides: 5, rings: 2 }), ball(tip, [0.014, 0.014, 0.014], WOOD, 5)];
  const right = grip(hold, hold.right), left = grip(hold, hold.left);
  return [
    ...shell, limb([[-0.17, 1.43, 0.05], [0.02, 1.2, 0.17], [0.12, 1.0, 0.24]], [0.022, 0.022, 0.018], 0xefe9da, { rings: 6, flatten: 0.4 }),
    ...stick(right, [right[0] + 0.13, right[1] - 0.05, right[2] + 0.06]), ...stick(left, [left[0] - 0.13, left[1] - 0.05, left[2] + 0.06]),
  ];
}
/** A tube that flares into a bell, from the mouthpiece outward. */
const brass = (hold: Hold, length: number, bell: number) => [
  limb([along(hold, 0), along(hold, 0.03)], [0.016, 0.01], BRASS, { sides: 7, rings: 2 }),
  limb([along(hold, 0.02), along(hold, length * 0.6), along(hold, length * 0.85), along(hold, length)], [0.01, 0.014, 0.012 + bell * 0.3, bell], BRASS, { sides: 14, rings: 14 }),
];
/** A flattened loop of tubing hanging below the main tube. */
function coil(hold: Hold, from: number, to: number, drop: number): THREE.BufferGeometry {
  const under = (d: number, down: number): V3 => { const p = along(hold, d); return [p[0], p[1] - down * Math.abs(hold.along[2]), p[2] + down * Math.abs(hold.along[1]) * 0.4]; };
  const middleOf = (from + to) / 2;
  return limb([under(to, 0.01), under(to + 0.02, drop * 0.55), under(middleOf, drop), under(from - 0.02, drop * 0.55), under(from, 0.01)], [0.011, 0.011, 0.011, 0.011, 0.011], BRASS, { sides: 7, rings: 16 });
}
/** Two turns of tubing in front of him, from the mouthpiece round to a wide bell. Built with the mouthpiece at the origin, then swung up or down. */
function coiledHorn(hold: Hold): THREE.BufferGeometry[] {
  const center: V3 = [0, -0.11, 0.19], round = 0.145;
  const turn = (a: number, out: number): V3 => [center[0] + out, center[1] + Math.cos(a) * round, center[2] + Math.sin(a) * round];
  const steps = Array.from({ length: 23 }, (_, i) => i / 22), sway = Math.atan2(-hold.along[2], hold.along[1]);
  return [
    limb([[0, 0, 0], [0, -0.001, 0.03]], [0.013, 0.007], BRASS, { sides: 8, rings: 2 }),
    limb([[0, -0.001, 0.025], [0, 0.006, 0.09], ...steps.map((t) => turn(-0.35 + t * (Math.PI * 5 + 0.35), 0.012 - t * 0.05))], Array(25).fill(0.0085), BRASS, { sides: 7, rings: 52 }),
    // From the bottom of the coil the tube widens and turns back past his side.
    limb([turn(Math.PI - 0.1, -0.037), turn(Math.PI + 0.15, -0.041), [-0.095, -0.262, 0.112], [-0.19, -0.278, 0.075], [-0.29, -0.298, 0.03]], [0.0085, 0.012, 0.021, 0.044, 0.125], BRASS, { sides: 18, rings: 20, hollowEnd: true }),
  ].map((g) => g.rotateX(-sway).translate(...hold.butt));
}
const instrument = (kind: Musician, hold: Hold, nation: Nation): THREE.BufferGeometry[] =>
  kind === 'drummer' ? drum(hold, nation)
  : kind === 'bugler' ? [...brass(hold, 0.56, 0.085), coil(hold, 0.14, 0.4, 0.1)]
  : kind === 'trumpeter' ? [...brass(hold, 0.82, 0.075), coil(hold, 0.16, 0.58, 0.075)]
  : coiledHorn(hold);
function rammer(hold: Hold): THREE.BufferGeometry[] {
  return [
    limb([along(hold, 0), along(hold, 1.75)], [0.017, 0.017], WOOD, { sides: 6, rings: 2 }),
    limb([along(hold, 1.7), along(hold, 1.92)], [0.05, 0.05], 0xd9d3c4, { sides: 8, rings: 3 }),
  ];
}

/** Marked in `finish`: what a sapper lays aside to chop a tree, and the axe he takes up. The shader shows one or the other. */
const LAID_ASIDE = 32, TAKEN_UP = 64;
const marked = (parts: THREE.BufferGeometry[], mark: number) => { for (const { attributes: { finish } } of parts) for (let i = 0; i < finish.count; i++) finish.setX(i, finish.getX(i) + mark); return parts; };
/** For a picture of a sapper that isn't drawn with that shader. */
export function withoutAxe(man: THREE.BufferGeometry): THREE.BufferGeometry {
  const { position, finish } = man.attributes;
  for (let i = 0; i < finish.count; i++) if (finish.getX(i) >= TAKEN_UP) position.setXYZ(i, 0, 1, 0);
  return man;
}
/** Each look has a tool of its own: a pickaxe, an axe, a sledgehammer or a shovel. The head stands in the plane of the blow, and `edge` is where the blade of an axe faces, if not down and forward. */
function sapperTool(hold: Hold, look: number): THREE.BufferGeometry[] {
  const way = vec(hold.along).normalize(), side = vec([1, 0, 0]).addScaledVector(way, -way.x).normalize(), across = side.clone().cross(way), edge = hold.edge ? vec(hold.edge).addScaledVector(way, -vec(hold.edge).dot(way)).normalize() : across, at = (d: number, out: number): V3 => vec(along(hold, d)).addScaledVector(across, out).toArray() as V3;
  /** A flat piece of steel, its corners given along the handle and out from it. */
  const plate = (corners: [number, number][], out: THREE.Vector3, thick: number) => paint(new THREE.ExtrudeGeometry(new THREE.Shape(corners.map(([d, o]) => new THREE.Vector2(d, o))), { depth: thick, bevelEnabled: false }).translate(0, 0, -thick / 2)
    .applyMatrix4(new THREE.Matrix4().makeBasis(way, out, way.clone().cross(out)).setPosition(...hold.butt)), GUN_STEEL);
  const metal = (points: [number, number][], radii: number[], flatten = 1) => limb(points.map(([d, out]) => at(d, out)), radii, GUN_STEEL, { sides: 8, rings: 9, flatten });
  const heads = [
    () => [metal([[0.8, -0.32], [0.89, -0.17], [0.92, 0], [0.89, 0.17], [0.8, 0.32]], [0.005, 0.02, 0.03, 0.022, 0.012])],
    () => [limb([-0.05, 0.05].map((out) => vec(along(hold, 0.9)).addScaledVector(edge, out).toArray() as V3), [0.034, 0.03], GUN_STEEL, { sides: 8, rings: 9 }), plate([[0.86, 0.04], [0.77, 0.2], [0.9, 0.225], [0.99, 0.2], [0.93, 0.04]], edge, 0.014)],
    () => [metal([[0.9, -0.13], [0.9, -0.125], [0.9, 0.125], [0.9, 0.13]], [0.035, 0.056, 0.056, 0.035])],
    () => [plate([[0.92, -0.09], [0.92, 0.09], [1.12, 0.095], [1.21, 0], [1.12, -0.095]], side, 0.012)],
  ], own = look % heads.length;
  return [
    limb([along(hold, 0), along(hold, 0.5), along(hold, 0.96)], [0.016, 0.017, 0.02], WOOD, { sides: 7, rings: 4 }),
    ...(own === AXE ? heads[AXE]() : [...marked(heads[own](), LAID_ASIDE), ...marked(heads[AXE](), TAKEN_UP)]),
  ];
}
const AXE = 1;
/** The top of a leather apron, up to the chest, and the string around the neck. */
const bib = (color: number) => [limb([onChest(0, 0.93, 0.012), onChest(0, 1.1, 0.014), onChest(0, 1.27, 0.012)], [0.15, 0.13, 0.1], color, { sides: 10, rings: 6, flatten: 0.12 })];

const TORSO: [number, number][] = [[0.02, 0.87], [0.198, 0.835], [0.195, 0.87], [0.178, 0.95], [0.14, 1.06], [0.155, 1.17], [0.183, 1.3], [0.186, 1.37], [0.15, 1.445], [0.075, 1.49], [0.056, 1.54]];
const TORSO_DEPTH = 0.74;
/** Radius of the body at each height above the waist, along the same smooth curve that it is turned from. */
const girth = (() => {
  const points = new THREE.SplineCurve(TORSO.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(300).slice(90);
  // Looked up thousands of times, so it is worked out once for every half centimeter.
  const from = 0.8, table = Array.from({ length: 160 }, (_, i) => points.reduce((best, p) => (Math.abs(p.y - from - i / 200) < Math.abs(best.y - from - i / 200) ? p : best)).x);
  return (y: number) => { const at = THREE.MathUtils.clamp((y - from) * 200, 0, 158.99), i = Math.floor(at); return table[i] + (table[i + 1] - table[i]) * (at - i); };
})();
/** A point on the front of the coat, `off` meters clear of it. */
const onChest = (x: number, y: number, off: number): V3 => { const r = Math.max(girth(y), Math.abs(x) + 0.01); return [x, y, TORSO_DEPTH * Math.sqrt(r * r - x * x) + off]; };
/** A point on the body and the direction it faces there. `around` is 0 at the front and turns toward his left. */
function onBody(around: number, y: number, off: number): { at: V3; out: V3 } {
  const r = girth(y) + off, x = Math.sin(around), z = Math.cos(around);
  return { at: [x * r, y + Math.max(0, y - 1.4) * 0.3, z * (r - off) * TORSO_DEPTH + z * off], out: [x, Math.max(0, y - 1.36) * 9, z] };
}
/** A flat leather strap laid along a path. */
function strap(path: { at: V3; out: V3 }[], wide: number, color: number, thick = 0.007): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(path.map((p) => vec(p.at))), facing = new THREE.CatmullRomCurve3(path.map((p) => vec(p.out)));
  const steps = fewer(path.length * 2, 6), positions: number[] = [], index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const p = line.getPoint(i / steps), out = facing.getPoint(i / steps).normalize(), across = line.getTangent(i / steps).cross(out).normalize();
    for (const [a, o] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.3], [0.32, 0.5], [-0.32, 0.5], [-0.5, 0.3]]) positions.push(...p.clone().addScaledVector(across, a * wide).addScaledVector(out, o * thick).toArray());
  }
  for (let i = 0; i < steps; i++) for (let k = 0; k < 6; k++) { const a = i * 6 + k, b = i * 6 + ((k + 1) % 6); index.push(a, a + 6, b, b, a + 6, b + 6); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return paint(g, color);
}
/** A calfskin pack with a buckled flap, worn on two shoulder straps, with his greatcoat rolled and tied on top. */
function knapsack(): THREE.BufferGeometry[] {
  const hide = 0x6b4a33, flap = 0x7d5a3e, cloth = 0x8f8b80, white = 0xe4dfd0, sideways: V3 = [0, 0, Math.PI / 2];
  const back = (y: number, z: number, up = 0) => (x: number) => ({ at: [x, y, z] as V3, out: [0, up, -1] as V3 });
  return [
    pad([0, 1.225, -0.196], [0.31, 0.3, 0.13], hide), pad([0, 1.262, -0.256], [0.322, 0.238, 0.03], flap), pad([0, 1.372, -0.2], [0.322, 0.03, 0.135], flap),
    turned([[0.001, -0.186], [0.044, -0.188], [0.056, -0.178], [0.059, -0.15], [0.056, -0.05], [0.059, 0], [0.056, 0.05], [0.059, 0.15], [0.056, 0.178], [0.044, 0.188], [0.001, 0.186]], cloth, { sides: 14 }).rotateZ(Math.PI / 2).translate(0, 1.438, -0.2),
    ...[-1, 1].map((s) => strap([
      { at: [s * 0.095, 1.375, -0.15], out: [0, 0.6, -1] }, { at: [s * 0.104, 1.456, -0.066], out: [0, 1, -0.5] }, { at: [s * 0.108, 1.464, 0.015], out: [0, 1, 0.4] },
      onBody(s * 0.85, 1.38, 0.014), onBody(s * 1.2, 1.27, 0.014), onBody(s * 1.65, 1.18, 0.012), onBody(s * 2.2, 1.13, 0.012), { at: [s * 0.1, 1.11, -0.15], out: [0, -0.4, -1] },
    ], 0.034, white)),
    ...(isDetailed() ? [
      ...[-0.1, 0, 0.1].flatMap((x) => [
        strap([back(1.38, -0.262, 0.6)(x), back(1.34, -0.274)(x), back(1.16, -0.274)(x), back(1.13, -0.265)(x), back(1.095, -0.263)(x)], 0.017, white, 0.005),
        hoop([x, 1.165, -0.277], 0.012, 0.0028, BRASS, [Math.PI / 2, 0, 0], [1, 1, 1], [3, 8]), hoop([x * 1.25, 1.438, -0.2], 0.0585, 0.004, white, sideways, [1, 2, 1], [4, 14]),
      ]),
      ...[-0.188, 0.188].flatMap((x) => [0.017, 0.034].map((r) => hoop([x, 1.438, -0.2], r, 0.0025, 0x55524a, sideways, [1, 1, 1], [3, 12]))),
    ] : []),
  ];
}
/** Half the width of the lapels: broad with sharp corners under the collar, narrowing to the waist. */
const lapelWidth = (y: number) => (y > 1.37 ? 0.112 - (y - 1.37) * 0.42 : 0.058 + ((y - 1.06) / 0.31) ** 1.25 * 0.054);
const LAPELS = { bottom: 1.06, top: 1.445 };
/** Two cloth panels buttoned back over the chest, piped in the regiment's color, with a seam where they meet. */
function lapels(u: Outfit): THREE.BufferGeometry[] {
  const across = fewer(12, 6), up = fewer(16, 7), heightAt = (i: number) => LAPELS.bottom + ((LAPELS.top - LAPELS.bottom) * i) / up;
  const positions: number[] = [], index: number[] = [];
  for (let i = 0; i <= up; i++) for (let k = 0; k <= across; k++) { const y = heightAt(i); positions.push(...onChest(((k / across) * 2 - 1) * lapelWidth(y), y, 0.0075)); }
  for (let i = 0; i < up; i++) for (let k = 0; k < across; k++) { const a = i * (across + 1) + k, b = a + across + 1; index.push(a, a + 1, b, a + 1, b + 1, b); }
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cloth.setIndex(index);
  cloth.computeVertexNormals();
  const edge = (s: number) => Array.from({ length: 9 }, (_, i): V3 => { const y = heightAt((i / 8) * up); return onChest(s * lapelWidth(y), y, 0.004); });
  const piping = (points: V3[], thick: number, color: number) => limb(points, points.map(() => thick), color, { sides: 5, rings: 14 });
  return [
    paint(cloth, u.front), piping(edge(-1), 0.0055, u.trim), piping(edge(1), 0.0055, u.trim),
    piping(Array.from({ length: 5 }, (_, i) => onChest(((i / 4) * 2 - 1) * lapelWidth(LAPELS.bottom), LAPELS.bottom, 0.004)), 0.0055, u.trim),
    piping(Array.from({ length: 7 }, (_, i) => onChest(0, heightAt((i / 6) * up), 0.0095)), 0.0028, 0x3a3630),
  ];
}

/** The waist turns gradually: not at all at the belt, fully at the chest. */
const twistAt = (y: number) => THREE.MathUtils.smoothstep(y, 0.95, 1.28);
function twistBody(g: THREE.BufferGeometry, twist: number) {
  const position = g.attributes.position, normal = g.attributes.normal, up = vec([0, 1, 0]), v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const angle = -twist * twistAt(position.getY(i));
    v.fromBufferAttribute(position, i).applyAxisAngle(up, angle); position.setXYZ(i, v.x, v.y, v.z);
    v.fromBufferAttribute(normal, i).applyAxisAngle(up, angle); normal.setXYZ(i, v.x, v.y, v.z);
  }
}
/** Bends the upper body forward from the hips. */
/** How a musketeer's pack turns, leans and sinks with his body in each pose. */
export const packIn = (pose: FigurePose) => { const { lean = 0, twist = 0, drop = 0 } = MUSKET[pose]!; return { lean: lean * 1.5, twist: -twist * twistAt(PACK_HEIGHT), drop }; };
const PACK_HEIGHT = 1.25;
function leanBody(g: THREE.BufferGeometry, lean: number) {
  if (lean) g.translate(0, -0.9, 0).rotateX(lean * 1.5).translate(0, 0.9, 0);
}
function shoulderFor(side: 1 | -1, { lean = 0, twist = 0 }: Hold): V3 {
  return [side * 0.205 * Math.cos(twist), 1.41, side * 0.205 * Math.sin(twist) + lean * 0.7];
}
/** How deep an arm sinks into the body on its way from shoulder to elbow to hand. */
function sunk(shoulder: V3, elbow: V3, hand: V3, { lean = 0, twist = 0 }: Hold, armor: number): number {
  let deepest = 0;
  const check = (from: V3, to: V3, start: number, end: number, thick: number) => {
    for (let t = start; t <= end; t += 0.1) {
      const p = vec(from).lerp(vec(to), t);
      p.y -= 0.9; p.applyAxisAngle(vec([1, 0, 0]), -lean * 1.5); p.y += 0.9;
      p.applyAxisAngle(vec([0, 1, 0]), twist * twistAt(p.y));
      if (p.y > 0.84 && p.y < 1.45) deepest = Math.max(deepest, girth(p.y) + armor + thick - Math.hypot(p.x, p.z / TORSO_DEPTH));
    }
  };
  check(shoulder, elbow, 0.5, 1, 0.04);
  check(elbow, hand, 0, 1, 0.045);
  return deepest;
}
/** Elbows hang down and back, but swing outward as far as it takes to bring the forearm around the body instead of through it. */
function elbowFor(side: 1 | -1, shoulder: V3, hand: V3, hold: Hold, armor: number): V3 {
  const reach = vec(hand).sub(vec(shoulder)).normalize(), natural = vec(hold.wide ? [side, -0.25, 0.3] : (side < 0 && hold.elbow) || [side * 0.32, -0.45, -0.85]).applyAxisAngle(vec([0, 1, 0]), -(hold.twist ?? 0));
  let best: V3 = shoulder, least = Infinity;
  for (let turn = 0; turn <= 150; turn += 10) for (const way of [1, -1]) {
    const elbow = bend(shoulder, hand, 0.31, 0.3, natural.clone().applyAxisAngle(reach, (way * turn * Math.PI) / 180).toArray() as V3);
    // An elbow raised above the shoulder looks odd, so that only happens when nothing else will do.
    const cost = Math.max(0, sunk(shoulder, elbow, hand, hold, armor) - 0.012) + turn * 0.00006 + (hold.wide ? 0 : Math.max(0, elbow[1] - shoulder[1]) * 0.3);
    if (cost < least) { least = cost; best = elbow; }
  }
  return best;
}

interface Trunk { torso: THREE.BufferGeometry[]; head: THREE.BufferGeometry[] }
/** Torso and head, standing upright. They are the same in every pose, so they are sculpted once and copied. */
const ON_HEAD = 16;
function trunk(u: Outfit, nation: Nation, pack: boolean, streaming: boolean, features: Features): Trunk {
  const fine = isDetailed();
  const torso = [
    turned(TORSO, u.coat, { depth: TORSO_DEPTH, steps: 22 }),
    ...(u.front === u.coat ? [] : lapels(u)),
    // White cross belts, a waist belt and a high collar.
    ...[-1, 1].map((s) => strap(Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return onBody(a, 1.22 + s * 0.235 * Math.sin(a), s > 0 ? 0.011 : 0.008); }), 0.044, u.belts)),
    ball(onChest(0, 1.22, 0.02), [0.028, 0.034, 0.009], BRASS, 6),
    hoop([0, 1.49, 0], 0.078, 0.028, u.trim, [0, 0, 0], [1, 1.3, 0.9]),
    ...(u.armor ? [
      // A polished breastplate and backplate.
      turned([[0.15, 0.97], [0.158, 1.05], [0.185, 1.2], [0.212, 1.32], [0.19, 1.42], [0.1, 1.47]], u.armor, { depth: 0.84, steps: 18 }),
      hoop([0, 1.0, 0], 0.158, 0.016, BRASS, [0, 0, 0], [1, 1.6, 0.84]),
    ] : []),
    ...(u.cape ? [limb(streaming
      ? [[0, 1.45, -0.08], [0, 1.4, -0.42], [0, 1.28, -0.82], [0, 1.3, -1.2]]
      : [[0, 1.46, -0.08], [0, 1.26, -0.23], [0, 0.98, -0.36], [0, 0.72, -0.46]], [0.16, 0.25, 0.33, 0.38], u.cape, { sides: 14, rings: 10, flatten: 0.14 })] : []),
    // Coat tails with turned-back corners, and epaulettes.
    ...[-1, 1].flatMap((s) => [
      limb([[s * 0.075, 0.95, -0.085], [s * 0.095, 0.76, -0.125], [s * 0.085, 0.58, -0.135]], [0.075, 0.07, 0.035], u.coat, { flatten: 0.42 }),
      limb([[s * 0.04, 0.78, -0.15], [s * 0.055, 0.6, -0.158]], [0.022, 0.028], u.trim, { sides: 6, rings: 3, flatten: 0.4 }),
      ...(u.fringed ? epaulette(s, u.trim) : [ball([s * 0.205, 1.447, 0], [0.075, 0.024, 0.05], u.trim, 8)]),
    ]),
    pad([-0.175, 0.87, -0.09], [0.085, 0.13, 0.17], DARK), // cartridge box
    // A veteran's short sword at the hip.
    ...(u.sidearm ? [
      limb([[0.19, 0.98, 0.12], [0.215, 0.86, -0.06], [0.23, 0.62, -0.3], [0.235, 0.48, -0.44]], [0.017, 0.02, 0.017, 0.008], 0x17120f, { sides: 6, rings: 6 }),
      hoop([0.19, 0.99, 0.13], 0.042, 0.011, BRASS), limb([[0.19, 0.99, 0.13], [0.185, 1.08, 0.21]], [0.017, 0.014], DARK, { sides: 6, rings: 2 }),
      hoop([0, 1.0, 0], 0.158, 0.026, 0x3a2618, [0, 0, 0], [1, 1.4, 0.8]),
    ] : []),
    // White haversack, wooden canteen and bayonet scabbard on the left hip.
    ...(pack ? [
      pad([0.185, 0.87, -0.05], [0.06, 0.17, 0.17], 0xcfc6ae), turned([[0.001, -0.03], [0.062, -0.03], [0.066, 0], [0.062, 0.03], [0.001, 0.03]], 0x8a6238, { sides: 14 }).rotateZ(Math.PI / 2).translate(0.235, 0.86, -0.07),
      limb([[0.17, 0.86, -0.13], [0.185, 0.62, -0.18], [0.19, 0.42, -0.21]], [0.02, 0.015, 0.008], DARK, { sides: 6, rings: 4 }),
    ] : []),
    ...(fine && !u.armor ? buttons(u) : []),
    ...(pack ? [
      ...knapsack(),
    ] : []),
  ];
  const head = [
    ...face(features, !COVERS_EARS.includes(u.hair)),
    ...hair(u.hair, features).map(tuckHair),
    ...hatOf(u, nation, features),
  ];
  for (const g of head) {
    stretchHead(g, features);
    const finish = g.attributes.finish;
    for (let i = 0; i < finish.count; i++) finish.setX(i, finish.getX(i) + ON_HEAD); // the shader turns these when he looks around
  }
  return { torso, head };
}
/** Body from the waist up, with arms reaching for whatever is held. */
function upperBody(u: Outfit, hold: Hold, still: Trunk): THREE.BufferGeometry[] {
  const lean = hold.lean ?? 0;
  const tilt = hold.tilt ?? [0, 0, 0];
  const torso = [...still.torso.map((g) => g.clone()), ...(u.apron ? bib(u.apron) : [])], head = still.head.map((g) => g.clone());
  for (const g of head) g.translate(...tilt);
  if (hold.twist) for (const g of torso) twistBody(g, hold.twist);
  for (const g of [...torso, ...head]) leanBody(g, lean);

  const arm = (side: 1 | -1, held: V3) => {
    const shoulder = shoulderFor(side, hold);
    const armor = u.armor ? 0.03 : 0;
    // A first guess at the elbow settles how the hand turns. Then the forearm is aimed at the heel of that hand, where the wrist joins it.
    const cupped = hold.round && cup(hold.round, side), grasp = cupped?.grasp ?? graspOf(vec(held).sub(vec(elbowFor(side, shoulder, held, hold, armor))), hold.clasp ? vec([-side, 0, 0]) : vec(hold.along).multiplyScalar(hold.thumbBack && side < 0 ? -1 : 1), side, hold.clasp || typeof (side < 0 ? hold.right : hold.left) === 'number');
    const hand = cupped ? cupped.at : grasp.level ? onHand(held, grasp, -0.0036, 0.0048, 0) : held; // low enough for the thumb to press on the wood
    const joint = onHand(hand, grasp, 0, -0.056, 0.019);
    const elbow = elbowFor(side, shoulder, joint, hold, armor);
    // The sleeve stops at the wrist, which comes bare out of the open cuff.
    const before = (distance: number) => vec(joint).addScaledVector(vec(joint).sub(vec(elbow)).normalize(), -distance).toArray() as V3;
    return [
      limb([shoulder, vec(shoulder).lerp(vec(elbow), 0.5).toArray() as V3, elbow, before(0.055)], [0.069, 0.064, 0.055, 0.049, 0.052, 0.045, 0.04], u.coat, { sides: 11, rings: 16, hollowEnd: true }),
      limb([before(0.105), before(0.018)], [0.046, 0.05], u.trim, { sides: 11, rings: 2, hollowEnd: true }),
      limb([before(0.06), before(0.015), joint, onHand(hand, grasp, 0, -0.034, 0.02)], [0.028, 0.0265, 0.0215, 0.01], SKIN, { sides: 11, rings: 8 }),
      ...handAt(hand, grasp, side, side < 0 && !!hold.firing, hold.round),
    ];
  };
  return [...torso, ...head, ...arm(-1, grip(hold, hold.right)), ...arm(1, grip(hold, hold.left))];
}

/** A padded shoulder board with a rolled edge, and a fringe of woolen strands hanging from it. */
function epaulette(s: number, color: number): THREE.BufferGeometry[] {
  const x = s * 0.222, dark = new THREE.Color(color).multiplyScalar(0.62).getHex();
  const rim = (a: number, r: number, y: number): V3 => [x + s * Math.cos(a) * r, y, Math.sin(a) * r * 0.92];
  const strands = isDetailed() ? 17 : 0;
  return [
    limb([[s * 0.12, 1.478, 0], [s * 0.2, 1.462, 0], [s * 0.262, 1.438, 0]], [0.03, 0.05, 0.062], color, { sides: 10, rings: 6, flatten: 1 }).translate(0, -1.462, 0).scale(1, 0.34, 1).translate(0, 1.462, 0),
    limb(Array.from({ length: 9 }, (_, i) => rim(-2 + i * 0.5, 0.074, 1.436)), Array(9).fill(0.0125), color, { sides: 6, rings: 14 }),
    ...(strands ? Array.from({ length: strands }, (_, i) => { const a = -2 + (i / (strands - 1)) * 4; return limb([rim(a, 0.077, 1.43), rim(a, 0.087, 1.39), rim(a, 0.088, 1.352)], [0.0085, 0.0085, 0.0075], i % 2 ? dark : color, { sides: 5, rings: 3 }); })
      : [turned([[0.088, 1.355], [0.086, 1.41], [0.074, 1.432]], color, { sides: 10 }).translate(x, 0, 0)]),
  ];
}

function buttons(u: Outfit): THREE.BufferGeometry[] {
  const wide = u.front !== u.coat;
  return Array.from({ length: 7 }, (_, i) => 1.095 + i * 0.05).flatMap((y) => [-1, 1].map((s) => ball(onChest(s * (wide ? lapelWidth(y) - 0.016 : 0.032), y, wide ? 0.0105 : 0.004), [0.0085, 0.0085, 0.006], BRASS, 5)));
}

const bell = (v: number, at: number, width: number) => Math.exp(-(((v - at) / width) ** 2));
/** What makes one man's face different from another's. `wide` and `long` shape the whole head; keep `long` below 1, because longer faces look wrong. Shares are 1 for an ordinary face, and `age` runs from 0 to 1. */
interface Features { wide: number; long: number; jaw: number; chin: number; cheekbone: number; hollow: number; nose: number; broad: number; hook: number; brow: number; gap: number; open: number; mouth: number; lips: number; age: number; iris: number }
const PEOPLE: Features[] = [
  { wide: 1, long: 0.965, jaw: 1, chin: 1, cheekbone: 1, hollow: 0.3, nose: 1, broad: 1, hook: 0.2, brow: 1, gap: 0.0325, open: 1, mouth: 1, lips: 1, age: 0.3, iris: 0x4a3222 },
  { wide: 1.05, long: 0.945, jaw: 1.6, chin: 1.2, cheekbone: 0.9, hollow: 0.1, nose: 1.05, broad: 1.3, hook: 0, brow: 1.35, gap: 0.034, open: 0.82, mouth: 1.05, lips: 0.8, age: 1, iris: 0x55606a }, // an old soldier
  { wide: 1.03, long: 0.92, jaw: 0.95, chin: 0.7, cheekbone: 0.8, hollow: 0, nose: 0.78, broad: 0.88, hook: 0, brow: 0.75, gap: 0.033, open: 1.14, mouth: 0.92, lips: 1.2, age: 0, iris: 0x4d6b80 }, // a conscript of eighteen
  { wide: 0.96, long: 0.965, jaw: 0.7, chin: 1.3, cheekbone: 1.5, hollow: 1, nose: 1.22, broad: 0.86, hook: 1, brow: 1.1, gap: 0.031, open: 0.9, mouth: 0.95, lips: 0.75, age: 0.7, iris: 0x3a2a1e }, // gaunt and hook-nosed
  { wide: 0.97, long: 0.97, jaw: 1.3, chin: 1.45, cheekbone: 1.35, hollow: 0.5, nose: 1.02, broad: 0.92, hook: 0.35, brow: 1.2, gap: 0.0325, open: 0.94, mouth: 1.05, lips: 0.95, age: 0.15, iris: 0x5a6b4a },
  { wide: 1.09, long: 0.975, jaw: 1.9, chin: 0.9, cheekbone: 0.7, hollow: 0, nose: 0.98, broad: 1.45, hook: 0.1, brow: 1.45, gap: 0.0345, open: 0.84, mouth: 1.12, lips: 0.9, age: 0.75, iris: 0x4a3222 }, // heavy and broad
];
const EYE_LINE = 1.665, EYE_SIZE = 1.22, NOSE_TOP = 1.685, noseTip = (f: Features) => 1.635 - Math.max(0, f.nose - 1) * 0.045; // from here to the chin is about as far as up to the brows
/** How far the nose stands out from the face at this point. */
function noseAt(x: number, y: number, f: Features): number {
  const tip = noseTip(f), down = (NOSE_TOP - y) / (NOSE_TOP - tip), t = THREE.MathUtils.clamp(down, 0, 1);
  const ridge = 0.004 + 0.021 * f.nose * t ** 1.15 + 0.0055 * f.hook * bell(t, 0.42, 0.2);
  const ends = down > 1 ? 1 - THREE.MathUtils.smoothstep(tip - y, 0.001, 0.0145) : THREE.MathUtils.smoothstep(down, -0.25, 0.12);
  const wide = 0.0072 + 0.0052 * f.broad * t ** 1.6;
  return ridge * ends * bell(x, 0, wide) + 0.0085 * bell(Math.abs(x), 0.0118 * f.broad, 0.0052) * bell(y, tip - 0.003, 0.0068);
}
const headWidth = (low: number, f: Features) => 0.0765 - (0.0315 - 0.0135 * f.jaw) * low ** (1.3 + 0.35 * f.jaw);
/** Moves a point on a unit ball to where it belongs on a man's head. */
function skullPoint(x: number, y: number, z: number, f: Features) {
  const front = Math.max(0, z), low = Math.max(0, -y), side = Math.abs(x);
  const socket = front * bell(side, 0.4, 0.17) * bell(y, 0.09, 0.15);
  const cheek = front * bell(side, 0.62, 0.19) * bell(y, -0.12, 0.16);
  const hollow = front * bell(side, 0.6, 0.22) * bell(y, -0.46, 0.17) * f.hollow;
  const corner = bell(side, 0.72, 0.17) * bell(y, -0.56, 0.17) * bell(z, 0.25, 0.42); // where the jaw turns up toward the ear
  const px = x * headWidth(low, f) + Math.sign(x) * (0.006 * cheek * f.cheekbone - 0.006 * hollow + 0.0065 * corner * (0.5 + 0.5 * f.jaw)), py = 1.655 + y * 0.12;
  const pz = z * 0.102 + front * (0.008 * f.brow * bell(y, 0.29, 0.12) - 0.017 * socket + (0.038 + 0.013 * f.chin) * bell(side, 0, 0.35) * bell(y, -0.83, 0.15) + 0.0105 * bell(side, 0, 0.36) * bell(y, -0.49, 0.17) - 0.004 * bell(side, 0, 0.3) * bell(y, -0.65, 0.06))
    - low ** 2 * 0.018 * (z < 0 ? -1 : 0.4) + 0.004 + cheek * 0.0045 * f.cheekbone - hollow * 0.004 + (z > 0 ? noseAt(px, py, f) : 0);
  return { at: [px, py, pz] as V3, front, socket, cheek, hollow };
}
/** Stretches a finished head to its own width and length. Everything above the hat line keeps its size, so that every hat fits. */
function stretchHead(g: THREE.BufferGeometry, f: Features) {
  const position = g.attributes.position, HAT_LINE = 1.71;
  for (let i = 0; i < position.count; i++) {
    const below = Math.max(0, HAT_LINE - position.getY(i)), share = 1 + (f.wide - 1) * THREE.MathUtils.smoothstep(below, 0, 0.03);
    position.setX(i, position.getX(i) * share);
    // The whole head rises with a long face, so that every chin clears the collar.
    position.setY(i, position.getY(i) - below * (f.long - 1) + (f.long - 1) * 0.17);
  }
}
/** Presses hair against the head where it goes up into a hat, and lets it hang freely below. */
function tuckHair(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = g.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i), out = Math.hypot(x, z), room = 0.097 + 0.06 * THREE.MathUtils.smoothstep(1.682 - position.getY(i), 0, 0.06);
    if (out > room) { position.setX(i, (x * room) / out); position.setZ(i, (z * room) / out); }
  }
  g.computeVertexNormals();
  return g;
}
/** The point on the front of the face at this width and height, `off` meters clear of the skin. */
function onFace(f: Features, x: number, y: number, off: number): V3 {
  const up = (y - 1.655) / 0.12, across = x / headWidth(Math.max(0, -up), f);
  const [, , z] = skullPoint(across, up, Math.sqrt(Math.max(0, 1 - up * up - across * across)), f).at;
  return [x, y, z + off];
}
/** A point on the head, `turn` radians round from the nose toward his left, `off` meters clear of the skin. */
function onCheek(f: Features, turn: number, y: number, off: number): V3 {
  const up = THREE.MathUtils.clamp((y - 1.655) / 0.12, -0.99, 1), c = Math.sqrt(1 - up * up), [x, , z] = skullPoint(Math.sin(turn) * c, up, Math.cos(turn) * c, f).at;
  return [x + Math.sin(turn) * off, y, z + Math.cos(turn) * off];
}
/** A smooth skin over rows of points, each with `around` of them. A closed one wraps all the way round. */
function sheet(points: V3[], around: number, closed: boolean, color: number): THREE.BufferGeometry {
  const index: number[] = [], rows = points.length / around;
  for (let r = 0; r < rows - 1; r++) for (let k = 0; k < (closed ? around : around - 1); k++) {
    const a = r * around + k, b = r * around + ((k + 1) % around);
    index.push(a, a + around, b, b, a + around, b + around);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return paint(g, color);
}
/** An ear: a shallow bowl inside a rolled rim, with a fold, a hollow and a lobe. It leans back a little, and its back edge stands out from the head. */
function ear(s: 1 | -1): THREE.BufferGeometry[] {
  // So far forward, up and out from the middle of the ear.
  const at = (ahead: number, up: number, out: number): V3 => [s * (0.0805 + out + (0.014 - ahead) * 0.36), 1.655 + up, -0.004 + ahead - up * 0.2];
  const ridge = (points: [number, number][], out: number, radii: number[]) => limb(points.map(([ahead, up]) => at(ahead, up, out)), radii, SKIN, { sides: 6, rings: 18 });
  const bowl = ball([0, 0, 0], [0.0045, 0.028, 0.0155], SKIN, 9), spots = bowl.attributes.position;
  for (let i = 0; i < spots.count; i++) spots.setXYZ(i, ...at(spots.getZ(i) - 0.001, spots.getY(i) + 0.003, s * spots.getX(i) - 0.002));
  bowl.computeVertexNormals();
  return [
    bowl,
    ridge([[0.002, 0.001], [0.011, 0.007], [0.0135, 0.018], [0.008, 0.029], [-0.003, 0.0325], [-0.013, 0.026], [-0.0175, 0.012], [-0.016, -0.004], [-0.0095, -0.018], [-0.003, -0.026]], 0.0015, [0.0018, 0.0032, 0.0036, 0.0038, 0.0038, 0.0038, 0.0036, 0.0032, 0.003, 0.0026]), // the rim
    ridge([[0.002, 0.021], [-0.006, 0.015], [-0.0095, 0.004], [-0.008, -0.008], [-0.002, -0.0145], [0.004, -0.014]], 0.001, [0.0018, 0.003, 0.0032, 0.003, 0.0032, 0.0024]), // the fold inside it
    ball(at(0.002, -0.004, 0.0002), [0.0026, 0.0088, 0.0062], 0xa26a50, 7), // the hollow
    ball(at(0.0105, -0.005, 0.0012), [0.0032, 0.0062, 0.0036], SKIN, 6), ball(at(0.001, -0.0255, -0.0005), [0.0042, 0.0075, 0.0068], SKIN, 7), // the flap before it, and the lobe
  ];
}
/** A head with brow, eye sockets, nose, cheekbones, jaw and chin, and the features that sit on it. */
function face(f: Features, showsEars: boolean): THREE.BufferGeometry[] {
  const fine = isDetailed(), around = fewer(42, 14), down = fewer(34, 10);
  // Most of the polygons go to the front, around the nose and mouth. The back is under his hair.
  const directions = Array.from({ length: (down + 1) * around }, (_, i): V3 => {
    const t = ((i % around) / around) * 2 - 1, turn = Math.PI * t * (0.3 + 0.7 * t * t), v = Math.floor(i / around) / down;
    const polar = 0.02 + (Math.PI - 0.04) * (v + 0.065 * Math.sin(Math.PI * 2 * v));
    return [Math.sin(turn) * Math.sin(polar), Math.cos(polar), Math.cos(turn) * Math.sin(polar)];
  });
  const shaped = directions.map(([x, y, z]) => skullPoint(x, y, z, f));
  const skull = sheet(shaped.map((p) => p.at), around, true, SKIN), color = skull.attributes.color;
  shaped.forEach(({ at: [x, y], front, socket, cheek, hollow }, i) => {
    // Shaded sockets, ruddy cheeks and nose, a shadow of beard along the jaw, and the lines and bags that come with age.
    const up = directions[i][1], side = Math.abs(x), jaw = front * THREE.MathUtils.clamp((-up - 0.3) * 3, 0, 1) * (0.45 + 0.75 * f.age);
    const fold = front * bell(side, 0.017 + (MOUTH[1] + 0.03 - y) * 0.45, 0.0045) * bell(y, MOUTH[1] + 0.017, 0.014), bag = front * bell(side, f.gap, 0.013) * bell(y, 1.6515, 0.0045);
    const shade = 1 - 0.3 * socket - 0.22 * bell(up, -0.98, 0.2) - 0.14 * hollow - f.age * (0.2 * fold + 0.16 * bag), red = Math.min(1, cheek + 0.7 * front * bell(side, 0, 0.014) * bell(y, noseTip(f), 0.012));
    color.setXYZ(i, color.getX(i) * shade * (1 + 0.05 * red - 0.16 * jaw), color.getY(i) * shade * (1 - 0.16 * red - 0.17 * jaw), color.getZ(i) * shade * (1 - 0.18 * red - 0.1 * jaw));
  });
  const both = (make: (s: 1 | -1) => THREE.BufferGeometry[]) => [...make(-1), ...make(1)];
  const shared = [
    skull, limb([[0, 1.55, 0], [0, 1.47, -0.012]], [0.05, 0.054], SKIN, { rings: 3 }),
    ...both((s) => (!showsEars ? [] : fine ? ear(s) : [ball([s * 0.082, 1.655, -0.008], [0.01, 0.031, 0.018], SKIN, 6)])),
  ];
  const eye = f.gap, depth = onFace(f, eye, EYE_LINE, 0)[2];
  if (!fine) return [...shared, limb([[0, 1.678, 0.098], [0, 1.652, 0.112], [0, noseTip(f), 0.12]], [0.0085, 0.0095, 0.0145], SKIN, { sides: 7, rings: 5 }), ...both((s) => [ball([s * eye, EYE_LINE, depth], [0.011, 0.006, 0.005], 0x2b2119, 5)])];
  const w = 0.021 * f.mouth, l = f.lips, lip = MOUTH[1], lid = 0.0052 * f.open;
  // Points on the eyeball's surface, for the lids to lie on. `socket` is how deep its center sits.
  const socket = depth + 0.0066 - 0.0128 * EYE_SIZE;
  const onEye = (s: number, x: number, y: number): V3 => [s * (eye + x * EYE_SIZE), EYE_LINE + y * EYE_SIZE, socket + Math.sqrt(Math.max(0, 0.0128 ** 2 - x * x * 0.8 - y * y)) * EYE_SIZE * 0.98];
  return [
    ...shared,
    limb([onFace(f, -w, lip + 0.0015, -0.001), onFace(f, -w * 0.4, lip + 0.005, 0), onFace(f, 0, lip + 0.0037, 0), onFace(f, w * 0.4, lip + 0.005, 0), onFace(f, w, lip + 0.0015, -0.001)], [0.0016, 0.0036 * l, 0.0038 * l, 0.0036 * l, 0.0016], LIPS, { sides: 6, rings: 8 }),
    limb([onFace(f, -w * 0.88, lip - 0.0005, -0.001), onFace(f, 0, lip - 0.0042, 0), onFace(f, w * 0.88, lip - 0.0005, -0.001)], [0.0016, 0.005 * l, 0.0016], LIPS, { sides: 6, rings: 7 }),
    ...both((s) => [
      ball([s * 0.0062 * f.broad, noseTip(f) - 0.0082, onFace(f, 0.0062, noseTip(f) - 0.0082, 0)[2]], [0.0031, 0.0022, 0.0036], 0x53301f, 4), // nostril
      ball([s * eye, EYE_LINE, socket], [0.0136 * EYE_SIZE, 0.0112 * EYE_SIZE, 0.0118 * EYE_SIZE], EYE, 8),
      ball(onEye(s, -0.0004, 0.0004), [0.0053 * EYE_SIZE, 0.0055 * EYE_SIZE, 0.0018], f.iris, 7), ball(onEye(s, -0.0004, 0.0004).map((v, i) => (i === 2 ? v + 0.0011 : v)) as V3, [0.0025 * EYE_SIZE, 0.0026 * EYE_SIZE, 0.0011], 0x120d0a, 5),
      // Heavy upper lids, thinner lower ones.
      limb([onEye(s, -0.0135, -0.001), onEye(s, -0.006, lid * 0.95), onEye(s, 0.002, lid * 1.12), onEye(s, 0.0095, lid * 0.6), onEye(s, 0.0145, -0.0018)], [0.0024, 0.0037, 0.0042, 0.0038, 0.0024], SKIN, { sides: 6, rings: 9 }),
      limb([onEye(s, -0.0135, -0.0015), onEye(s, -0.004, -0.0062 * f.open), onEye(s, 0.005, -0.0064 * f.open), onEye(s, 0.0145, -0.002)], [0.002, 0.0026, 0.0027, 0.002], SKIN, { sides: 5, rings: 8 }),
      limb([onFace(f, s * 0.0135, 1.6865, 0.0008), onFace(f, s * 0.03, 1.6925, 0.0012), onFace(f, s * 0.053, 1.6865, 0.0008)], [0.0034 * f.brow, 0.0046 * f.brow, 0.0018], HAIR, { sides: 5, rings: 7 }),
    ]),
  ];
}

/** Which way a closed hand faces: `u` runs through the fist toward the thumb, `w` from wrist to knuckles, `v` out of the back of the hand. `level` is the grip on a weapon that points ahead. */
interface Grasp { u: THREE.Vector3; w: THREE.Vector3; v: THREE.Vector3; level: boolean }
const onHand = (at: V3, { u, w, v }: Grasp, a: number, b: number, c: number): V3 =>
  vec(at).addScaledVector(u, a).addScaledVector(w, b).addScaledVector(v, c).toArray() as V3;
/** How a hand turns to close around whatever runs along `axis`, at the end of a forearm pointing along `reach`. */
function graspOf(reach: THREE.Vector3, axis: THREE.Vector3, side: 1 | -1, holding: boolean): Grasp {
  let u = axis.normalize();
  // An empty hand hanging beside a weapon must not try to grip along its own forearm.
  if (!holding && Math.abs(u.dot(reach) / reach.length()) > 0.8) u = Math.abs(reach.z) < 0.8 * reach.length() ? vec([0, 0, 1]) : vec([0, 1, 0]);
  // A right hand holds a level weapon from its right side, thumb over the top and fingers underneath, slanting forward along it.
  const level = holding && side < 0 && u.z > 0.7;
  if (level) {
    const over = vec([0, 1, 0]).addScaledVector(u, -u.y).normalize();
    reach.copy(u).multiplyScalar(0.6).addScaledVector(over, -0.8);
    u = u.clone().multiplyScalar(0.8).addScaledVector(over, 0.6);
  }
  const w = reach.addScaledVector(u, -reach.dot(u));
  if (w.lengthSq() < 1e-4) w.set(0, 0, 1).addScaledVector(u, -u.z);
  w.normalize();
  return { u, w, v: u.clone().cross(w).multiplyScalar(side), level };
}
/** How an open palm lies against something round. */
function cup({ at, size, right, left, fingers }: Round, side: 1 | -1): { at: V3; grasp: Grasp } {
  // `v` comes out of the back of the hand, and `w` runs along it to the fingers.
  const v = vec(side < 0 ? right : left).normalize(), w = vec(fingers).addScaledVector(v, -vec(fingers).dot(v)).normalize(), u = side < 0 ? v.clone().cross(w) : w.clone().cross(v);
  return { at: vec(at).addScaledVector(v, size - 0.004).addScaledVector(w, 0.012).toArray() as V3, grasp: { u, v, w, level: false } };
}
function handAt(at: V3, grasp: Grasp, side: 1 | -1, firing: boolean, round?: Round): THREE.BufferGeometry[] {
  if (!isDetailed()) return [ball(at, [0.036, 0.044, 0.04], SKIN, 6)];
  const { u, w, v } = grasp, place = (a: number, b: number, c: number) => onHand(at, grasp, a, b, c);
  /** A place so far around something round toward the fingertips, to the side of that, and off its surface. */
  const around = (turn: number, aside: number, off: number): V3 => {
    const across = aside / round!.size, way = v.clone().multiplyScalar(Math.cos(turn)).addScaledVector(w, Math.sin(turn)).multiplyScalar(Math.cos(across)).addScaledVector(u, Math.sin(across));
    return vec(round!.at).addScaledVector(way, round!.size + off).toArray() as V3;
  };
  // The back of the hand is modelled flat, then stood on the axes of the grip.
  const palm = loft([[-0.072, 0.019, 0.003, 0.035], [-0.062, 0.0235, -0.002, 0.039], [-0.042, 0.0285, 0.002, 0.0395], [-0.015, 0.036, 0.009, 0.039], [0.004, 0.039, 0.011, 0.038], [0.02, 0.037, 0.015, 0.032]], SKIN, 0.8, 12);
  if (side > 0) palm.index!.array.reverse(); // a left hand is a mirror image, which turns its surface inside out
  palm.applyMatrix4(new THREE.Matrix4().makeBasis(u, v, w).setPosition(...at));
  palm.computeVertexNormals();
  // A thin plate lying flat on the tip of a finger, which points along `ahead` and has its back toward `out`.
  const nail = (tip: V3, ahead: V3, out: V3, radius: number, wide: number) => {
    const turn = (d: V3) => vec(place(...d)).sub(vec(at)).normalize(), face = turn(out), long = turn(ahead), across = long.clone().cross(face);
    return ball([0, 0, 0], [wide, wide * 1.25, 0.0011], NAIL, 6).applyMatrix4(new THREE.Matrix4().makeBasis(across, long, face).setPosition(vec(place(...tip)).addScaledVector(face, radius)));
  };
  // Offset along the grip, length and thickness of each finger, from the little finger to the first.
  const fingers = ([[-0.03, 0.86, 0.0082], [-0.0105, 0.97, 0.0092], [0.0095, 1.03, 0.0095], [0.029, 0.96, 0.0093]] as const).flatMap(([offset, long, thick], i) => {
    const slant = (i - 1.5) * 0.0012;
    if (round) {
      // From the knuckle down onto the curve, then bent around it, so that all of it touches.
      const bent = [0.62, 0.8, 0.98, 1.16, 1.34].map((t) => around(t * long * 0.079 / round.size, offset * 1.08, thick * 0.9)), tip = around(1.36 * long * 0.079 / round.size, offset * 1.08, thick * 1.75);
      return [limb([place(offset, -0.008, 0.018), place(offset, 0.016, 0.0165), ...bent], [1, 1.02, 1.03, 0.96, 0.96, 0.88, 0.74].map((r) => r * thick), SKIN, { sides: 7, rings: 11 }), ball(tip, [0.0043, 0.0043, 0.0011], NAIL, 6)];
    }
    // The first finger reaches along the side of the stock and hooks in front of the trigger.
    if (firing && i === 3) return [
      limb([place(offset, -0.006, 0.0265), place(0.0295, 0.027, 0.0285), place(0.029, 0.051, 0.021), place(0.028, 0.06, 0.002), place(0.0255, 0.0555, -0.0155)], [1, 1, 1.03, 0.94, 0.98, 0.88, 0.74].map((r) => r * thick), SKIN, { sides: 7, rings: 11 }),
      nail([0.0265, 0.058, -0.009], [-0.1, -0.25, -0.95], [0, 0.95, -0.25], thick * 0.8, 0.0043),
    ];
    return [
      limb([place(offset, -0.006, 0.0265), place(offset + slant * 0.5, 0.034 * long, 0.022), place(offset + slant, 0.04 * long, -0.004), place(offset * 0.95 + slant, 0.026 * long, -0.022), place(offset * 0.92 + slant, 0.01, -0.027)],
        [1, 1, 1.03, 0.94, 0.98, 0.88, 0.74].map((r) => r * thick), SKIN, { sides: 7, rings: 11 }),
      nail([offset * 0.93 + slant, 0.0055 + 0.0095 * long, -0.0255], [0, -0.95, -0.3], [0, 0.3, -0.95], thick * 0.8, 0.0043),
    ];
  });
  if (round) return [palm, ...fingers,
    limb([place(0.008, -0.05, 0.018), place(0.026, -0.03, 0.014), around(0.06, 0.055, 0.0115)], [0.012, 0.0165, 0.0125], SKIN, { sides: 8, rings: 5 }),
    limb([around(0.02, 0.052, 0.0115), around(0.14, 0.068, 0.0105), around(0.28, 0.081, 0.0095), around(0.42, 0.09, 0.0085)], [0.0122, 0.0112, 0.0114, 0.0105, 0.0106, 0.0078], SKIN, { sides: 8, rings: 9 }),
    ball(around(0.4, 0.089, 0.0165), [0.0056, 0.0056, 0.0011], NAIL, 6)];
  const thumb = [
    limb([place(0.012, -0.05, 0.02), place(0.027, -0.034, 0.008), place(0.037, -0.017, -0.008)], [0.012, 0.0165, 0.0125], SKIN, { sides: 8, rings: 5 }),
    limb([place(0.035, -0.021, -0.005), place(0.043, -0.007, -0.02), place(0.043, 0.012, -0.028), place(0.041, 0.027, -0.028)], [0.0122, 0.0112, 0.0114, 0.0105, 0.0106, 0.0078], SKIN, { sides: 8, rings: 9 }),
    nail([0.0415, 0.0215, -0.028], [0, 1, 0], [0.2, 0, -0.98], 0.0092, 0.0056),
  ];
  return [palm, ...fingers, ...thumb];
}

/** A full beard that follows the jaw from ear to ear, thickest at the chin, with a ragged edge. */
function beard(f: Features): THREE.BufferGeometry {
  const across = fewer(27, 9), rows = fewer(9, 5), points: V3[] = [];
  for (let r = 0; r < rows; r++) for (let k = 0; k < across; k++) {
    const t = r / (rows - 1), turn = ((k / (across - 1)) * 2 - 1) * 1.5, middle = bell(turn, 0, 0.5);
    const top = 1.635 - 0.0515 * Math.min(1, bell(turn, 0, 0.62) * 1.12), y = top + (1.54 - top) * Math.min(1, t * 1.15), up = THREE.MathUtils.clamp((y - 1.655) / 0.12, -0.97, 1), c = Math.sqrt(1 - up * up);
    const [x, , z] = skullPoint(Math.sin(turn) * c, up, Math.cos(turn) * c, f).at;
    const thick = -0.002 + Math.sin(Math.PI * Math.min(0.75, t * 0.8)) * (0.0115 + 0.006 * middle) + (t > 0.2 ? 0.0016 * Math.sin(k * 2.3) : 0), droop = t ** 3 * (0.006 + 0.02 * middle + 0.004 * Math.sin(k * 2.3));
    points.push([x + Math.sin(turn) * thick, y - droop, (z + Math.cos(turn) * thick) * (t === 1 ? 0.8 : 1)]);
  }
  return sheet(points, across, false, HAIR);
}

const COVERS_EARS = [3, 4]; // the long ways to wear it
/** Six ways to wear hair and whiskers. */
function hair(style: number, f: Features): THREE.BufferGeometry[] {
  const both = (make: (s: 1 | -1) => THREE.BufferGeometry[]) => [...make(-1), ...make(1)];
  const crop = ball([0, 1.665, -0.03], [0.0915, 0.11, 0.095], HAIR, 9);
  // Whiskers lie on the cheek just in front of the ear.
  const sideburns = (length: number) => both((s) => [limb([onCheek(f, s * 1.4, 1.705, 0), onCheek(f, s * 1.36, 1.66, 0), onCheek(f, s * 1.3, 1.625, 0), onCheek(f, s * 1.18, 1.622 - length, 0)], [0.012, 0.0125, 0.012, 0.004], HAIR, { sides: 7, rings: 7 })]);
  const moustache = (width: number, lift: number) => both((s) => [limb([onFace(f, 0, MOUTH[1] + 0.019, 0.003), onFace(f, s * width * 0.55, MOUTH[1] + 0.013, 0.003), onFace(f, s * Math.min(width, 0.05), MOUTH[1] + 0.013 + lift, width > 0.05 ? 0.014 : 0.002)], [0.01, 0.009, 0.003], HAIR, { sides: 5, rings: 4 })]);
  switch (style) {
    case 0: return [crop, ...sideburns(0.04), ...moustache(0.036, -0.004)];
    case 1: return [crop, ...sideburns(0.04), ...moustache(0.034, -0.01), beard(f)];
    case 2: return [ // clean shaven, with a ribboned queue
      crop, limb([[0, 1.66, -0.11], [0, 1.54, -0.155], [0, 1.36, -0.15]], [0.034, 0.026, 0.01], HAIR, { rings: 7 }), ball([0, 1.575, -0.15], [0.036, 0.016, 0.026], DARK, 6),
    ];
    case 3: return [ // shoulder length
      crop, ball([0, 1.59, -0.055], [0.105, 0.125, 0.07], HAIR, 9),
      ...both((s) => [limb([[s * 0.088, 1.7, 0.0], [s * 0.101, 1.58, 0.0], [s * 0.096, 1.49, 0.01]], [0.024, 0.032, 0.012], HAIR, { rings: 6 })]),
    ];
    case 4: return [ // wavy hair and a goatee
      crop, ...Array.from({ length: 13 }, (_, i) => { // wavy locks all around the back, from one temple to the other
        const a = 1.25 + (i / 12) * (Math.PI * 2 - 2.5), long = 0.1 + 0.03 * Math.sin(i * 2.4), x = Math.sin(a), z = Math.cos(a);
        const lock = (y: number, out: number, wave: number): V3 => [x * (0.0835 + out) + z * wave, y, z * (0.094 + out) - 0.018 - x * wave];
        return limb([lock(1.71, 0, 0), lock(1.67, 0.012, 0.008), lock(1.71 - long * 0.75, 0.008, -0.008), lock(1.71 - long, 0.02, 0.004)], [0.02, 0.023, 0.018, 0.005], HAIR, { sides: 6, rings: 7 });
      }),
      limb([onFace(f, 0, 1.576, 0), onFace(f, 0, 1.559, 0), [0, 1.532, 0.082]], [0.007, 0.0165, 0.006], HAIR, { sides: 7, rings: 5 }),
    ];
    default: return [crop, ...sideburns(0.02), ...moustache(0.062, 0.03)]; // a grand curled moustache
  }
}

const upright = (at: V3, height: number, width: number, color: number) =>
  limb([at, [at[0], at[1] + height * 0.5, at[2]], [at[0], at[1] + height, at[2] - 0.01]], [width * 0.65, width, width * 0.35], color, { rings: 6 });
/** White cords hung around the front of a hat, always just outside it, with a tassel on one side. `radius` is how wide the hat is at a height. */
function cords(radius: (y: number) => number, high: number, low: number, depth = 1): THREE.BufferGeometry[] {
  const at = (angle: number, y: number): V3 => { const r = radius(y) + 0.006; return [Math.sin(angle) * r, y, Math.cos(angle) * r * depth]; };
  const loop = (sag: number) => limb(Array.from({ length: 11 }, (_, i) => { const t = i / 5 - 1; return at(t * 1.75, sag + (high - sag) * t * t); }), Array(11).fill(0.0065), LEATHER, { sides: 5, rings: 20 });
  const end = at(-1.75, high);
  return [loop(low), loop(low + 0.022), limb([end, [end[0] - 0.012, high - 0.05, end[2]], [end[0] - 0.012, high - 0.1, end[2]]], [0.006, 0.006, 0.006], LEATHER, { sides: 5, rings: 4 }), limb([[end[0] - 0.012, high - 0.1, end[2]], [end[0] - 0.012, high - 0.145, end[2]]], [0.014, 0.012], LEATHER, { sides: 6, rings: 2 })];
}
/** The straight-line value of a curve given as [position, value], sorted by position. */
const between = (curve: [number, number][]) => (at: number) => {
  const i = Math.max(1, Math.min(curve.length - 1, curve.findIndex(([p]) => p >= at))), [[p0, v0], [p1, v1]] = [curve[i - 1], curve[i]];
  return v0 + ((v1 - v0) * (at - p0)) / (p1 - p0);
};
const visor = (color = 0x0f0f10) => ball([0, 1.715, 0.085], [0.09, 0.011, 0.068], color, 8);

// --- Hat plates. Emblems are drawn as strokes of [points, thickness, height], inside a square that runs from -1 to 1, then pressed into the metal.
type Stroke = [[number, number][], number[], number];
const mirrored = (make: (s: 1 | -1) => Stroke[]) => [...make(-1), ...make(1)];
/** Spread wings with long flight feathers under a row of short ones, a fanned tail, and legs with claws. */
const WINGS: Stroke[] = [
  ...mirrored((s) => [
    ...[[0.22, 0.3, 0.2, -0.3], [0.36, 0.38, 0.36, -0.38], [0.5, 0.45, 0.52, -0.36], [0.64, 0.49, 0.67, -0.25], [0.77, 0.51, 0.8, -0.08], [0.88, 0.5, 0.92, 0.14]].map(([x, y, tx, ty]): Stroke => [[[s * x, y], [s * tx, ty]], [0.085, 0.07, 0.04], 0.62]),
    ...[[0.2, 0.36, 0.2, 0.06], [0.34, 0.43, 0.35, 0.1], [0.48, 0.5, 0.5, 0.15], [0.62, 0.54, 0.65, 0.22], [0.75, 0.56, 0.78, 0.3]].map(([x, y, tx, ty]): Stroke => [[[s * x, y], [s * tx, ty]], [0.08, 0.075, 0.05], 0.85]),
    [[[s * 0.1, 0.3], [s * 0.34, 0.52], [s * 0.62, 0.64], [s * 0.9, 0.6]], [0.1, 0.1, 0.085, 0.05], 1],
    [[[s * 0.02, -0.34], [s * 0.1, -0.7]], [0.06, 0.06], 0.6], [[[s * 0.05, -0.32], [s * 0.25, -0.62]], [0.06, 0.05], 0.6],
    [[[s * 0.1, -0.22], [s * 0.3, -0.4]], [0.075, 0.045], 0.85], [[[s * 0.3, -0.4], [s * 0.42, -0.42]], [0.03, 0.03], 0.8], [[[s * 0.3, -0.4], [s * 0.36, -0.52]], [0.03, 0.03], 0.8],
  ]),
  [[[0, 0.3], [0, 0], [0, -0.3]], [0.15, 0.2, 0.12], 1.1], [[[0, -0.3], [0, -0.76]], [0.06, 0.065], 0.65],
];
const crown = (y: number, size: number): Stroke[] => ([
  [[[-0.3, 0], [0, -0.04], [0.3, 0]], [0.06, 0.06, 0.06], 0.95],
  ...mirrored((s) => [[[[s * 0.3, 0.04], [s * 0.36, 0.24], [s * 0.18, 0.38], [0, 0.34]], [0.055, 0.06, 0.05, 0.045], 0.85], [[[s * 0.24, 0.1], [s * 0.24, 0.11]], [0.04, 0.04], 0.9]]),
  [[[0, 0], [0, 0.34]], [0.05, 0.05], 0.85], [[[0, 0.42], [0, 0.56]], [0.035, 0.035], 0.9], [[[-0.07, 0.49], [0.07, 0.49]], [0.035, 0.035], 0.9],
] as Stroke[]).map(([points, thick, height]) => [points.map(([x, py]) => [x * size, y + py * size]), thick.map((t) => t * size), height]);
/** Two laurel branches, tied at the bottom. */
const LAUREL = mirrored((s) => Array.from({ length: 7 }, (_, i): Stroke => {
  const a = 0.22 + i * 0.27, x = Math.sin(a) * 0.84, y = -Math.cos(a) * 0.86 + 0.02, along = a + (i % 2 ? 0.5 : -0.35);
  return [[[s * x, y], [s * (x + Math.cos(along) * 0.15), y + Math.sin(along) * 0.15]], [0.045, 0.065, 0.02], 0.6];
}));
const head = (s: number, out: number): Stroke[] => [[[[s * out * 0.3, 0.2], [s * out, 0.48], [s * (out + 0.03), 0.66]], [0.11, 0.085, 0.095], 1.3], [[[s * (out + 0.09), 0.67], [s * (out + 0.2), 0.64], [s * (out + 0.22), 0.57]], [0.055, 0.04, 0.02], 1.2]];
const LOW_WINGS = WINGS.map(([points, thick, height]): Stroke => [points.map(([x, y]) => [x, y * 0.92 - 0.1]), thick, height]);
const EAGLE: Stroke[] = [...LOW_WINGS, ...head(1, 0.02), ...crown(0.84, 0.42), [[[-0.46, -0.6], [0.46, -0.6]], [0.05, 0.065, 0.05], 0.75]];
const TWO_HEADED_EAGLE: Stroke[] = [...LOW_WINGS, ...head(-1, 0.14), ...head(1, 0.14), ...crown(0.84, 0.46), [[[0, 0.03], [0, -0.2]], [0.14, 0.12, 0.05], 1.45]];
const GRENADE: Stroke[] = [
  [[[0, -0.46], [0, -0.38]], [0.36, 0.36], 1.25], [[[-0.13, 0.02], [0.13, 0.02]], [0.07, 0.07], 1.2], [[[-0.3, -0.42], [0, -0.5], [0.3, -0.42]], [0.035, 0.035, 0.035], 1.45],
  ...[-0.55, -0.32, -0.12, 0.12, 0.32, 0.55].map((x, i): Stroke => [[[x * 0.3, 0.12], [x * 0.95, 0.42], [x * 0.7 + (i % 2 ? 0.05 : -0.05), 0.94 - Math.abs(x) * 0.55]], [0.075, 0.09, 0.02], 0.9]),
  ...LAUREL,
];
const CROWN_AND_CYPHER: Stroke[] = [
  ...crown(0.38, 1), ...LAUREL,
  [[[-0.12, 0.02], [-0.3, 0.12], [-0.47, -0.02], [-0.47, -0.36], [-0.3, -0.5], [-0.12, -0.4], [-0.12, -0.2], [-0.27, -0.2]], [0.065, 0.075, 0.075, 0.065], 1], // G
  [[[0.12, -0.48], [0.12, 0.1]], [0.07, 0.07], 1], [[[0.12, 0.09], [0.36, 0.08], [0.43, -0.07], [0.33, -0.19], [0.12, -0.18]], [0.06, 0.065, 0.06], 1], [[[0.24, -0.18], [0.46, -0.48]], [0.065, 0.065], 1], // R
];
const EMBLEM: Record<Nation, Stroke[]> = { france: EAGLE, britain: CROWN_AND_CYPHER, prussia: EAGLE, russia: GRENADE, austria: TWO_HEADED_EAGLE };
/** The outline of the metal behind the emblem, in the same square. */
const SHIELD: [number, number][] = [[0, -1.12], [0.42, -0.98], [0.78, -0.68], [0.94, -0.2], [0.96, 0.4], [0.9, 0.86], [0.55, 1.0], [0, 1.16], [-0.55, 1.0], [-0.9, 0.86], [-0.96, 0.4], [-0.94, -0.2], [-0.78, -0.68], [-0.42, -0.98]];
const SUNBURST: [number, number][] = Array.from({ length: 26 }, (_, i) => { const a = (i / 26) * Math.PI * 2, far = i % 2 ? 0.98 : 1.24; return [Math.sin(a) * far, Math.cos(a) * far]; });
/** How high the metal is pressed up at a point. Strokes melt into each other, as they do in stamped and polished brass. */
function pressed(emblem: Stroke[], x: number, y: number): number {
  let total = 0;
  for (const [points, thick, height] of emblem) {
    let best = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, ay] = points[i], [bx, by] = points[i + 1], dx = bx - ax, dy = by - ay;
      const t = THREE.MathUtils.clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1), along = ((i + t) / (points.length - 1)) * (thick.length - 1), k = Math.min(thick.length - 2, Math.floor(along));
      const wide = thick[k] + (thick[k + 1] - thick[k]) * (along - k), away = Math.hypot(x - ax - dx * t, y - ay - dy * t) / wide;
      if (away < 2) best = Math.max(best, height * Math.exp(-1.1 * away ** (2.6 + 16 * Math.max(0, wide - 0.2))));
    }
    total += best ** 5;
  }
  return total ** 0.2;
}
/** A stamped metal plate with an emblem on it, bent around the front of a hat. `front` is how far forward the hat reaches at a point. */
function hatPlate(emblem: Stroke[], outline: [number, number][], y: number, size: number, front: (x: number, y: number) => number): THREE.BufferGeometry[] {
  const at = (px: number, py: number, off: number): V3 => [px * size, y + py * size, front(px * size, y + py * size) + off];
  const rings: [number, number][] = [[1, -0.004], [1, 0.0032], [0.95, 0.0048], [0.89, 0.0028], [0.45, 0.002], [0.02, 0.002]];
  const base = sheet(rings.flatMap(([share, off]) => outline.map(([px, py]) => at(px * share, py * share, off))), outline.length, true, BRASS);
  base.index!.array.reverse();
  base.computeVertexNormals();
  return isDetailed() ? [base, relief(emblem, outline, y, size, front)] : [base];
}
/** The pressed part of a plate. A `bare` one is stamped into the metal of the hat itself: only what stands up shows, and the rest lies just under the surface. */
function relief(emblem: Stroke[], outline: [number, number][], y: number, size: number, front: (x: number, y: number) => number, bare = false): THREE.BufferGeometry {
  const at = (px: number, py: number, off: number): V3 => [px * size, y + py * size, front(px * size, y + py * size) + off];
  // It fills the outline, or the middle of a sunburst.
  const round = outline === SUNBURST, across = 33, up = 37, top = round ? 0.84 : 1.02, bottom = round ? -0.84 : -0.98, heights: number[] = [], points: V3[] = [];
  const reach = (py: number) => {
    if (round) return Math.sqrt(Math.max(0, 0.72 - py * py));
    let wide = 0;
    outline.forEach(([ax, ay], i) => { const [bx, by] = outline[(i + 1) % outline.length], [low, high] = [Math.min(ay, by), Math.max(ay, by)], p = py / 0.9; if (p >= low && p <= high && high > low) wide = Math.max(wide, Math.abs(ax + ((bx - ax) * (p - ay)) / (by - ay))); });
    return wide * 0.9;
  };
  for (let j = 0; j < up; j++) for (let i = 0; i < across; i++) {
    const py = top + ((bottom - top) * j) / (up - 1), px = ((i / (across - 1)) * 2 - 1) * reach(py), edge = i === 0 || j === 0 || i === across - 1 || j === up - 1;
    const height = edge ? 0 : pressed(emblem, px / (round ? 0.8 : 0.86), py / (round ? 0.8 : 0.9));
    heights.push(height);
    points.push(at(px, py, bare ? height * size * 0.085 - 0.0012 : edge ? 0.001 : 0.003 + height * size * 0.085));
  }
  const metal = sheet(points, across, false, BRASS), color = metal.attributes.color, flat = bare ? 0.92 : 0.66;
  // Tarnish gathers in the hollows, and polish brightens whatever stands out.
  heights.forEach((height, i) => {
    const around = [i - 1, i + 1, i - across, i + across].map((k) => heights[k] ?? height), hollow = around.reduce((sum, h) => sum + h, 0) / 4 - height;
    const shade = THREE.MathUtils.clamp(flat + (1 - flat) * Math.min(1, height) - 1.5 * hollow, 0.3, 1.12);
    color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade * (0.9 + 0.1 * shade), color.getZ(i) * shade * (0.75 + 0.25 * shade));
  });
  return metal;
}
/** The front of a round hat, from its radius at each height. */
const roundFront = (radius: (y: number) => number, depth = 1) => (x: number, y: number) => Math.sqrt(Math.max(0, radius(y) ** 2 - x * x)) * depth;

function hatOf(u: Outfit, nation: Nation, features: Features): THREE.BufferGeometry[] {
  const top = nation === 'britain' ? 0.118 : 0.142;
  const crest = (color: number, size: number) => limb([[0, 1.79, 0.13], [0, 1.95, 0.06], [0, 1.94, -0.08], [0, 1.78, -0.16]], [0.028 * size, 0.05 * size, 0.05 * size, 0.028 * size], color, { rings: 12, flatten: 0.8 });
  const shell = (color: number) => turned([[0.112, 1.68], [0.118, 1.73], [0.108, 1.81], [0.06, 1.87], [0.001, 1.885]], color, { steps: 14, depth: 1.12 });
  const shako = between([[1.7, 0.104], [1.74, 0.109], [1.9, top - 0.011], [1.955, top]]), fur = between([[1.69, 0.105], [1.75, 0.131], [1.87, 0.144], [1.99, 0.131], [2.06, 0.078]]);
  switch (u.hat) {
    case 'shako': return [
      turned([[0.104, 1.7], [0.108, 1.74], [top - 0.012, 1.9], [top, 1.955], [top - 0.012, 1.97], [0.001, 1.965]], 0x1c1b1d, { steps: 16 }),
      visor(), hoop([0, 1.725, 0], 0.108, 0.01, BRASS), ...hatPlate(EMBLEM[nation], SHIELD, 1.792, 0.043, roundFront(shako)),
      ...cords(shako, 1.92, 1.858),
      ...(nation !== 'britain' ? [ball([0, 1.99, 0.1], [0.035, 0.035, 0.035], u.plume, 7), upright([0, 2, 0.1], 0.21, 0.034, u.plume)]
        : [limb([[0.105, 1.9, 0.04], [0.112, 2.0, 0.04]], [0.024, 0.03], u.plume === 0xf3efe4 ? 0xc42a2c : u.plume, { rings: 4 }), limb([[0.112, 2.0, 0.04], [0.112, 2.13, 0.035]], [0.032, 0.012], u.plume, { rings: 4 })]),
    ];
    case 'covered': return [ // a shako in its oilskin cover, with a pompon
      turned([[0.106, 1.7], [0.112, 1.74], [top - 0.01, 1.88], [top, 1.93], [top - 0.02, 1.955], [0.001, 1.96]], 0x3a372f, { steps: 14 }),
      visor(), ball([0, 1.975, 0.095], [0.032, 0.032, 0.032], u.plume, 7),
      // The chin strap runs from a button on each side of the hat, down in front of the ears and across the chin.
      limb([[-0.108, 1.728, 0.03], [-0.1, 1.706, 0.031], ...[-1.24, -1.12, -0.85, -0.5, -0.22, 0, 0.22, 0.5, 0.85, 1.12, 1.24].map((turn) => onCheek(features, turn, 1.553 + 0.132 * (Math.abs(turn) / 1.24) ** 2, 0.003)), [0.1, 1.706, 0.031], [0.108, 1.728, 0.03]], Array(15).fill(0.0046), DARK, { sides: 6, rings: 30 }),
      ...[-1, 1].map((side) => ball([side * 0.111, 1.73, 0.03], [0.007, 0.0105, 0.0105], BRASS, 6)),
    ];
    case 'bearskin': return [
      turned([[0.105, 1.69], [0.13, 1.75], [0.142, 1.87], [0.128, 1.99], [0.075, 2.06], [0.001, 2.075]], FUR, { steps: 16, depth: 1.05 }),
      ...hatPlate(EMBLEM[nation], SHIELD, 1.803, 0.056, roundFront(fur, 1.05)),
      ...cords(fur, 1.97, 1.885, 1.05),
      upright([0.135, 1.9, 0], 0.26, 0.032, u.plume),
    ];
    case 'dragoon': return [shell(BRASS), visor(BRASS), crest(0x15120f, 1),
      limb([[0, 1.86, -0.14], [0, 1.68, -0.21], [0, 1.44, -0.19]], [0.04, 0.045, 0.012], 0x15120f, { rings: 8 })];
    case 'tarleton': return [shell(0x1d1c1f), visor(), crest(0x2a211b, 1.25), hoop([0, 1.76, 0], 0.116, 0.014, u.trim, [0, 0, 0], [1, 1.4, 1.1]),
      limb([[0.1, 1.78, 0.02], [0.13, 1.95, 0.0], [0.12, 2.06, -0.02]], [0.018, 0.028, 0.01], u.plume, { rings: 6 })];
    case 'czapka': return [ // the lancer's square-topped cap, softened at the corners
      turned([[0.106, 1.7], [0.108, 1.79], [0.085, 1.85]], 0x1c1b1d, { steps: 8 }), visor(), hoop([0, 1.8, 0], 0.104, 0.011, BRASS),
      paintSquare(u.sidearm ? u.coat : u.front === 0xefe9da ? GRENADE_RED : u.front), ...hatPlate(EMBLEM[nation], SUNBURST, 1.78, 0.038, roundFront(between([[1.7, 0.107], [1.79, 0.11], [1.85, 0.1]]))),
      upright([-0.09, 1.99, 0.07], 0.24, 0.034, u.plume),
    ];
    case 'colpack': return [ // a fur busby with a scarlet bag and a tall plume
      turned([[0.108, 1.69], [0.13, 1.74], [0.14, 1.87], [0.136, 1.93], [0.11, 1.955], [0.001, 1.96]], 0x2e1d12, { steps: 14 }),
      limb([[0, 1.95, 0], [-0.13, 1.96, -0.02], [-0.17, 1.8, -0.03], [-0.165, 1.7, -0.03]], [0.07, 0.055, 0.035, 0.008], GRENADE_RED, { rings: 9, flatten: 0.6 }),
      ball([-0.165, 1.68, -0.03], [0.02, 0.028, 0.02], BRASS, 6), upright([0.05, 1.92, 0.1], 0.36, 0.036, 0xc42a2c), ball([0.05, 1.95, 0.1], [0.042, 0.03, 0.04], BRASS, 6),
    ];
    case 'guardHelmet': return [ // polished steel with a brass comb and a flowing red-and-black crest
      shell(STEEL), visor(BRASS), hoop([0, 1.725, 0], 0.118, 0.012, BRASS, [0, 0, 0], [1, 1.5, 1.12]),
      limb([[0, 1.84, 0.12], [0, 1.98, 0.02], [0, 1.88, -0.13]], [0.022, 0.03, 0.02], BRASS, { rings: 8, flatten: 0.6 }),
      limb([[0, 1.93, 0.13], [0, 2.05, 0.03], [0, 1.99, -0.12], [0, 1.7, -0.23], [0, 1.44, -0.24]], [0.035, 0.055, 0.055, 0.045, 0.01], 0x9c1f28, { rings: 14, flatten: 0.75 }),
      upright([0.13, 1.78, 0], 0.32, 0.034, 0xf3efe4), ...hatPlate(EMBLEM[nation], SHIELD, 1.782, 0.034, roundFront(between([[1.68, 0.113], [1.73, 0.12], [1.81, 0.111], [1.87, 0.075]]), 1.12)),
    ];
    case 'mitre': { // a tall brass front with the eagle stamped straight into it, on a red cloth cap
      // The band goes round whatever sticks out furthest: the cap at the back, the stiff front ahead.
      const band = Array.from({ length: 33 }, (_, i): V3 => {
        const a = (i / 32) * Math.PI * 2 + Math.PI, x = Math.sin(a), z = Math.cos(a), wide = 0.106, deep = 0.034, ahead = 0.087;
        const A = (x / wide) ** 2 + (z / deep) ** 2, B = (-2 * z * ahead) / deep ** 2, C = (ahead / deep) ** 2 - 1, inside = B * B - 4 * A * C;
        const r = Math.max(0.11, inside > 0 ? (-B + Math.sqrt(inside)) / (2 * A) : 0) + 0.006;
        return [x * r, 1.714, z * r];
      });
      const brass = limb([[0, 1.71, 0.085], [0, 1.8, 0.094], [0, 1.95, 0.066], [0, 2.09, 0.026], [0, 2.13, 0.012]], [0.1, 0.112, 0.088, 0.036, 0.008], BRASS, { sides: 16, rings: 14, flatten: 0.3, flatStart: true });
      const ray = new THREE.Raycaster(), surface = new THREE.Mesh(brass);
      const front = (x: number, y: number) => { ray.set(vec([x, y, 1]), vec([0, 0, -1])); return ray.intersectObject(surface)[0]?.point.z ?? 0; };
      return [
        turned([[0.106, 1.69], [0.112, 1.75], [0.09, 1.9], [0.045, 2.03], [0.001, 2.07]], u.plume, { steps: 14 }),
        brass, ...(isDetailed() ? [relief(TWO_HEADED_EAGLE, SHIELD, 1.868, 0.068, front, true)] : []),
        limb(band, Array(33).fill(0.0135), u.trim, { sides: 8, rings: 44 }), ball([0, 2.14, 0.01], [0.026, 0.026, 0.026], 0xf3efe4, 6),
      ];
    }
    case 'bicorne': {
      const lace = (z: number) => limb([[-0.3, 1.745, z], [-0.15, 1.89, z * 1.2], [0, 1.955, z * 1.3], [0.15, 1.89, z * 1.2], [0.3, 1.745, z]], [0.008, 0.013, 0.013, 0.013, 0.008], BRASS, { sides: 5, rings: 14 });
      const across = [
        ball([0, 1.745, 0], [0.118, 0.08, 0.122], 0x17161a, 10),
        limb([[-0.3, 1.735, 0], [-0.15, 1.8, 0], [0, 1.83, 0], [0.15, 1.8, 0], [0.3, 1.735, 0]], [0.03, 0.085, 0.112, 0.085, 0.03], 0x17161a, { sides: 12, rings: 14, flatten: 0.72 }),
        lace(0.05), lace(-0.05),
        ball([0.03, 1.85, 0.09], [0.03, 0.03, 0.012], { france: GRENADE_RED, britain: 0x111114, prussia: 0x111114, russia: 0xe07a2a, austria: 0xe0b040 }[nation], 7), ball([0.03, 1.85, 0.097], [0.016, 0.016, 0.01], 0xf3efe4, 6),
        // White ostrich feathers along the top.
        limb([[-0.24, 1.81, 0], [-0.1, 1.91, 0], [0.1, 1.91, 0], [0.24, 1.81, 0]], [0.02, 0.036, 0.036, 0.02], u.plume, { rings: 10 }),
      ];
      return nation === 'france' ? across : across.map((g) => g.rotateY(Math.PI / 2)); // the British wore it fore and aft
    }
  }
}
function paintSquare(color: number) {
  return pad([0, 1.925, 0], [0.24, 0.11, 0.24], color).translate(0, -1.925, 0).rotateY(Math.PI / 4).translate(0, 1.925, 0);
}

/** A solid shape along z. Each station is [z, half its width, bottom, top]; `round` runs from 1 for an oval cross-section toward 0 for a box. */
function loft(stations: [number, number, number, number][], color: number, round: number, sides = 14): THREE.BufferGeometry {
  sides = fewer(sides, 6);
  const positions: number[] = [], index: number[] = [], soften = (v: number) => Math.sign(v) * Math.abs(v) ** round;
  for (const [z, wide, bottom, top] of stations) for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    positions.push(soften(Math.cos(a)) * wide, (top + bottom) / 2 + (soften(Math.sin(a)) * (top - bottom)) / 2, z);
  }
  const last = stations.length - 1, caps = positions.length / 3;
  for (const [z, , bottom, top] of [stations[0], stations[last]]) positions.push(0, (top + bottom) / 2, z);
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    for (let r = 0; r < last; r++) { const a = r * sides + i, b = r * sides + next; index.push(a, b, a + sides, b, b + sides, a + sides); }
    index.push(caps, next, i, caps + 1, last * sides + i, last * sides + next);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return paint(g, color);
}
/** A leather shoe with a stitched toe, a sole and a stacked heel. Left and right were made alike then. */
function shoe([x, y, z]: V3): THREE.BufferGeometry[] {
  const leather = 0x33261e, sole = 0x6b4a2e;
  return [
    loft([[-0.072, 0.02, 0.014, 0.075], [-0.062, 0.034, 0.012, 0.1], [-0.03, 0.04, 0.012, 0.115], [0.02, 0.041, 0.01, 0.106], [0.06, 0.043, 0.008, 0.08], [0.1, 0.047, 0.006, 0.063], [0.135, 0.046, 0.006, 0.056], [0.165, 0.038, 0.006, 0.048], [0.183, 0.02, 0.008, 0.036]], leather, 0.85),
    loft([[-0.081, 0.024, 0.01, 0.024], [-0.07, 0.038, 0.01, 0.024], [-0.03, 0.043, 0.01, 0.024], [0.015, 0.04, 0.008, 0.022], [0.06, 0.047, 0.001, 0.015], [0.105, 0.053, 0, 0.014], [0.14, 0.052, 0, 0.014], [0.172, 0.043, 0.001, 0.015], [0.192, 0.022, 0.004, 0.017]], sole, 0.4),
    loft([[-0.08, 0.027, 0, 0.012], [-0.07, 0.037, 0, 0.012], [-0.022, 0.041, 0, 0.012]], 0x1a1310, 0.35),
    ...(isDetailed() ? [limb([[-0.047, 0.024, 0.088], [-0.034, 0.054, 0.1], [0, 0.0645, 0.106], [0.034, 0.054, 0.1], [0.047, 0.024, 0.088]], [0.0028, 0.0028, 0.0028], 0x14100d, { sides: 4, rings: 10 })] : []),
  ].map((g) => g.translate(x, y - 0.09, z));
}
/** Black cloth gaiters: a skirt spread over the shoe, a strap under the sole, and buttons up the outside of the leg. */
function gaiter(shin: V3[], radii: number[], [x, y, z]: V3, side: number, color: number): THREE.BufferGeometry[] {
  const [top, calf, ankle] = shin.map(vec);
  const button = (share: number): V3 => {
    const upper = top.distanceTo(calf) / (top.distanceTo(calf) + calf.distanceTo(ankle)), t = share < upper ? (share / upper) * 0.5 : 0.5 + ((share - upper) / (1 - upper)) * 0.5;
    const at = t * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(at)), radius = radii[i] + (radii[i + 1] - radii[i]) * (at - i);
    const p = t < 0.5 ? top.clone().lerp(calf, t * 2) : calf.clone().lerp(ankle, t * 2 - 1);
    return [p.x + side * (radius + 0.001), p.y, p.z];
  };
  // The skirt hugs the leg at the top, so it leans whichever way the shin does.
  const skirt = turned([[0.066, 0.05], [0.061, 0.075], [0.052, 0.105], [0.044, 0.14], [0.036, 0.185]], color, { sides: 14, steps: 9 });
  const shinLine = calf.clone().sub(ankle), lean = (v: number) => THREE.MathUtils.clamp(v / Math.max(0.05, shinLine.y), -0.8, 0.8), at = skirt.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const h = at.getY(i), low = Math.max(0, (0.185 - h) / 0.135), up = Math.max(0, h - 0.09);
    at.setXYZ(i, at.getX(i) + lean(shinLine.x) * up, h, at.getZ(i) * (1 + 0.32 * low) + 0.014 * low + lean(shinLine.z) * up);
  }
  skirt.computeVertexNormals();
  return [
    skirt.translate(x, y - 0.09, z),
    ...(isDetailed() ? [
      limb([[-0.05, 0.075, 0.006], [-0.047, 0.012, 0.006], [0, 0.004, 0.006], [0.047, 0.012, 0.006], [0.05, 0.075, 0.006]], [0.006, 0.006, 0.006], 0x14100d, { sides: 5, rings: 12 }).translate(x, y - 0.09, z),
      ...Array.from({ length: 9 }, (_, i) => ball(button(0.08 + i * 0.1), [0.005, 0.0075, 0.0075], BRASS, 5)),
    ] : []),
  ];
}

const FEET: PerPose<{ left: V3; right: V3 }> = (() => {
  const stand = { left: [0.095, 0.09, 0.02] as V3, right: [-0.095, 0.09, 0] as V3 };
  const braced = { left: [0.11, 0.09, 0.2] as V3, right: [-0.12, 0.09, -0.18] as V3 };
  return {
    march: stand, ready: stand, aim: braced, reload: stand,
    strike: { left: [0.1, 0.09, 0.36], right: [-0.13, 0.1, -0.3] },
    strideLeft: { left: [0.09, 0.11, 0.36], right: [-0.09, 0.2, -0.34] },
    strideRight: { left: [0.09, 0.2, -0.34], right: [-0.09, 0.11, 0.36] },
    charge: stand, kick: braced, cheer: stand,
    kneel: { left: [0.11, 0.09, 0.3], right: [-0.1, 0.12, -0.4] }, kneelAim: { left: [0.11, 0.09, 0.3], right: [-0.1, 0.12, -0.4] },
    sprawled: { left: [0.24, 0.12, 0.02], right: [-0.12, 0.24, 0.2] },
    crumpled: { left: [0.11, 0.5, 0.36], right: [-0.1, 0.4, 0.26] },
    spread: { left: [0.36, 0.15, 0], right: [-0.33, 0.15, 0.06] },
    twisted: { left: [-0.1, 0.17, 0.28], right: [-0.2, 0.2, -0.2] },
  };
})();

/** The crew's work with the gun, in the poses they borrow from the musket drill. */
const CREW_FEET: Partial<Record<FigurePose, { left: V3; right: V3 }>> = {
  ready: { left: [0.1, 0.09, 0.22], right: [-0.1, 0.12, -0.36] }, aim: { left: [0.14, 0.09, 0.14], right: [-0.14, 0.1, -0.18] },
  charge: { left: [0.13, 0.09, 0.03], right: [-0.13, 0.09, -0.02] }, kneel: { left: [0.1, 0.09, 0.03], right: [-0.1, 0.09, -0.03] }, kneelAim: { left: [0.12, 0.09, 0.14], right: [-0.12, 0.09, -0.12] },
  bite: { left: [0.1, 0.09, 0.08], right: [-0.1, 0.09, -0.06] }, kick: { left: [0.15, 0.09, 0.12], right: [-0.15, 0.09, -0.12] },
};

const SHIN = [0.0715, 0.07, 0.058, 0.043, 0.038];
function legs(u: Outfit, feet: { left: V3; right: V3 }, drop = 0): THREE.BufferGeometry[] {
  return ([[1, feet.left], [-1, feet.right]] as const).flatMap(([side, ankle]) => {
    const hip: V3 = [side * 0.085, 0.9 - drop, 0];
    // Legs are nearly straight when he stands, with only as much length to spare as a long stride needs.
    const half = THREE.MathUtils.clamp(vec(hip).distanceTo(vec(ankle)) / 2 + 0.001, 0.407, 0.42), knee = bend(hip, ankle, half, half, [0, 0, 1]);
    const calf = vec(knee).lerp(vec(ankle), 0.35).toArray() as V3, shin = [vec(knee).lerp(vec(ankle), 0.1).toArray() as V3, calf, ankle];
    return [
      limb([hip, vec(hip).lerp(vec(knee), 0.5).toArray() as V3, knee, calf], [0.092, 0.089, 0.075, 0.06, 0.044], u.legs, { sides: 12, rings: 13 }),
      limb(shin, SHIN, u.boots, { sides: 12, rings: 12, flatStart: true }),
      ...gaiter(shin, SHIN, ankle, side, u.boots), ...shoe(ankle),
    ];
  });
}

// --- Horses

export const SADDLE = 0.75; // how much higher a rider sits than a man stands
function riderLegs(u: Outfit, pose: FigurePose): THREE.BufferGeometry[] {
  return [1, -1].flatMap((s) => {
    let joints: V3[] = [[s * 0.09, 0.9, -0.05], [s * 0.27, 0.88, 0.12], [s * 0.36, 0.7, 0.24], [s * 0.38, 0.5, 0.17], [s * 0.38, 0.3, 0.1]];
    if (isDead(pose)) { // out of the saddle, legs as limp as anyone's
      const hip: V3 = [s * 0.085, 0.9, 0], ankle = FEET[pose]![s > 0 ? 'left' : 'right'];
      const knee = bend(hip, ankle, 0.42, 0.42, [0, 0, 1]);
      const halfway = (a: V3, b: V3) => vec(a).lerp(vec(b), 0.5).toArray() as V3;
      joints = [hip, halfway(hip, knee), knee, halfway(knee, ankle), ankle];
    }
    const [hip, thigh, knee, calf, ankle] = joints;
    return [
      limb([hip, thigh, knee], [0.098, 0.096, 0.083, 0.066], u.legs, { sides: 11, rings: 11 }),
      limb([knee, calf, ankle], [0.078, 0.068, 0.068, 0.056, 0.044], u.boots, { sides: 11, rings: 10 }),
      ...shoe(ankle),
    ];
  });
}

/** A man as himself, on foot although he is a rider, carrying the flag in his own uniform, or serving a cannon in it. */
export type Part = 'himself' | 'dismounted' | 'bearer' | 'crewman';
/** A mounted man is sculpted without his horse, so that he can fall off it. */
export function sculptFigure(nation: Nation, kind: FigureKind, look = 0, part: Part = 'himself'): THREE.BufferGeometry {
  const steps = sculptInSteps(nation, kind, look, part);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}
/** The same, one pose at a time, so that it can be spread over many frames. */
export function* sculptInSteps(nation: Nation, kind: FigureKind, look: number, part: Part): Generator<void, THREE.BufferGeometry> {
  const u = outfitFor(nation, kind, look);
  const flag = part === 'bearer' || kind === 'infantryFlag' || kind === 'cavalryFlag', dismounted = part === 'dismounted';
  const serves = part === 'crewman' || kind === 'crew', pack = (kind === 'infantry' || kind === 'sapper') && !serves; // his pack would be in the way of the rammer
  const holds: PerPose<Hold> = kind === 'drummer' ? DRUMSTICKS : kind === 'hornist' ? COILED_HORN : isMusician(kind) ? HORN : flag ? POLE : kind === 'lancers' ? LANCE : isRider(kind) ? SABER : serves ? RAMMER : kind === 'rifleman' ? RIFLE : kind === 'sapper' ? TOOL : MUSKET;
  // Each kind of soldier starts at a different face, so that the same one seldom wears the same hair twice.
  const features = PEOPLE[(Object.keys(LOOKS).indexOf(kind) + look) % PEOPLE.length];
  const calm = trunk(u, nation, pack, false, features), galloping = u.cape ? trunk(u, nation, pack, true, features) : calm;
  const poses: THREE.BufferGeometry[] = [];
  for (const pose of FIGURE_POSES) {
    let hold = holds[pose] ?? holds.reload;
    if (dismounted && !isDead(pose)) hold = { ...hold, left: [0.255, 0.83, 0.06] }; // no reins to hold
    if (isMusician(kind) && kind !== 'drummer' && !isDead(pose)) { // bring the mouthpiece to this man's own lips
      const lips = onFace(features, 0, MOUTH[1], 0.017), closer = lips[2] - MOUTH[2], moved = (hand: number | V3): number | V3 => (typeof hand === 'number' || hand[1] < 1 ? hand : [hand[0], hand[1], hand[2] + closer]);
      hold = { ...hold, butt: lips, left: moved(hold.left), right: moved(hold.right) };
    }
    const tool = isMusician(kind) ? instrument(kind, hold, nation) : flag ? flagPole(hold, nation) : kind === 'lancers' ? lance(hold) : isRider(kind) ? saber(hold) : serves ? rammer(hold) : kind === 'sapper' ? sapperTool(hold, look) : musket(hold);
    if (hold.slung) for (const g of tool) leanBody(g, hold.lean ?? 0);
    // A man without a pose of his own stands as he does to reload.
    const feet = flag && !isDead(pose) && !pose.startsWith('stride') ? FEET.march : (serves && CREW_FEET[pose]) || (holds[pose] && FEET[pose]) || FEET.reload;
    // Only a charge makes the cape stream: strides are added on top of other poses, so they must not move it.
    const man = [...upperBody(u, hold, pose === 'charge' ? galloping : calm), ...tool];
    if (hold.drop) for (const part of man) part.translate(0, -hold.drop, 0);
    poses.push(merge([...man, ...(isRider(kind) && !dismounted ? riderLegs(u, pose) : [...legs(u, feet, hold.drop), ...(u.apron ? [pad([0, 0.72, 0.135], [0.33, 0.4, 0.02], u.apron, -0.05)] : [])])]));
    yield;
  }
  return posable(poses);
}

/** The horse for a mounted man. */
export function sculptHorse(nation: Nation, kind: FigureKind, look = 0): THREE.BufferGeometry {
  const u = outfitFor(nation, kind, look);
  // Which legs have white socks (one bit each) and whether he has a blaze (16).
  const markings = kind === 'guard' ? 0 : [0, 16 + 3, 16 + 4][look];
  return paintHorse(isDetailed() ? 1 : 0.42, { coat: u.horse, cloth: u.cloth, trim: u.fringed ? 0xc99a35 : u.trim, markings });
}

/** An open wooden chest with rope handles and iron corners, for cannonballs. */
export function ammunitionChest(high: number): THREE.BufferGeometry {
  const w = 0.29, d = 0.19, thick = 0.03, plank = (at: V3, size: V3, color = 0x6d5236) => paint(new THREE.BoxGeometry(...size).translate(...at), color);
  return merge([
    ...[-1, 1].flatMap((s) => [plank([0, high / 2, s * d], [w * 2 + thick, high, thick]), plank([s * w, high / 2, 0], [thick, high, d * 2]), hoop([s * (w + 0.03), high * 0.62, 0], 0.06, 0.012, 0xb59a6a, [0, 0, Math.PI / 2])]),
    plank([0, high - 0.13, 0], [w * 2, 0.03, d * 2], 0x3d2e20), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => plank([a * w, high / 2, b * d], [0.05, high + 0.01, 0.05], IRON))),
  ]);
}

const PAINTWORK: Record<Nation, number> = { france: 0x5d6b46, britain: 0x6c7682, prussia: 0x6f8ea3, russia: 0x3d5e3c, austria: 0xb8923e };
const IRON = 0x2c2c30;
/** Where a gun's wheels sit on it, and how big they are. */
export const WHEELS: V3[] = [[-0.62, 0.7, 0], [0.62, 0.7, 0]];
export const WHEEL_RADIUS = 0.7;
/** One wheel, turning about the x axis. */
export function sculptWheel(nation: Nation): THREE.BufferGeometry {
  const color = PAINTWORK[nation];
  const spokes = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return limb([[0, Math.cos(a) * 0.08, Math.sin(a) * 0.08], [0, Math.cos(a) * 0.62, Math.sin(a) * 0.62]], [0.034, 0.024], color, { sides: 6, rings: 2 });
  });
  return merge([
    hoop([0, 0, 0], 0.63, 0.046, color, [0, 0, Math.PI / 2]), hoop([0, 0, 0], 0.675, 0.022, IRON, [0, 0, Math.PI / 2], [1, 2.2, 1]),
    limb([[-0.12, 0, 0], [0, 0, 0], [0.12, 0, 0]], [0.07, 0.105, 0.07], color, { rings: 6 }), ...spokes,
  ]);
}

/** A bronze field gun on its carriage, without its wheels. The muzzle points along +z. */
export function sculptGun(nation: Nation, mortar = false): THREE.BufferGeometry {
  const paintwork = PAINTWORK[nation];
  // A mortar is short, wide and points at the sky.
  const barrel = mortar ? [
    turned([[0.001, -0.5], [0.07, -0.48], [0.075, -0.43], [0.15, -0.4], [0.185, -0.3], [0.19, -0.02], [0.225, 0], [0.225, 0.06], [0.2, 0.09], [0.2, 0.4], [0.23, 0.44], [0.23, 0.52], [0.15, 0.52], [0.145, 0.1], [0.001, 0.08]], BRONZE, { sides: 18 }),
    limb([[-0.27, 0, 0], [0.27, 0, 0]], [0.05, 0.05], BRONZE, { rings: 3 }),
  ].map((g) => g.rotateX(Math.PI / 2 - 0.85).translate(0, 1.0, 0.08)) : [
    turned([[0.001, -0.98], [0.055, -0.96], [0.06, -0.9], [0.045, -0.87], [0.16, -0.82], [0.172, -0.78], [0.16, -0.74], [0.15, -0.2], [0.162, -0.16], [0.15, -0.12], [0.125, 0.75], [0.14, 0.8], [0.155, 0.9], [0.13, 0.95], [0.075, 0.95], [0.07, 0.7]], BRONZE, { sides: 22 }),
    limb([[-0.27, -0.1, 0], [0.27, -0.1, 0]], [0.045, 0.045], BRONZE, { rings: 3 }),
  ].map((g) => g.rotateX(Math.PI / 2 - 0.05).translate(0, 1.0, 0.25));
  // Its only other pose is right after a shot: the barrel has slid back along its own line, while the carriage stays where it is.
  const [up, forward, slides] = mortar ? [Math.cos(Math.PI / 2 - 0.85), Math.sin(Math.PI / 2 - 0.85), 0.16] : [Math.cos(Math.PI / 2 - 0.05), Math.sin(Math.PI / 2 - 0.05), 0.42];
  const carriage = [
    limb([[-0.6, 0.7, 0], [0.6, 0.7, 0]], [0.055, 0.055], IRON, { rings: 3 }),
    ...[-1, 1].map((s) => limb([[s * 0.21, 0.9, 0.35], [s * 0.2, 0.84, -0.2], [s * 0.14, 0.5, -1.0], [s * 0.09, 0.14, -1.85]], [0.07, 0.1, 0.085, 0.07], paintwork, { rings: 12, flatten: 0.6 })),
    limb([[-0.13, 0.42, -1.2], [0.13, 0.42, -1.2]], [0.04, 0.04], IRON, { rings: 2 }),
    hoop([0, 0.16, -1.95], 0.08, 0.02, IRON),
    limb([[-0.54, 0.27, -1.72], [0.54, 0.27, -1.72]], [0.024, 0.024], WOOD, { sides: 8, rings: 3 }), // the bar that lifts the trail
  ];
  return posable([0, slides].map((back) => merge([...barrel.map((g) => g.clone().translate(0, -up * back, -forward * back)), ...carriage.map((g) => g.clone())])));
}
