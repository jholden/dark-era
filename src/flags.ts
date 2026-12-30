// Flags that armies carried between 1794 and 1815, painted on canvas, and the cloth that waves them.
// Sources: Wikipedia on Austrian army flags and on historical colours, Flags of the World, the National Army Museum,
// crwflags.com on Prussian infantry and cavalry, britishempire.co.uk, the 62nd Regiment's page on the warrant of 1768, and Warlord Games' guide to the Russian army.
import * as THREE from 'three';
import type { Nation } from './protocol';
import { bannerKind, type BannerKind, type UnitType } from './sim';

type Pen = CanvasRenderingContext2D;
/** `tail` cuts a swallow tail into the free edge. */
interface Design { width: number; height: number; tail?: boolean; draw: (pen: Pen, w: number, h: number) => void }

const GOLD = '#d9ab3a', FRENCH_BLUE = '#1f3a82', FRENCH_RED = '#c1272d', WHITE = '#f4f0e4', SILVER = '#cfd3d6', UNION_BLUE = '#1b2a63', UNION_RED = '#b8202e';

const rect = (pen: Pen, color: string, x: number, y: number, w: number, h: number) => { pen.fillStyle = color; pen.fillRect(x, y, w, h); };
function shape(pen: Pen, color: string, points: [number, number][]) {
  pen.fillStyle = color;
  pen.beginPath();
  points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
  pen.fill();
}
function wreath(pen: Pen, x: number, y: number, radius: number, color = GOLD) {
  pen.fillStyle = color;
  for (const side of [-1, 1]) for (let i = 0; i < 11; i++) {
    const a = Math.PI / 2 + side * (0.2 + (i / 11) * 2.5);
    for (const out of [-1, 1]) {
      pen.save();
      pen.translate(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
      pen.rotate(a + side * (Math.PI / 2 + out * 0.55));
      pen.beginPath();
      pen.ellipse(radius * 0.13, 0, radius * 0.17, radius * 0.065, 0, 0, 7);
      pen.fill();
      pen.restore();
    }
  }
}
function letters(pen: Pen, lines: string[], x: number, y: number, size: number, color = GOLD) {
  pen.fillStyle = color;
  pen.font = `bold ${size}px Georgia, serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  lines.forEach((line, i) => pen.fillText(line, x, y + (i - (lines.length - 1) / 2) * size * 1.25));
}
function crown(pen: Pen, x: number, y: number, s: number) {
  pen.fillStyle = GOLD;
  pen.fillRect(x - s * 0.5, y, s, s * 0.18);
  for (const [dx, r] of [[-0.36, 0.17], [0, 0.22], [0.36, 0.17]]) { pen.beginPath(); pen.arc(x + dx * s, y - s * 0.08, r * s, Math.PI, 0); pen.fill(); }
  pen.fillRect(x - s * 0.04, y - s * 0.46, s * 0.08, s * 0.2);
  pen.fillRect(x - s * 0.1, y - s * 0.4, s * 0.2, s * 0.07);
}

/** The Union Flag of 1801, with St Patrick's saltire counterchanged. */
function union(pen: Pen, x: number, y: number, w: number, h: number) {
  pen.save();
  pen.beginPath(); pen.rect(x, y, w, h); pen.clip();
  rect(pen, UNION_BLUE, x, y, w, h);
  const cx = x + w / 2, cy = y + h / 2;
  const diagonal = (color: string, thickness: number) => {
    pen.strokeStyle = color; pen.lineWidth = thickness;
    pen.beginPath(); pen.moveTo(x, y); pen.lineTo(x + w, y + h); pen.moveTo(x + w, y); pen.lineTo(x, y + h); pen.stroke();
  };
  diagonal(WHITE, h * 0.2);
  // The red shows only on one side of each arm, which gives the pinwheel look.
  pen.save();
  pen.beginPath();
  for (const [a, b] of [[[x, y], [x, cy]], [[cx, y], [x + w, y]], [[x + w, y + h], [x + w, cy]], [[cx, y + h], [x, y + h]]]) {
    pen.moveTo(cx, cy); pen.lineTo(a[0], a[1]); pen.lineTo(b[0], b[1]); pen.closePath();
  }
  pen.clip();
  diagonal(UNION_RED, h * 0.135);
  pen.restore();
  rect(pen, WHITE, cx - h / 6, y, h / 3, h); rect(pen, WHITE, x, cy - h / 6, w, h / 3);
  rect(pen, UNION_RED, cx - h / 10, y, h / 5, h); rect(pen, UNION_RED, x, cy - h / 10, w, h / 5);
  pen.restore();
}
function tricolour(pen: Pen, w: number, h: number) {
  rect(pen, FRENCH_BLUE, 0, 0, w / 3, h); rect(pen, WHITE, w / 3, 0, w / 3, h); rect(pen, FRENCH_RED, (2 * w) / 3, 0, w / 3, h);
}
const FRENCH_CORNERS: [number, number][] = [[0.14, 0.14], [0.86, 0.14], [0.14, 0.86], [0.86, 0.86]];
/** The French pattern of 1804: a white diamond on blue and red corners. */
const diamond = (lines: string[], number: string, size = 1.6, tail = false): Design => ({
  width: size * (tail ? 1.15 : 1), height: size, tail,
  draw(pen, w, h) {
    rect(pen, FRENCH_BLUE, 0, 0, w / 2, h / 2); rect(pen, FRENCH_RED, w / 2, 0, w / 2, h / 2);
    rect(pen, FRENCH_RED, 0, h / 2, w / 2, h / 2); rect(pen, FRENCH_BLUE, w / 2, h / 2, w / 2, h / 2);
    shape(pen, WHITE, [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
    letters(pen, lines, w / 2, h / 2, h * 0.062);
    for (const [x, y] of FRENCH_CORNERS) { wreath(pen, w * x, h * y, h * 0.085); letters(pen, [number], w * x, h * y, h * 0.075); }
  },
});
/** The French pattern of 1812: a fringed tricolour framed with imperial emblems. */
const framed = (lines: string[], size = 1.6): Design => ({
  width: size, height: size,
  draw(pen, w, h) {
    rect(pen, GOLD, 0, 0, w, h);
    pen.save(); pen.translate(w * 0.03, h * 0.03); tricolour(pen, w * 0.94, h * 0.94); pen.restore();
    pen.strokeStyle = GOLD; pen.lineWidth = h * 0.012;
    pen.strokeRect(w * 0.06, h * 0.06, w * 0.88, h * 0.88); pen.strokeRect(w * 0.21, h * 0.2, w * 0.58, h * 0.6);
    for (const x of [0.135, 0.865]) {
      crown(pen, w * x, h * 0.13, h * 0.09);
      for (const y of [0.32, 0.68]) { wreath(pen, w * x, h * y, h * 0.055); letters(pen, ['N'], w * x, h * y, h * 0.065); }
      wreath(pen, w * x, h * 0.5, h * 0.04); wreath(pen, w * x, h * 0.87, h * 0.045);
    }
    for (const y of [0.13, 0.87]) wreath(pen, w * 0.5, h * y, h * 0.045);
    letters(pen, lines, w / 2, h / 2, h * 0.062, '#a87812');
  },
});
/** The French pattern of 1815, for the Hundred Days: the tricolour again, with little gold. */
const hundredDays = (lines: string[], size = 1.6): Design => ({
  width: size, height: size,
  draw(pen, w, h) {
    rect(pen, GOLD, 0, 0, w, h);
    pen.save(); pen.translate(w * 0.02, h * 0.02); tricolour(pen, w * 0.96, h * 0.96); pen.restore();
    letters(pen, lines, w / 2, h / 2, h * 0.055, '#a87812');
  },
});
const emperorTo = (...unit: string[]) => ["L'EMPEREUR", 'NAPOLÉON', ...unit], frenchTo = (...unit: string[]) => ["L'EMPEREUR", 'DES FRANÇAIS', ...unit];
/** From 1809 only the first battalion had an eagle. The others followed a plain flag in a color of their own. */
const fanion = (color: string, battalion: string): Design => ({ width: 1.3, height: 1.1, draw(pen, w, h) { rect(pen, color, 0, 0, w, h); letters(pen, [battalion], w / 2, h / 2, h * 0.2, color === WHITE || color === '#d9b13c' ? '#2a2a2e' : GOLD); } });
/** Napoleon's Irish Legion, raised in 1803: a gold harp on green. */
const IRISH: Design = {
  width: 1.6, height: 1.6,
  draw(pen, w, h) {
    rect(pen, '#1f7a45', 0, 0, w, h);
    pen.strokeStyle = GOLD; pen.lineCap = 'round'; pen.lineWidth = h * 0.035;
    pen.beginPath(); pen.moveTo(w * 0.4, h * 0.3); pen.lineTo(w * 0.44, h * 0.68); pen.lineTo(w * 0.64, h * 0.36); pen.stroke();
    pen.beginPath(); pen.moveTo(w * 0.4, h * 0.3); pen.bezierCurveTo(w * 0.47, h * 0.2, w * 0.56, h * 0.4, w * 0.65, h * 0.33); pen.stroke();
    pen.lineWidth = h * 0.007;
    for (let i = 1; i < 9; i++) { const t = i / 9; pen.beginPath(); pen.moveTo(w * (0.4 + 0.25 * t), h * (0.3 + 0.035 * Math.sin(t * 6))); pen.lineTo(w * (0.44 + 0.2 * t), h * (0.68 - 0.32 * t)); pen.stroke(); }
    letters(pen, ["L'INDÉPENDANCE", "D'IRLANDE"], w / 2, h * 0.82, h * 0.075);
  },
};

const kingsColour = (numeral: string): Design => ({
  width: 1.75, height: 1.6,
  draw(pen, w, h) {
    union(pen, 0, 0, w, h);
    disc(pen, UNION_RED, w / 2, h / 2, h * 0.17);
    wreath(pen, w / 2, h / 2, h * 0.19);
    letters(pen, [numeral, 'REGT'], w / 2, h * 0.505, h * 0.075);
    crown(pen, w / 2, h * 0.31, h * 0.12);
  },
});
/** Regiments faced with white, red or black carried St George's cross instead of a plain field. */
const crossColour = (field: string, numeral: string): Design => ({
  width: 1.75, height: 1.6,
  draw(pen, w, h) {
    rect(pen, field, 0, 0, w, h);
    rect(pen, UNION_RED, w * 0.43, 0, w * 0.14, h); rect(pen, UNION_RED, 0, h * 0.42, w, h * 0.16);
    union(pen, 0, 0, w * 0.4, h * 0.36);
    disc(pen, UNION_RED, w / 2, h / 2, h * 0.15);
    wreath(pen, w / 2, h / 2, h * 0.17);
    letters(pen, [numeral, 'REGT'], w / 2, h * 0.505, h * 0.07);
  },
});
/** A cavalry guidon: the regiment's name on crimson inside a Union wreath of roses, thistles and shamrocks, with a swallow tail. */
const guidon = (field: string, title: string[]): Design => ({
  width: 1.35, height: 1.05, tail: true,
  draw(pen, w, h) {
    rect(pen, GOLD, 0, 0, w, h);
    rect(pen, field, w * 0.03, h * 0.04, w * 0.94, h * 0.92);
    disc(pen, '#8f1527', w * 0.42, h * 0.52, h * 0.2);
    wreath(pen, w * 0.42, h * 0.52, h * 0.23);
    letters(pen, title, w * 0.42, h * 0.53, h * 0.085);
    crown(pen, w * 0.42, h * 0.24, h * 0.13);
    for (const [x, y] of [[0.13, 0.17], [0.72, 0.17], [0.13, 0.84], [0.72, 0.84]]) { disc(pen, x * y > 0.2 ? '#c23b52' : '#efe6d0', w * x, h * y, h * 0.045); wreath(pen, w * x, h * y, h * 0.055, '#4f7a3a'); }
  },
});
/** The King's German Legion: exiles from Hanover who fought for Britain. */
const germanLegion = (battalion: string, king = false): Design => ({
  width: 1.75, height: 1.6,
  draw(pen, w, h) {
    rect(pen, '#24356f', 0, 0, w, h);
    if (king) union(pen, 0, 0, w, h); else union(pen, 0, 0, w * 0.4, h * 0.36);
    pen.fillStyle = GOLD; pen.beginPath(); pen.ellipse(w * 0.57, h * 0.58, h * 0.25, h * 0.19, 0, 0, 7); pen.fill();
    pen.fillStyle = '#17161a'; pen.beginPath(); pen.ellipse(w * 0.57, h * 0.58, h * 0.235, h * 0.175, 0, 0, 7); pen.fill();
    letters(pen, ["KING'S", 'GERMAN LEGION', battalion], w * 0.57, h * 0.58, h * 0.045);
    wreath(pen, w * 0.57, h * 0.58, h * 0.29);
    crown(pen, w * 0.57, h * 0.29, h * 0.13);
  },
});
const regimentalColour = (field: string, numeral: string): Design => ({
  width: 1.75, height: 1.6,
  draw(pen, w, h) {
    rect(pen, field, 0, 0, w, h);
    union(pen, 0, 0, w * 0.4, h * 0.36);
    shape(pen, UNION_RED, [[w * 0.45, h * 0.47], [w * 0.69, h * 0.47], [w * 0.68, h * 0.62], [w * 0.57, h * 0.72], [w * 0.46, h * 0.62]]);
    letters(pen, [numeral], w * 0.57, h * 0.565, h * 0.085);
    wreath(pen, w * 0.57, h * 0.58, h * 0.23);
    crown(pen, w * 0.57, h * 0.36, h * 0.13);
  },
});

/** An eagle with spread wings, facing two ways if it has two heads. `s` is its height. */
function eagle(pen: Pen, x: number, y: number, s: number, color: string, heads: 1 | 2, detail = GOLD) {
  pen.save();
  pen.translate(x, y);
  pen.scale(s, s);
  pen.fillStyle = color;
  const oval = (cx: number, cy: number, rx: number, ry: number, turn = 0) => { pen.beginPath(); pen.ellipse(cx, cy, rx, ry, turn, 0, 7); pen.fill(); };
  oval(0, 0.02, 0.13, 0.25);
  for (const side of [-1, 1]) {
    // Wing feathers fan out from the shoulder, longest at the top.
    for (let i = 0; i < 7; i++) {
      const a = -0.95 + i * 0.29, length = 0.5 - i * 0.03;
      oval(side * (0.1 + Math.cos(a) * length * 0.55), -0.1 + Math.sin(a) * length * 0.55, length * 0.52, 0.048, side * a);
    }
    for (let i = 0; i < 3; i++) oval(side * i * 0.055, 0.36, 0.036, 0.15, -side * i * 0.3); // tail
    pen.lineWidth = 0.035; pen.strokeStyle = detail;
    pen.beginPath(); pen.moveTo(side * 0.08, 0.2); pen.lineTo(side * 0.19, 0.33); pen.stroke(); // legs
  }
  for (const side of heads === 2 ? [-1, 1] : [-1]) {
    const lean = heads === 2 ? side * 0.11 : 0;
    oval(lean * 0.6, -0.27, 0.05, 0.12, lean * 2.4);
    oval(lean + side * 0.015, -0.38, 0.062, 0.05);
    pen.fillStyle = detail;
    pen.beginPath(); pen.moveTo(lean + side * 0.06, -0.41); pen.lineTo(lean + side * 0.15, -0.365); pen.lineTo(lean + side * 0.06, -0.35); pen.fill();
    pen.fillStyle = color;
  }
  pen.restore();
  crown(pen, x, y - s * 0.52, s * 0.2);
}
const disc = (pen: Pen, color: string, x: number, y: number, radius: number) => { pen.fillStyle = color; pen.beginPath(); pen.arc(x, y, radius, 0, 7); pen.fill(); };
/** Eight rays from the middle: the four that reach the corners take one color, the field keeps the other. */
function corners(pen: Pen, w: number, h: number, color: string, spread: number) {
  for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h]]) {
    shape(pen, color, [[w / 2, h / 2], [x === 0 ? 0 : w, y === 0 ? h * spread : h * (1 - spread)], [x, y], [x === 0 ? w * spread : w * (1 - spread), y === 0 ? 0 : h]]);
  }
}
interface Prussian { field: string; rays?: string; center: string; cross?: boolean; bird?: string; metal?: string; cipher?: string }
/** The Prussian pattern: a crowned eagle in a wreath, with the royal cipher in each corner. FR is Frederick the Great, whose flags were still in use in 1806. */
const prussianColour = ({ field, rays = field, center, cross = false, bird = '#17161a', metal = GOLD, cipher = 'FWR' }: Prussian, size = 1.6, tail = false): Design => ({
  width: size * (tail ? 1.2 : 1), height: size, tail,
  draw(pen, w, h) {
    rect(pen, field, 0, 0, w, h);
    if (cross) for (let i = 0; i < 4; i++) { pen.save(); pen.translate(w / 2, h / 2); pen.rotate((i * Math.PI) / 2); shape(pen, rays, [[0, 0], [-w * 0.2, -h * 0.5], [0, -h * 0.42], [w * 0.2, -h * 0.5]]); pen.restore(); }
    else corners(pen, w, h, rays, 0.26);
    disc(pen, center, w / 2, h / 2, h * 0.21);
    wreath(pen, w / 2, h / 2, h * 0.225, metal);
    eagle(pen, w / 2, h * 0.52, h * 0.27, bird, 1);
    letters(pen, ['PRO GLORIA ET PATRIA'], w / 2, h * 0.355, h * 0.026, bird);
    for (const x of [0.12, 0.88]) for (const y of [0.13, 0.88]) { wreath(pen, w * x, h * y, h * 0.07, metal); letters(pen, [cipher], w * x, h * y, h * 0.05, metal); crown(pen, w * x, h * (y - 0.075), h * 0.05); }
  },
});
/** The Russian pattern of 1803: a broad cross over colored corners, and the double eagle in a gold wreath tied with light blue. */
const russianColour = (cross: string, corner: string, cavalry = false): Design => ({
  width: cavalry ? 1.1 : 1.6, height: cavalry ? 1.1 : 1.6,
  draw(pen, w, h) {
    rect(pen, cross, 0, 0, w, h);
    corners(pen, w, h, corner, 0.33);
    if (cavalry) { pen.strokeStyle = GOLD; pen.lineWidth = h * 0.09; pen.setLineDash([h * 0.018, h * 0.009]); pen.strokeRect(0, 0, w, h); pen.setLineDash([]); } // a gold fringe
    disc(pen, '#e08a2e', w / 2, h / 2, h * 0.2);
    wreath(pen, w / 2, h / 2, h * 0.215);
    for (const side of [-1, 1]) shape(pen, '#8fc3e0', [[w / 2, h * 0.7], [w / 2 + side * h * 0.07, h * 0.76], [w / 2 + side * h * 0.03, h * 0.77]]);
    eagle(pen, w / 2, h * 0.52, h * 0.27, '#17161a', 2);
    crown(pen, w / 2, h * 0.265, h * 0.09);
    for (const x of [0.11, 0.89]) for (const y of [0.12, 0.89]) { wreath(pen, w * x, h * y, h * 0.06); letters(pen, ['A I'], w * x, h * y, h * 0.05); crown(pen, w * x, h * (y - 0.07), h * 0.045); }
  },
});
/** Each inspection, as the army's districts were called, had a color of its own. */
const INSPECTION = { brest: '#d19a1e', crimea: '#a98a63', orenburg: '#d8c39a', siberia: '#8b9094', ukraine: '#e0a3ad', finland: '#e3c13c', kiev: '#c2476f', lithuania: '#93b98c', livonia: '#3f9fa0', moscow: '#d9772b', petersburg: '#1b1a1e', dniester: '#9d86bb', caucasus: '#3a62a8' };
/** The banner of St George, given for bravery: black and orange ribbon all around. */
const ST_GEORGE: Design = {
  width: 1.6, height: 1.6,
  draw(pen, w, h) {
    rect(pen, WHITE, 0, 0, w, h);
    for (let i = 0; i < 5; i++) { pen.strokeStyle = i % 2 ? '#e07a2a' : '#17161a'; pen.lineWidth = h * 0.018; const m = h * (0.02 + i * 0.018); pen.strokeRect(m, m, w - 2 * m, h - 2 * m); }
    disc(pen, '#e08a2e', w / 2, h * 0.47, h * 0.2);
    wreath(pen, w / 2, h * 0.47, h * 0.215);
    eagle(pen, w / 2, h * 0.49, h * 0.27, '#17161a', 2);
    letters(pen, ['1812'], w / 2, h * 0.81, h * 0.1);
  },
};
/** The Austrian pattern: a border of flames in the colors of Austria and the Empire. */
const austrianColour = (field: string, draw: Design['draw'], flames = ['#b8202e', '#17161a', '#e0b040', WHITE], width = 1.75, height = 1.5): Design => ({
  width, height,
  draw(pen, w, h) {
    rect(pen, field, 0, 0, w, h);
    const n = 20, m = 16, deep = h * 0.1, of = flames.length;
    for (let i = 0; i < n; i++) for (const [edge, tip] of [[0, deep], [h, h - deep]]) shape(pen, flames[i % of], [[(i * w) / n, edge], [((i + 1) * w) / n, edge], [((i + 0.5) * w) / n, tip]]);
    for (let i = 0; i < m; i++) for (const [edge, tip] of [[0, deep], [w, w - deep]]) shape(pen, flames[(i + 2) % of], [[edge, (i * h) / m], [edge, ((i + 1) * h) / m], [tip, ((i + 0.5) * h) / m]]);
    draw(pen, w, h);
  },
});
/** Red, white and red, for Austria. */
function austrianShield(pen: Pen, x: number, y: number, s: number) {
  shape(pen, GOLD, [[x - s * 0.56, y - s * 0.62], [x + s * 0.56, y - s * 0.62], [x + s * 0.56, y + s * 0.2], [x, y + s * 0.74], [x - s * 0.56, y + s * 0.2]]);
  shape(pen, '#b8202e', [[x - s * 0.5, y - s * 0.56], [x + s * 0.5, y - s * 0.56], [x + s * 0.5, y + s * 0.18], [x, y + s * 0.66], [x - s * 0.5, y + s * 0.18]]);
  rect(pen, WHITE, x - s * 0.5, y - s * 0.24, s, s * 0.28);
}
const PROVINCES = ['#b8202e', '#2f5f9e', WHITE, '#d9ab3a', '#3f7a3a', '#b8202e'];
/** The double eagle on yellow. Until 1804 it bore the Emperor's initials on its wings; from 1806, the shields of his lands. */
const ordinary = (year: 1780 | 1792 | 1804 | 1806): Design['draw'] => (pen, w, h) => {
  const x = w / 2, y = h * 0.54, size = h * 0.64;
  if (year === 1804) for (const side of [-1, 1]) { pen.strokeStyle = GOLD; pen.lineWidth = h * 0.012; pen.beginPath(); pen.arc(x + side * size * 0.125, y - size * 0.38, size * 0.105, 0, 7); pen.stroke(); }
  eagle(pen, x, y, size, '#17161a', 2, '#b8202e');
  if (year === 1780) { letters(pen, ['M'], x - size * 0.4, y - size * 0.04, size * 0.17); letters(pen, ['T'], x + size * 0.4, y - size * 0.04, size * 0.17); } // still Maria Theresa's
  if (year === 1792) { letters(pen, ['F'], x - size * 0.4, y - size * 0.04, size * 0.17); letters(pen, ['II'], x + size * 0.4, y - size * 0.04, size * 0.17); }
  if (year === 1806) for (const side of [-1, 1]) for (let i = 0; i < 3; i++) disc(pen, PROVINCES[i + (side > 0 ? 3 : 0)], x + side * size * (0.33 + 0.07 * (1 - Math.abs(i - 1))), y + size * (-0.22 + i * 0.13), size * 0.045);
  austrianShield(pen, x, y + size * 0.03, size * 0.2);
};
/** The white flag of a regiment's first battalion: Madonna and Child on a cloud, with light streaming from them. From 1806 she has a halo of stars. */
const madonna = (stars: boolean): Design['draw'] => (pen, w, h) => {
  const x = w / 2, y = h * 0.5;
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2, b = a + 0.07; shape(pen, '#e8c765', [[x, y], [x + Math.cos(a) * h * 0.37, y + Math.sin(a) * h * 0.37], [x + Math.cos(b) * h * 0.37, y + Math.sin(b) * h * 0.37]]); }
  for (const [dx, dy, r] of [[-0.15, 0.27, 0.07], [-0.05, 0.3, 0.085], [0.07, 0.3, 0.08], [0.16, 0.27, 0.065]]) disc(pen, '#cfd6dc', x + dx * h, y + dy * h, r * h);
  shape(pen, '#b03a3a', [[x - h * 0.07, y - h * 0.1], [x + h * 0.07, y - h * 0.1], [x + h * 0.12, y + h * 0.27], [x - h * 0.12, y + h * 0.27]]);
  shape(pen, '#2f5f9e', [[x - h * 0.08, y - h * 0.13], [x + h * 0.02, y - h * 0.11], [x + h * 0.03, y + h * 0.27], [x - h * 0.16, y + h * 0.27]]);
  disc(pen, GOLD, x, y - h * 0.18, h * 0.085);
  disc(pen, '#2f5f9e', x, y - h * 0.17, h * 0.062);
  disc(pen, '#e3b48f', x + h * 0.006, y - h * 0.165, h * 0.042);
  disc(pen, GOLD, x + h * 0.085, y - h * 0.045, h * 0.048);
  disc(pen, '#e3b48f', x + h * 0.085, y - h * 0.04, h * 0.032);
  shape(pen, WHITE, [[x + h * 0.055, y - h * 0.01], [x + h * 0.12, y - h * 0.01], [x + h * 0.11, y + h * 0.1], [x + h * 0.04, y + h * 0.1]]);
  if (stars) for (let i = 0; i < 9; i++) { const a = Math.PI + (i / 8) * Math.PI; disc(pen, '#b98a1e', x + Math.cos(a) * h * 0.125, y - h * 0.17 + Math.sin(a) * h * 0.125, h * 0.011); }
};
/** Regiments from what is now Belgium put the red cross of Burgundy behind the eagle. */
const burgundy = (arms: [string, string]): Design['draw'] => (pen, w, h) => {
  pen.strokeStyle = '#b8202e'; pen.lineWidth = h * 0.07;
  for (const side of [-1, 1]) {
    pen.beginPath(); pen.moveTo(w / 2 - side * w * 0.36, h * 0.16); pen.lineTo(w / 2 + side * w * 0.36, h * 0.84); pen.stroke();
    pen.lineWidth = h * 0.035;
    for (const t of [-0.26, -0.13, 0.13, 0.26]) { pen.beginPath(); pen.moveTo(w / 2 + side * w * t - h * 0.05, h / 2 + h * t + h * 0.05 * side); pen.lineTo(w / 2 + side * w * t + h * 0.05, h / 2 + h * t - h * 0.05 * side); pen.stroke(); } // cut branches
    pen.lineWidth = h * 0.07;
  }
  ordinary(1792)(pen, w, h);
  shape(pen, arms[0], [[w / 2 - h * 0.05, h * 0.79], [w / 2 + h * 0.05, h * 0.79], [w / 2 + h * 0.05, h * 0.86], [w / 2, h * 0.9], [w / 2 - h * 0.05, h * 0.86]]); // the arms of its town
  rect(pen, arms[1], w / 2 - h * 0.05, h * 0.815, h * 0.1, h * 0.028);
};
/** Ribbons of honor, tied to the top of the pole and hanging down over the cloth. */
const ribboned = (color: string, edge: string, draw: Design['draw']): Design['draw'] => (pen, w, h) => {
  draw(pen, w, h);
  for (const [x, length] of [[0.02, 0.78], [0.1, 0.62]]) { rect(pen, edge, w * x, 0, w * 0.065, h * length); rect(pen, color, w * (x + 0.012), 0, w * 0.041, h * (length - 0.03)); }
};
/** Militia battalions carried their name in the corner by the pole. */
const militia = (name: string, draw: Design['draw']): Design['draw'] => (pen, w, h) => { draw(pen, w, h); letters(pen, [name], w * 0.22, h * 0.19, name.length > 3 ? h * 0.055 : h * 0.12, '#17161a'); };
/** The Bohemian militia of Saaz marched under red, with the arms of the town. */
const saaz: Design['draw'] = (pen, w, h) => { shape(pen, WHITE, [[w * 0.36, h * 0.25], [w * 0.64, h * 0.25], [w * 0.64, h * 0.6], [w * 0.5, h * 0.8], [w * 0.36, h * 0.6]]); rect(pen, '#8c1f27', w * 0.42, h * 0.38, w * 0.16, h * 0.24); for (const x of [0.41, 0.48, 0.55]) rect(pen, '#8c1f27', w * x, h * 0.33, w * 0.04, h * 0.06); };
/** Styria's militia of 1809 marched under white with green flames and a white panther, here on Styria's green shield. */
const styria: Design['draw'] = (pen, w, h) => {
  const x = w / 2, y = h / 2, s = h * 0.3;
  shape(pen, '#2f7a45', [[x - s * 0.85, y - s], [x + s * 0.85, y - s], [x + s * 0.85, y + s * 0.35], [x, y + s * 1.1], [x - s * 0.85, y + s * 0.35]]);
  pen.strokeStyle = WHITE; pen.lineCap = 'round';
  const line = (points: [number, number][], width: number) => { pen.lineWidth = s * width; pen.beginPath(); points.forEach(([px, py], i) => (i ? pen.lineTo(x + px * s, y + py * s) : pen.moveTo(x + px * s, y + py * s))); pen.stroke(); };
  line([[0.15, 0.5], [0, 0.05], [-0.15, -0.4]], 0.24); line([[-0.15, -0.45], [-0.38, -0.5]], 0.2); // reared up, head to the left
  line([[-0.05, -0.15], [-0.42, -0.12]], 0.1); line([[0, 0], [-0.4, 0.14]], 0.1); line([[0.1, 0.45], [-0.12, 0.72]], 0.11); line([[0.2, 0.48], [0.22, 0.8]], 0.11);
  line([[0.2, 0.4], [0.5, 0.2], [0.42, -0.2], [0.6, -0.4]], 0.07);
};

/** Who carries a flag. Gunners and bandsmen follow the infantry's. */
const LIGHT = ["D'INFANTERIE", 'LÉGÈRE'], LINE = ["D'INFANTERIE", 'DE LIGNE'];
const eagleFlag = (draw: Design['draw']) => austrianColour('#e6b93c', draw), motherFlag = (draw: Design['draw']) => austrianColour(WHITE, draw);
const horseEagle = (draw: Design['draw']) => austrianColour('#e6b93c', draw, undefined, 1.2, 1.05), horseMother = (draw: Design['draw']) => austrianColour(WHITE, draw, undefined, 1.2, 1.05);
const { brest, crimea, orenburg, siberia, ukraine, finland, kiev, lithuania, livonia, moscow, petersburg, dniester, caucasus } = INSPECTION;
/** A legion never meets its own flag twice, so there are at least as many of each kind as an army has legions. */
const FLAGS: Record<Nation, Record<BannerKind, Design[]>> = {
  france: {
    infantry: [
      diamond(frenchTo('AU 18E RÉGIMENT', ...LINE), '18'), framed(emperorTo('AU 45E RÉGIMENT', ...LINE)), fanion(WHITE, '2E BATON'),
      framed(['GARDE IMPÉRIALE', "L'EMPEREUR NAPOLÉON", 'AU 1ER RÉGIMENT', 'DE GRENADIERS', 'À PIED']), hundredDays(emperorTo('AU 84E RÉGIMENT', ...LINE)),
      fanion('#b3262b', '3E BATON'), fanion('#2a4486', '4E BATON'), fanion('#2f6b45', '5E BATON'), fanion('#d9b13c', '6E BATON'), diamond(frenchTo('AU 57E RÉGIMENT', ...LINE), '57'),
    ],
    riflemen: [9, 13, 17, 24, 25, 2, 7, 10, 27].map((n, i) => (i % 3 === 0 ? diamond(frenchTo(`AU ${n}E RÉGIMENT`, ...LIGHT), String(n)) : i % 3 === 1 ? framed(emperorTo(`AU ${n}E RÉGIMENT`, ...LIGHT)) : hundredDays(emperorTo(`AU ${n}E RÉGIMENT`, ...LIGHT)))),
    mercenaries: [
      IRISH, framed(emperorTo('À LA LÉGION', 'DE LA VISTULE')), diamond(frenchTo('AU 1ER RÉGIMENT', 'SUISSE'), '1'), framed(emperorTo('AU RÉGIMENT', 'JOSEPH-NAPOLÉON')), diamond(frenchTo('À LA LÉGION', 'HANOVRIENNE'), 'H'),
      framed(emperorTo('AU 2E RÉGIMENT', 'SUISSE')), diamond(frenchTo('AUX TIRAILLEURS', 'DU PÔ'), 'P'), framed(emperorTo('À LA LÉGION', 'PORTUGAISE')), diamond(frenchTo('AU RÉGIMENT', "DE LA TOUR", "D'AUVERGNE"), 'A'), framed(emperorTo('AU RÉGIMENT', "D'ILLYRIE")),
    ],
    sabers: [1, 7, 4, 2, 5, 9, 8, 3, 12].map((n, i) => { const unit = [`AU ${n === 1 ? '1ER' : `${n}E`} RÉGIMENT`, i % 2 ? 'DE HUSSARDS' : 'DE CUIRASSIERS']; return i % 3 === 0 ? framed(emperorTo(...unit), 1.1) : i % 3 === 1 ? diamond(frenchTo(...unit), String(n), 1.1) : hundredDays(emperorTo(...unit), 1.1); }),
    lancers: [2, 5, 9, 1, 3, 6, 4, 11, 8].map((n, i) => (i % 3 === 0 ? diamond(frenchTo(`AU ${n}E RÉGIMENT`, 'DE DRAGONS'), String(n), 1.1, true) : i % 3 === 1 ? framed(emperorTo(`AU ${n}E RÉGIMENT`, 'DE CHEVAU-LÉGERS', 'LANCIERS'), 1.1) : diamond(frenchTo(`AU ${n}E RÉGIMENT`, 'DE CHASSEURS', 'À CHEVAL'), String(n), 1.1, true))),
    general: [{ width: 2.1, height: 1.4, draw: tricolour }],
  },
  britain: {
    infantry: [
      kingsColour('XXVIII'), regimentalColour('#e0b93f', 'XLIV'), regimentalColour('#1f5b3a', 'LXIX'), regimentalColour('#24356f', 'I'), regimentalColour('#d8c39a', 'III'),
      regimentalColour('#6b3a78', 'LVI'), crossColour(WHITE, 'XXXII'), crossColour('#1b1a1e', 'L'), regimentalColour('#2f8a57', 'V'), kingsColour('XLII'),
    ],
    // The Rifles themselves had none, so these are the light infantry who fought beside them.
    riflemen: [
      regimentalColour('#dbc79f', 'LII'), crossColour(WHITE, 'XLIII'), kingsColour('LII'), regimentalColour('#35633f', 'LXVIII'), regimentalColour('#e6c65a', 'LXXXV'),
      kingsColour('XLIII'), regimentalColour('#5f7d3d', 'LI'), regimentalColour('#cbb083', 'LXXI'), kingsColour('LXVIII'),
    ],
    mercenaries: ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'I', 'II'].map((n, i) => germanLegion(`${n} BATTALION`, i % 2 === (i < 8 ? 1 : 0))),
    sabers: [
      guidon('#9c1c2e', ["KING'S", 'DRAGOON', 'GUARDS']), guidon('#1b1a1e', ['VII', 'DRAGOON', 'GUARDS']), guidon('#2a6b45', ['V', 'DRAGOON', 'GUARDS']), guidon(WHITE, ['III', 'DRAGOON', 'GUARDS']), guidon('#24356f', ['IV', 'DRAGOON', 'GUARDS']),
      guidon('#7ea6cf', ['III', 'KING’S OWN', 'DRAGOONS']), guidon('#3f8f5a', ['IV', 'QUEEN’S OWN', 'DRAGOONS']), guidon('#9c1c2e', ['V', 'DRAGOON', 'GUARDS']), guidon('#3a4d8c', ['I', 'ROYAL', 'DRAGOONS']),
    ],
    lancers: [
      guidon('#dcb443', ['XX', 'LIGHT', 'DRAGOONS']), guidon('#9c1c2e', ['XIV', 'LIGHT', 'DRAGOONS']), guidon('#efe9da', ['XVII', 'LIGHT', 'DRAGOONS']), guidon('#c23a30', ['VIII', 'LIGHT', 'DRAGOONS']), guidon('#d8c39a', ['XI', 'LIGHT', 'DRAGOONS']),
      guidon('#9c1c2e', ['XXIII', 'LIGHT', 'DRAGOONS']), guidon('#e6c65a', ['XII', 'LIGHT', 'DRAGOONS']), guidon('#9c1c2e', ['XVI', 'LIGHT', 'DRAGOONS']), guidon('#e9e2d0', ['XVIII', 'LIGHT', 'DRAGOONS']),
    ],
    general: [{ width: 2.2, height: 1.3, draw: (pen, w, h) => union(pen, 0, 0, w, h) }],
  },
  prussia: {
    // Regiments kept Frederick the Great's flags until 1806. The first two are of the kind made after that.
    infantry: [
      prussianColour({ field: WHITE, rays: '#17161a', center: '#e08a2e' }), prussianColour({ field: '#17161a', rays: WHITE, center: '#e08a2e' }),
      ...[
        { field: '#17161a', rays: '#b8202e', metal: SILVER }, { field: '#4f8a45' }, { field: '#b8202e', rays: WHITE }, { field: '#2b4a86', rays: '#b8202e', metal: SILVER }, { field: '#6b3a78', rays: '#17161a' },
        { field: '#2b4a86', rays: '#e0b040' }, { field: '#d98a9c' }, { field: '#e0b93f', rays: '#17161a' }, { field: '#2b4a86', rays: WHITE }, { field: '#2b4a86', rays: '#8fb8dc', metal: SILVER },
      ].map((colors) => prussianColour({ center: WHITE, cipher: 'FR', ...colors })), // the 13th, 10th, 17th, 18th, 21st, 27th, 40th, 46th, 32nd and 34th
    ],
    // The white flags that led the first battalions of those regiments.
    riflemen: [
      { center: '#4f8a45' }, { rays: '#b8202e', center: '#b8202e' }, { rays: '#17161a', center: '#6b3a78' }, { rays: '#e0b040', center: '#2b4a86' }, { center: '#d98a9c' }, { rays: '#17161a', center: '#e0b93f' },
      { rays: '#2b4a86', center: '#2b4a86' }, { rays: '#8fb8dc', center: '#2b4a86', metal: SILVER }, { rays: '#b8202e', center: '#17161a', bird: SILVER, metal: SILVER },
    ].map((colors) => prussianColour({ field: WHITE, cipher: 'FR', ...colors })),
    // Regiments that recruited many foreigners, and garrison regiments: the 16th, 19th, 14th, 15th, III and IV.
    mercenaries: [
      { field: '#d9772b', rays: WHITE, center: WHITE }, { field: WHITE, rays: '#d9772b', center: '#d9772b' }, { field: '#2b4a86', rays: '#17161a', center: WHITE }, { field: '#b8202e', rays: WHITE, center: WHITE, cross: true }, { field: '#8a1c4a', center: WHITE },
      { field: WHITE, rays: '#b8202e', center: '#b8202e', cross: true }, { field: '#d9772b', center: '#e8dfc8' }, { field: WHITE, center: '#8a1c4a' }, { field: WHITE, rays: '#d5d8da', center: WHITE, metal: SILVER },
    ].map((colors) => prussianColour({ cipher: 'FR', ...colors })),
    // Square standards of the cuirassiers, and the blue of the hussars.
    sabers: [
      { field: '#b8202e', rays: '#e0b040', center: WHITE, metal: SILVER }, { field: '#3f7a45', center: WHITE }, { field: WHITE, rays: '#17161a', center: '#e08a2e' }, { field: '#2b4a86', rays: '#b8202e', center: WHITE }, { field: '#b8202e', center: WHITE },
      { field: WHITE, rays: '#e0b040', center: '#b8202e', metal: SILVER }, { field: WHITE, center: '#3f7a45' }, { field: '#17161a', rays: WHITE, center: '#e08a2e' }, { field: WHITE, center: '#b8202e' },
    ].map((colors) => prussianColour({ cipher: 'FR', ...colors }, 1.1)),
    // Swallow-tailed guidons of the dragoons: the 2nd, 8th, 10th, 3rd and 12th.
    lancers: [
      { field: '#e6b93c', rays: '#cf6a1e', center: WHITE }, { field: '#17161a', rays: '#b8202e', center: SILVER }, { field: '#d9772b', rays: '#c23a30', center: WHITE }, { field: WHITE, center: WHITE }, { field: '#b8202e', center: WHITE, metal: SILVER },
      { field: WHITE, rays: '#b8202e', center: '#17161a', bird: SILVER }, { field: WHITE, rays: '#c23a30', center: '#d9772b' }, { field: WHITE, rays: '#cf6a1e', center: '#e6b93c' }, { field: WHITE, center: '#b8202e', metal: SILVER },
    ].map((colors) => prussianColour({ cipher: 'FR', ...colors }, 1.05, true)),
    general: [prussianColour({ field: WHITE, center: '#e08a2e' }, 1.8)],
  },
  russia: {
    // Each battalion's colored flag, then green and white from 1813, and the banner of St George.
    infantry: [...[kiev, petersburg, finland, livonia, moscow, dniester, lithuania, caucasus].map((color) => russianColour(color, WHITE)), russianColour('#2d5f3c', WHITE), ST_GEORGE],
    riflemen: [caucasus, moscow, lithuania, petersburg, kiev, livonia, finland, dniester, crimea].map((color) => russianColour(WHITE, color)), // their light infantry had none, so these are the white flags of the line
    mercenaries: [russianColour('#3f6b45', '#6b4a30'), ...[siberia, ukraine, orenburg, brest, crimea].map((color) => russianColour(color, WHITE)), ...[siberia, ukraine, orenburg, brest].map((color) => russianColour(WHITE, color))], // an old green and brown flag of 1797, and those of the far provinces
    sabers: [petersburg, moscow, kiev, caucasus, finland, livonia, dniester, lithuania, siberia].map((color) => russianColour(color, WHITE, true)),
    lancers: [caucasus, kiev, petersburg, moscow, livonia, finland, dniester, lithuania, crimea].map((color) => russianColour(WHITE, color, true)),
    general: [{ width: 1.8, height: 1.5, draw(pen, w, h) { rect(pen, '#e6b93c', 0, 0, w, h); eagle(pen, w / 2, h * 0.54, h * 0.72, '#17161a', 2, '#b8202e'); } }], // the Emperor's standard
  },
  austria: {
    infantry: [
      eagleFlag(ordinary(1792)), motherFlag(madonna(false)), eagleFlag(ordinary(1806)), motherFlag(madonna(true)), eagleFlag(ordinary(1804)),
      eagleFlag(ribboned(WHITE, GOLD, ordinary(1792))), motherFlag(ribboned(WHITE, '#b8202e', madonna(true))), eagleFlag(ribboned('#b8202e', SILVER, ordinary(1806))),
      austrianColour('#e6b93c', ordinary(1792), ['#b8202e', '#17161a', WHITE]), motherFlag(ribboned('#b8202e', SILVER, madonna(false))),
    ],
    riflemen: [austrianColour(WHITE, styria, ['#2f7a45', WHITE]), ...['I', 'II', 'III', 'IV', 'V', 'VI'].map((n) => eagleFlag(militia(n, ordinary(1806)))), austrianColour('#b8202e', saaz, [WHITE, '#b8202e']), eagleFlag(militia('PRACHIN', ordinary(1804)))], // the militia of 1809
    mercenaries: ([[WHITE, '#b8202e'], ['#2f5f9e', GOLD], ['#17161a', GOLD], ['#b8202e', WHITE], [GOLD, '#17161a'], ['#3f7a3a', WHITE], [GOLD, '#b8202e'], ['#2f5f9e', WHITE], [WHITE, '#17161a']] as [string, string][]).map((arms) => eagleFlag(burgundy(arms))),
    sabers: [horseEagle(ordinary(1792)), horseMother(madonna(false)), horseEagle(ordinary(1780)), horseEagle(ribboned(WHITE, GOLD, ordinary(1792))), horseMother(ribboned('#b8202e', SILVER, madonna(false))), horseEagle(ribboned('#b8202e', SILVER, ordinary(1780))), horseEagle(ribboned('#2f5f9e', SILVER, ordinary(1792))), horseMother(ribboned(WHITE, GOLD, madonna(false))), horseEagle(ribboned('#3f7a3a', GOLD, ordinary(1780)))],
    lancers: [horseEagle(ordinary(1806)), horseMother(madonna(true)), horseEagle(ordinary(1804)), horseEagle(ribboned(WHITE, '#b8202e', ordinary(1806))), horseMother(ribboned(WHITE, '#b8202e', madonna(true))), horseEagle(ribboned(WHITE, GOLD, ordinary(1804))), horseEagle(ribboned('#3f7a3a', GOLD, ordinary(1806))), horseMother(ribboned('#2f5f9e', SILVER, madonna(true))), horseEagle(ribboned('#b8202e', SILVER, ordinary(1804)))],
    general: [motherFlag(ordinary(1806))],
  },
};
/** A regiment's flag, and a name for it that no other design has. `banner` is dealt out so that no two regiments of an army share one. */
/** A plain sheet, for an army that gives up. */
export const WHITE_FLAG = { key: 'white', design: { width: 1.3, height: 1.1, draw: (pen, w, h) => { pen.fillStyle = '#efece2'; pen.fillRect(0, 0, w, h); } } satisfies Design };
export function flagOf(nation: Nation, type: UnitType, banner: number): { design: Design; key: string } {
  const kind = bannerKind(type), designs = FLAGS[nation][kind], i = banner % designs.length;
  return { design: designs[i], key: `${nation} ${kind} ${i}` };
}
/** Every flag this nation can bring. */
export const flagsOf = (nation: Nation) => (Object.keys(FLAGS[nation]) as BannerKind[]).flatMap((kind) => FLAGS[nation][kind].map((_, i) => flagOf(nation, kind, i)));
/** Cuts the free edge into a swallow tail. */
function cutTail(pen: Pen, w: number, h: number) {
  pen.globalCompositeOperation = 'destination-out';
  shape(pen, '#000', [[w + 2, h * 0.1], [w * 0.74, h / 2], [w + 2, h * 0.9]]);
  pen.globalCompositeOperation = 'source-over';
}

/** One wind for the whole battlefield: every flag, tree and blade of grass uses it. */
export const wind = {
  time: { value: 0 },
  direction: { value: new THREE.Vector2(0.94, 0.34).normalize() },
  drift: { value: new THREE.Vector2() }, // how far the air has moved, for clouds and snow
};
let bearing = 0;
/** The battle decides where the wind blows, because it carries the smoke that men hide in. */
export function turnWind(to: number) { bearing = to; }
export function blow(time: number, dt: number) {
  wind.time.value = time;
  const waver = bearing + 0.12 * Math.sin(time * 0.31) + 0.07 * Math.sin(time * 0.83);
  wind.direction.value.set(Math.cos(waver), Math.sin(waver));
  wind.drift.value.addScaledVector(wind.direction.value, dt);
}

// x runs from the pole to the free edge, y hangs down. `flying` is 0 for a flag lying on the ground.
const CLOTH = /* glsl */ `
  uniform float windTime; uniform vec2 windDirection; uniform vec2 clothSize;
  attribute float flying;
  vec3 clothAt(vec2 p, float gustPhase) {
    float out_ = p.x / clothSize.x;
    float t = windTime - gustPhase;
    float gust = 0.8 + 0.2 * sin(t * 0.9) + 0.08 * sin(t * 2.3);
    float ripple = sin(p.x * 3.6 - t * 6.5 + p.y * 0.9) * 0.24
                 + sin(p.x * 6.8 - t * 10.5 + p.y * 2.1 + 1.3) * 0.075
                 + sin(p.x * 1.7 - t * 3.1 - p.y * 1.6) * 0.14;
    float amount = pow(out_, 0.75) * flying;
    vec3 q = vec3(p.x * (1.0 - 0.07 * flying), p.y, ripple * amount);
    q.y -= out_ * out_ * (0.34 - 0.2 * gust) * flying + sin(p.x * 3.6 - t * 6.5) * 0.03 * amount;
    q.z += (1.0 - flying) * 0.05 * sin(p.x * 9.0 + p.y * 5.0);
    return q;
  }
  float gustPhaseHere() {
    #ifdef USE_INSTANCING
      return dot(instanceMatrix[3].xz, windDirection) * 0.12;
    #else
      return 0.0;
    #endif
  }`;

function wave(material: THREE.Material, size: THREE.Vector2) {
  material.customProgramCacheKey = () => 'flag';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { windTime: wind.time, windDirection: wind.direction, clothSize: { value: size } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CLOTH}`)
      .replace('#include <beginnormal_vertex>', `
        vec3 here = clothAt(position.xy, gustPhaseHere());
        vec3 acrossX = clothAt(position.xy + vec2(0.02, 0.0), gustPhaseHere()) - here;
        vec3 acrossY = clothAt(position.xy + vec2(0.0, 0.02), gustPhaseHere()) - here;
        vec3 objectNormal = normalize(cross(acrossX, acrossY));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = clothAt(position.xy, gustPhaseHere());');
  };
}

export function makeFlagMesh(design: Design, count: number): THREE.InstancedMesh {
  const size = new THREE.Vector2(design.width, design.height);
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = Math.round((640 * design.height) / design.width);
  design.draw(canvas.getContext('2d')!, canvas.width, canvas.height);
  if (design.tail) cutTail(canvas.getContext('2d')!, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const geometry = new THREE.PlaneGeometry(design.width, design.height, 30, 18).translate(design.width / 2, -design.height / 2, 0);
  geometry.setAttribute('flying', new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1));
  const material = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.62, alphaTest: design.tail ? 0.5 : 0 });
  wave(material, size);
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  wave(mesh.customDepthMaterial, size);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

const pictures = new Map<string, string>();
/** A regiment's flag as a picture. Without a regiment, the one that flies over the nation's general, for buttons and the battle display. */
export function flagPicture(nation: Nation, type: UnitType = 'general', banner = 0): string {
  const { design, key } = flagOf(nation, type, banner), made = pictures.get(key);
  if (made) return made;
  const { width, height, draw, tail } = design;
  const canvas = Object.assign(document.createElement('canvas'), { width: 150, height: Math.round((150 * height) / width) }), pen = canvas.getContext('2d')!;
  draw(pen, canvas.width, canvas.height);
  if (tail) cutTail(pen, canvas.width, canvas.height);
  const picture = canvas.toDataURL();
  pictures.set(key, picture);
  return picture;
}
