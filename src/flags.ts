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
