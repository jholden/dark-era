// Flags carried between about 1794 and 1815, painted on canvas, and the cloth that waves them.
import * as THREE from 'three';
import type { Nation } from './protocol';

type Pen = CanvasRenderingContext2D;
interface Design { width: number; height: number; draw: (pen: Pen, w: number, h: number) => void }

const GOLD = '#d9ab3a', FRENCH_BLUE = '#1f3a82', FRENCH_RED = '#c1272d', WHITE = '#f4f0e4', UNION_BLUE = '#1b2a63', UNION_RED = '#b8202e';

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
const DEDICATION = ["L'EMPEREUR", 'NAPOLÉON', 'AU 45E RÉGIMENT', "D'INFANTERIE", 'DE LIGNE'];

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
/** The Prussian infantry pattern: a crowned eagle in a wreath, the royal cipher in each corner. */
const prussianColour = (field: string, rays: string, center: string, bird: string): Design => ({
  width: 1.6, height: 1.6,
  draw(pen, w, h) {
    rect(pen, field, 0, 0, w, h);
    corners(pen, w, h, rays, 0.26);
    disc(pen, center, w / 2, h / 2, h * 0.21);
    wreath(pen, w / 2, h / 2, h * 0.225);
    eagle(pen, w / 2, h * 0.52, h * 0.27, bird, 1);
    letters(pen, ['PRO GLORIA ET PATRIA'], w / 2, h * 0.355, h * 0.026, bird);
    for (const x of [0.12, 0.88]) for (const y of [0.13, 0.88]) { wreath(pen, w * x, h * y, h * 0.07); letters(pen, ['FWR'], w * x, h * y, h * 0.05); crown(pen, w * x, h * (y - 0.075), h * 0.05); }
  },
});
/** The Russian infantry pattern of 1803: a broad cross over colored corners, with the double eagle on orange. */
const russianColour = (cross: string, corner: string): Design => ({
  width: 1.6, height: 1.6,
  draw(pen, w, h) {
    rect(pen, cross, 0, 0, w, h);
    corners(pen, w, h, corner, 0.33);
    disc(pen, '#e08a2e', w / 2, h / 2, h * 0.2);
    wreath(pen, w / 2, h / 2, h * 0.215, '#4f7a3a');
    eagle(pen, w / 2, h * 0.52, h * 0.27, '#17161a', 2);
    crown(pen, w / 2, h * 0.265, h * 0.09);
    for (const x of [0.11, 0.89]) for (const y of [0.12, 0.89]) { wreath(pen, w * x, h * y, h * 0.06); letters(pen, ['A I'], w * x, h * y, h * 0.05); }
  },
});
/** The Austrian infantry pattern: the double eagle inside a border of flames in the colors of Austria and the Empire. */
const austrianColour = (field: string, draw: (pen: Pen, w: number, h: number) => void): Design => ({
  width: 1.75, height: 1.45,
  draw(pen, w, h) {
    rect(pen, field, 0, 0, w, h);
    const colors = ['#17161a', WHITE, '#b8202e', '#e0b040'], n = 18, m = 14, deep = h * 0.1;
    for (let i = 0; i < n; i++) for (const [edge, tip] of [[0, deep], [h, h - deep]]) shape(pen, colors[i % 4], [[(i * w) / n, edge], [((i + 1) * w) / n, edge], [((i + 0.5) * w) / n, tip]]);
    for (let i = 0; i < m; i++) for (const [edge, tip] of [[0, deep], [w, w - deep]]) shape(pen, colors[(i + 2) % 4], [[edge, (i * h) / m], [edge, ((i + 1) * h) / m], [tip, ((i + 0.5) * h) / m]]);
    draw(pen, w, h);
  },
});
const stripes = (colors: string[]) => (pen: Pen, w: number, h: number) => colors.forEach((color, i) => rect(pen, color, 0, (i * h) / colors.length, w, h / colors.length + 1));

export const FLAGS: Record<Nation, Design[]> = {
  france: [
    { width: 2.1, height: 1.4, draw: tricolour }, // national flag, 1794
    { // regimental flag, 1804 pattern
      width: 1.6, height: 1.6,
      draw(pen, w, h) {
        rect(pen, FRENCH_BLUE, 0, 0, w / 2, h / 2); rect(pen, FRENCH_RED, w / 2, 0, w / 2, h / 2);
        rect(pen, FRENCH_RED, 0, h / 2, w / 2, h / 2); rect(pen, FRENCH_BLUE, w / 2, h / 2, w / 2, h / 2);
        shape(pen, WHITE, [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
        letters(pen, ["L'EMPEREUR", 'DES FRANÇAIS', 'AU 18E RÉGIMENT', "D'INFANTERIE", 'DE LIGNE'], w / 2, h / 2, h * 0.066);
        for (const [x, y] of [[0.14, 0.14], [0.86, 0.14], [0.14, 0.86], [0.86, 0.86]]) {
          wreath(pen, w * x, h * y, h * 0.085);
          letters(pen, ['18'], w * x, h * y, h * 0.075);
        }
      },
    },
    { // regimental flag, 1812 pattern: a fringed tricolour framed with imperial emblems
      width: 1.6, height: 1.6,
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
        letters(pen, DEDICATION, w / 2, h / 2, h * 0.062, '#a87812');
      },
    },
    { // Imperial Guard, 1804 pattern
      width: 1.6, height: 1.6,
      draw(pen, w, h) {
        rect(pen, FRENCH_RED, 0, 0, w / 2, h / 2); rect(pen, FRENCH_BLUE, w / 2, 0, w / 2, h / 2);
        rect(pen, FRENCH_BLUE, 0, h / 2, w / 2, h / 2); rect(pen, FRENCH_RED, w / 2, h / 2, w / 2, h / 2);
        shape(pen, WHITE, [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
        eagle(pen, w / 2, h * 0.42, h * 0.24, GOLD, 1);
        letters(pen, ['GARDE IMPÉRIALE', 'GRENADIERS', 'À PIED'], w / 2, h * 0.68, h * 0.055);
        for (const [x, y] of [[0.13, 0.13], [0.87, 0.13], [0.13, 0.87], [0.87, 0.87]]) { wreath(pen, w * x, h * y, h * 0.08); letters(pen, ['N'], w * x, h * y, h * 0.07); }
      },
    },
    { // regimental flag of the Hundred Days, 1815: the tricolour again, with little gold
      width: 1.6, height: 1.6,
      draw(pen, w, h) {
        rect(pen, GOLD, 0, 0, w, h);
        pen.save(); pen.translate(w * 0.02, h * 0.02); tricolour(pen, w * 0.96, h * 0.96); pen.restore();
        letters(pen, ["L'EMPEREUR", 'NAPOLÉON', 'AU 84E RÉGIMENT', "D'INFANTERIE", 'DE LIGNE'], w / 2, h / 2, h * 0.055, '#a87812');
      },
    },
  ],
  britain: [
    { width: 2.2, height: 1.3, draw: (pen, w, h) => union(pen, 0, 0, w, h) }, // Union Flag, 1801
    { // King's Colour
      width: 1.75, height: 1.6,
      draw(pen, w, h) {
        union(pen, 0, 0, w, h);
        pen.fillStyle = UNION_RED; pen.beginPath(); pen.arc(w / 2, h / 2, h * 0.17, 0, 7); pen.fill();
        wreath(pen, w / 2, h / 2, h * 0.19);
        letters(pen, ['XXVIII', 'REGT'], w / 2, h * 0.505, h * 0.075);
        crown(pen, w / 2, h * 0.31, h * 0.12);
      },
    },
    regimentalColour('#e0b93f', 'XLIV'), // yellow facings
    regimentalColour('#1f5b3a', 'LXIX'), // green facings
    regimentalColour('#24356f', 'I'), // royal blue facings
    regimentalColour('#d8c39a', 'III'), // buff facings
    { // regiments with white facings carried St George's cross
      width: 1.75, height: 1.6,
      draw(pen, w, h) {
        rect(pen, WHITE, 0, 0, w, h);
        rect(pen, UNION_RED, w * 0.43, 0, w * 0.14, h); rect(pen, UNION_RED, 0, h * 0.42, w, h * 0.16);
        union(pen, 0, 0, w * 0.4, h * 0.36);
        disc(pen, UNION_RED, w / 2, h / 2, h * 0.15);
        wreath(pen, w / 2, h / 2, h * 0.17);
        letters(pen, ['XXXII', 'REGT'], w / 2, h * 0.505, h * 0.07);
      },
    },
  ],
  prussia: [
    { width: 2.0, height: 1.3, draw(pen, w, h) { rect(pen, WHITE, 0, 0, w, h); eagle(pen, w * 0.45, h * 0.53, h * 0.78, '#17161a', 1); } }, // state flag, 1803
    prussianColour(WHITE, '#17161a', '#e08a2e', '#17161a'),
    prussianColour('#17161a', WHITE, '#e08a2e', '#17161a'),
    prussianColour('#e0b040', '#17161a', WHITE, '#17161a'),
    prussianColour('#2b4a86', '#b8202e', WHITE, '#17161a'),
    { // Landwehr, 1813
      width: 1.6, height: 1.4,
      draw(pen, w, h) {
        rect(pen, WHITE, 0, 0, w, h);
        const cross = (color: string, k: number) => { for (let i = 0; i < 4; i++) { pen.save(); pen.translate(w / 2, h * 0.42); pen.rotate((i * Math.PI) / 2); shape(pen, color, [[0, 0], [-h * 0.15 * k, -h * 0.3 * k], [h * 0.15 * k, -h * 0.3 * k]]); shape(pen, color, [[-h * 0.05 * k, 0], [-h * 0.15 * k, -h * 0.3 * k], [h * 0.15 * k, -h * 0.3 * k], [h * 0.05 * k, 0]]); pen.restore(); } };
        cross('#17161a', 1);
        letters(pen, ['MIT GOTT FÜR KÖNIG', 'UND VATERLAND', '1813'], w / 2, h * 0.86, h * 0.07, '#17161a');
      },
    },
  ],
  russia: [
    { width: 2.0, height: 1.3, draw: stripes([WHITE, '#2a4a9c', '#b8202e']) }, // white, blue and red, 1705
    { width: 1.8, height: 1.5, draw(pen, w, h) { rect(pen, '#e6b93c', 0, 0, w, h); eagle(pen, w / 2, h * 0.54, h * 0.72, '#17161a', 2, '#b8202e'); } }, // the Emperor's standard
    russianColour(WHITE, '#2d5f3c'),
    russianColour('#2d5f3c', '#b8202e'),
    russianColour('#e6b93c', '#17161a'),
    russianColour('#5a86b8', WHITE),
    { // the banner of St George, given for bravery
      width: 1.6, height: 1.6,
      draw(pen, w, h) {
        rect(pen, WHITE, 0, 0, w, h);
        for (let i = 0; i < 5; i++) { pen.strokeStyle = i % 2 ? '#e07a2a' : '#17161a'; pen.lineWidth = h * 0.018; const m = h * (0.02 + i * 0.018); pen.strokeRect(m, m, w - 2 * m, h - 2 * m); }
        disc(pen, '#e08a2e', w / 2, h * 0.47, h * 0.2);
        wreath(pen, w / 2, h * 0.47, h * 0.215);
        eagle(pen, w / 2, h * 0.49, h * 0.27, '#17161a', 2);
        letters(pen, ['1812'], w / 2, h * 0.81, h * 0.1);
      },
    },
  ],
  austria: [
    { width: 2.0, height: 1.3, draw: stripes(['#17161a', '#e6b93c']) }, // the House of Habsburg
    austrianColour('#e6b93c', (pen, w, h) => eagle(pen, w / 2, h * 0.55, h * 0.62, '#17161a', 2, '#b8202e')), // regimental colour
    austrianColour(WHITE, (pen, w, h) => { // the sovereign's colour
      disc(pen, '#e6b93c', w / 2, h / 2, h * 0.27);
      wreath(pen, w / 2, h / 2, h * 0.28, '#4f7a3a');
      eagle(pen, w / 2, h * 0.53, h * 0.4, '#17161a', 2, '#b8202e');
    }),
    { // ensign of 1786
      width: 2.0, height: 1.3,
      draw(pen, w, h) {
        stripes(['#b8202e', WHITE, '#b8202e'])(pen, w, h);
        const shield = (color: string, grow: number) => shape(pen, color, [[w * (0.3 - grow), h * 0.28 - w * grow], [w * (0.52 + grow), h * 0.28 - w * grow], [w * (0.52 + grow), h * 0.58], [w * 0.41, h * 0.76 + w * grow], [w * (0.3 - grow), h * 0.58]]);
        shield(GOLD, 0.014);
        shield('#b8202e', 0);
        rect(pen, WHITE, w * 0.3, h * 0.42, w * 0.22, h * 0.13);
        crown(pen, w * 0.41, h * 0.22, h * 0.17);
      },
    },
  ],
};

/** One wind for the whole battlefield: every flag, tree and blade of grass uses it. */
export const wind = {
  time: { value: 0 },
  direction: { value: new THREE.Vector2(0.94, 0.34).normalize() },
  drift: { value: new THREE.Vector2() }, // how far the air has moved, for clouds and snow
};
let bearing = 0, nextBearing = 0, shiftsAt = 0;
/** A new battle starts with the wind from any quarter. */
export function newWind() {
  bearing = nextBearing = Math.random() * Math.PI * 2;
  shiftsAt = wind.time.value + 15 + Math.random() * 25;
}
/** Every so often the wind picks a new direction and swings slowly round to it. */
export function blow(time: number, dt: number) {
  wind.time.value = time;
  if (time > shiftsAt) {
    nextBearing += (Math.random() - 0.5) * Math.PI * 1.4;
    shiftsAt = time + 25 + Math.random() * 40;
  }
  bearing += (nextBearing - bearing) * (1 - Math.exp(-dt * 0.18));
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
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const geometry = new THREE.PlaneGeometry(design.width, design.height, 30, 18).translate(design.width / 2, -design.height / 2, 0);
  geometry.setAttribute('flying', new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1));
  const material = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.62 });
  wave(material, size);
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  wave(mesh.customDepthMaterial, size);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

const pictures = new Map<string, string>();
/** A regiment's flag as a picture. Without a regiment, its nation's first flag, for buttons and the battle display. */
export function flagPicture(nation: Nation, regiment = 0): string {
  const design = regiment % FLAGS[nation].length, key = `${nation} ${design}`;
  const made = pictures.get(key);
  if (made) return made;
  const { width, height, draw } = FLAGS[nation][design];
  const canvas = Object.assign(document.createElement('canvas'), { width: 150, height: Math.round((150 * height) / width) });
  draw(canvas.getContext('2d')!, canvas.width, canvas.height);
  const picture = canvas.toDataURL();
  pictures.set(key, picture);
  return picture;
}
