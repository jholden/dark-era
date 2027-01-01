// The winner's reward: a room in a gallery with his painting on the wall and his general standing beside it. You look around with the mouse.
import * as THREE from 'three';
import { sculptFigure } from './figures';
import { box, merge, paint, turned } from './shapes';
import type { Nation } from './protocol';

const WALL = -3, HUNG = { x: -0.9, y: 2.3, wide: 3.2, high: 3.2 * 940 / 1500 };
/** The carved frame, from the painting outward: how far out, and how far off the wall. */
const PROFILE = [[0, 0.05], [0.02, 0.09], [0.05, 0.1], [0.07, 0.07], [0.13, 0.085], [0.19, 0.15], [0.24, 0.19], [0.28, 0.185], [0.31, 0.14], [0.33, 0.15], [0.36, 0.13], [0.37, 0]];

const drawn = (width: number, height: number, draw: (pen: CanvasRenderingContext2D) => void, across = 1, down = 1) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  draw(canvas.getContext('2d')!);
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 8;
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
  picture.repeat.set(across, down);
  return picture;
};

/** One gilded frame, mitred at its corners, with leaves carved along its highest ridge. */
function frame(wide: number, high: number): THREE.BufferGeometry {
  const spots: number[] = [], faces: number[] = [], corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [out, off] of PROFILE) for (const [sx, sy] of corners) spots.push(sx * (wide / 2 + out), sy * (high / 2 + out), off);
  for (let ring = 0; ring < PROFILE.length - 1; ring++) for (let c = 0; c < 4; c++) { const a = ring * 4 + c, b = ring * 4 + ((c + 1) % 4); faces.push(a, a + 4, b, b, a + 4, b + 4); }
  const molding = new THREE.BufferGeometry();
  molding.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  molding.setIndex(faces);
  const flat = molding.toNonIndexed();
  flat.computeVertexNormals();
  const parts = [flat], leaf = (x: number, y: number, turn: number, big: number) => { const g = new THREE.SphereGeometry(1, 10, 7).scale(0.055 * big, 0.028 * big, 0.03 * big).rotateZ(turn).translate(x, y, 0.185).toNonIndexed(); g.deleteAttribute('uv'); parts.push(g); };
  for (const [long, far, turn] of [[wide, high, 0], [high, wide, Math.PI / 2]]) for (const s of [-1, 1]) {
    const count = Math.round((long + 0.4) / 0.075);
    for (let i = 0; i <= count; i++) { const a = -long / 2 - 0.2 + (i / count) * (long + 0.4), b = s * (far / 2 + 0.255); leaf(turn ? b : a, turn ? a : b, turn + (i % 2 ? 0.6 : -0.6), 1); }
  }
  for (const [sx, sy] of corners) for (let k = 0; k < 7; k++) leaf(sx * (wide / 2 + 0.25) + Math.cos(k * 0.9) * 0.07, sy * (high / 2 + 0.25) + Math.sin(k * 0.9) * 0.07, k * 0.9, 1.5);
  const whole = merge(parts.map((part) => paint(part, 0xffffff)));
  return whole;
}

/** What a man does while he stands and waits: his head turns and tips, his shoulders follow a little, he breathes and shifts his weight. His boots stay where they are. */
const moves = () => ({ look: { value: 0 }, tip: { value: 0 }, twist: { value: 0 }, breath: { value: 0 }, lean: { value: 0 } });
function alive<T extends THREE.Material>(material: T, uniforms: ReturnType<typeof moves>): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float finish; uniform float look; uniform float tip; uniform float twist; uniform float breath; uniform float lean;
        vec3 turnHead(vec3 v) { // heads are marked
          if (finish < 8.0) return v;
          v.yz = mat2(cos(tip), sin(tip), -sin(tip), cos(tip)) * v.yz;
          v.xz = mat2(cos(look), -sin(look), sin(look), cos(look)) * v.xz;
          return v;
        }
        mat2 turnedBy(float high) { float a = twist * smoothstep(0.8, 1.42, high); return mat2(cos(a), -sin(a), sin(a), cos(a)); }`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = turnHead(objectNormal); objectNormal.xz = turnedBy(position.y) * objectNormal.xz;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = turnHead(transformed - vec3(0.0, ${NECK}, 0.0)) + vec3(0.0, ${NECK}, 0.0);
        float chest = exp(-pow((position.y - 1.27) / 0.16, 2.0)) * (1.0 - smoothstep(0.17, 0.24, abs(position.x))) * step(finish, 8.0);
        transformed.z += chest * breath * 0.009 * sign(position.z);
        transformed.y += breath * 0.005 * smoothstep(1.05, 1.42, position.y);
        transformed.xz = turnedBy(position.y) * transformed.xz;
        transformed.x += lean * position.y;`);
  };
  return material;
}
const NECK = '1.5';
/** Lets the general look at his painting, at you and around the room, never for the same time twice. */
function idle(general: THREE.Object3D, uniforms: ReturnType<typeof moves>, camera: THREE.Camera): (dt: number) => void {
  const { look, tip, twist, breath, lean } = uniforms, EYES = 1.66, painting = new THREE.Vector3(HUNG.x, HUNG.y, WALL), spot = new THREE.Vector3();
  let time = 0, until = 2, at: 'painting' | 'you' | 'room' = 'painting', nods = -1, weight = 0, shifts = 4;
  return (dt) => {
    time += dt;
    if (time > until) {
      const chance = Math.random(), next = chance < 0.38 ? 'painting' : chance < 0.74 ? 'you' : 'room';
      at = next === at ? (at === 'you' ? 'painting' : 'you') : next;
      until = time + 2.5 + Math.random() * 4;
      if (at === 'room') spot.set(-3 + Math.random() * 8, 0.9 + Math.random() * 1.8, 4);
      if (at === 'you' && Math.random() < 0.4) nods = time + 0.9; // he knows you
    }
    if (time > shifts) { weight = (Math.random() - 0.5) * 0.03; shifts = time + 5 + Math.random() * 6; }
    const { x, y, z } = at === 'painting' ? painting : at === 'you' ? camera.position : spot, dx = x - general.position.x, dz = z - general.position.z;
    let yaw = Math.atan2(dx, dz) - general.rotation.y;
    yaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(yaw), Math.cos(yaw)), -1.15, 1.15);
    const pitch = THREE.MathUtils.clamp(-Math.atan2(y - EYES, Math.hypot(dx, dz)), -0.2, 0.2), nod = nods >= 0 && time > nods && time < nods + 0.9 ? Math.sin(((time - nods) / 0.9) * Math.PI) * 0.16 : 0;
    const follow = (value: { value: number }, goal: number, speed: number) => { value.value += (goal - value.value) * (1 - Math.exp(-dt * speed)); };
    follow(twist, yaw * 0.22, 1.5); // the shoulders come after the head
    follow(look, yaw - twist.value + Math.sin(time * 0.7) * 0.015, 3.2);
    follow(tip, pitch + nod + Math.sin(time * 0.53) * 0.01, nod ? 12 : 3.2);
    follow(lean, weight, 1.1);
    breath.value = Math.sin(time * 1.5);
  };
}

/** Opens the room on `canvas` and returns what closes it again. */
export function openGallery(canvas: HTMLCanvasElement, painting: HTMLCanvasElement, nation: Nation, title: string, about: string): () => void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene.background = new THREE.Color(0x0d0706);
  const put = (shape: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  const colored = (roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });

  // The room: red damask over dark paneling, and a floor of polished boards.
  const damask = drawn(256, 384, (pen) => {
    pen.fillStyle = '#5c1a1c'; pen.fillRect(0, 0, 256, 384);
    pen.fillStyle = '#6d2323';
    for (const [x, y] of [[128, 96], [0, 288], [256, 288]]) for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, long = k % 3 ? 44 : 74; pen.beginPath(); pen.ellipse(x + Math.sin(a) * long * 0.55, y - Math.cos(a) * long * 0.8, 11, long * 0.5, a, 0, 7); pen.fill(); }
  }, 13, 4);
  const boards = drawn(1024, 1024, (pen) => {
    for (let row = 0; row < 8; row++) for (let part = -1; part < 2; part++) {
      const x = part * 512 + (row * 197) % 512, y = row * 128, light = 24 + Math.random() * 9;
      pen.fillStyle = `hsl(${22 + Math.random() * 5} 48% ${light}%)`; pen.fillRect(x, y, 510, 125);
      for (let k = 0; k < 34; k++) { pen.strokeStyle = `hsl(20 50% ${light - 8 + Math.random() * 10}% / .35)`; const at = y + 3 + Math.random() * 119; pen.beginPath(); pen.moveTo(x, at); pen.bezierCurveTo(x + 170, at + Math.random() * 10 - 5, x + 340, at + Math.random() * 10 - 5, x + 510, at); pen.stroke(); }
    }
  }, 6, 5);
  put(new THREE.PlaneGeometry(16, 6), new THREE.MeshStandardMaterial({ map: damask, roughness: 0.85 }), 0, 3, WALL);
  put(new THREE.PlaneGeometry(16, 13).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: boards, roughness: 0.34 }), 0, 0, WALL + 6.5);
  for (const s of [-1, 1]) put(new THREE.PlaneGeometry(13, 6).rotateY(-s * Math.PI / 2), new THREE.MeshStandardMaterial({ map: damask, roughness: 0.85 }), s * 6, 3, WALL + 6.5);
  put(new THREE.PlaneGeometry(16, 13).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8d8271, roughness: 1 }), 0, 4.4, WALL + 6.5);
  const wood = 0x3a2012, gilt = 0xb98a3c, panels = Array.from({ length: 11 }, (_, i) => box([(i - 5) * 1.15, 0.4, 0.045], [0.94, 0.44, 0.05], 0x482a18));
  const paneling = merge([box([0, 0.38, 0.01], [12, 0.76, 0.06], wood), box([0, 0.07, 0.05], [12, 0.14, 0.1], wood), box([0, 0.79, 0.05], [12, 0.07, 0.12], 0x4d2d19), ...panels]);
  const cornice = merge([[4.3, 0.2, 0.16], [4.17, 0.1, 0.1], [4.38, 0.08, 0.26]].map(([y, high, deep]) => box([0, y, deep / 2], [12, high, deep], gilt)));
  for (const [x, z, turn] of [[0, WALL, 0], [-6, WALL + 6, Math.PI / 2], [6, WALL + 6, -Math.PI / 2]]) for (const [trim, metal] of [[paneling, 0], [cornice, 0.3]] as const) put(trim.clone(), colored(0.45, metal), x, 0, z).rotation.y = turn;

  // The painting. Its own light and dark stand up from the canvas like thick paint.
  const picture = new THREE.CanvasTexture(painting), relief = new THREE.CanvasTexture(painting);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = relief.anisotropy = 8;
  put(new THREE.PlaneGeometry(HUNG.wide, HUNG.high), new THREE.MeshPhysicalMaterial({ map: picture, bumpMap: relief, bumpScale: 1.7, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.3 }), HUNG.x, HUNG.y, WALL + 0.055);
  put(frame(HUNG.wide, HUNG.high), new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.34, metalness: 0.75 }), HUNG.x, HUNG.y, WALL + 0.004);
  const plaque = drawn(1024, 210, (pen) => {
    const brass = pen.createLinearGradient(0, 0, 1024, 210);
    [['#b98d3e', 0], ['#ecd08a', 0.35], ['#c69a4a', 0.6], ['#e2c078', 1]].forEach(([color, at]) => brass.addColorStop(at as number, color as string));
    pen.fillStyle = brass; pen.fillRect(0, 0, 1024, 210);
    pen.strokeStyle = '#5b3d12'; pen.lineWidth = 4; pen.strokeRect(12, 12, 1000, 186);
    pen.textAlign = 'center'; pen.fillStyle = '#2c1b06';
    const face = getComputedStyle(document.documentElement).getPropertyValue('--display') || 'serif';
    const write = (text: string, size: number, y: number, style = '') => { do pen.font = `${style} ${size--}px ${face}`; while (pen.measureText(text).width > 950); pen.fillText(text, 512, y); };
    write(title, 72, 98, '700');
    write(about, 34, 160, 'italic');
  });
  put(new THREE.BoxGeometry(1.27, 0.26, 0.02), new THREE.MeshStandardMaterial({ map: plaque, roughness: 0.4, metalness: 0.25 }), HUNG.x, HUNG.y - HUNG.high / 2 - 0.2, WALL + 0.225);

  const motion = moves(), general = put(sculptFigure(nation, 'leader', 0, 'dismounted'), alive(colored(0.6), motion), 2.2, 0, WALL + 1.35);
  general.rotation.y = -0.5; // half turned toward the painting on his right
  general.customDepthMaterial = alive(new THREE.MeshDepthMaterial(), motion); // his shadow moves with him
  const wait = idle(general, motion, camera);
  // Velvet ropes keep the public away.
  const post = turned([[0.01, 0], [0.16, 0], [0.16, 0.03], [0.05, 0.06], [0.025, 0.1], [0.025, 0.86], [0.045, 0.9], [0.05, 0.95], [0.02, 1], [0.01, 1]], 0xd9ab52, { sides: 20, steps: 24 }), posts = [-2.9, -0.9, 1.1];
  for (const x of posts) put(post.clone(), colored(0.28, 0.75), x, 0, WALL + 1.5);
  for (let i = 0; i < 2; i++) { const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(posts[i], 0.86, 0), new THREE.Vector3((posts[i] + posts[i + 1]) / 2, 0.3, 0), new THREE.Vector3(posts[i + 1], 0.86, 0)); put(new THREE.TubeGeometry(curve, 30, 0.026, 10), new THREE.MeshStandardMaterial({ color: 0x7d1420, roughness: 0.8 }), 0, 0, WALL + 1.5); }

  // Warm lamps up by the ceiling, one on the painting and one on the general, and a little light from everywhere.
  const lamp = (from: number[], to: number[], strength: number, angle: number) => {
    const light = new THREE.SpotLight(0xffdcae, strength, 0, angle, 0.7, 2);
    light.position.fromArray(from);
    light.target.position.fromArray(to);
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.01;
    light.shadow.radius = 5;
    scene.add(light, light.target);
  };
  lamp([-1.9, 4.25, 0.5], [HUNG.x, HUNG.y - 0.1, WALL], 95, 0.62);
  lamp([1.2, 4.25, 1], [2.2, 1.1, WALL + 1.2], 85, 0.4);
  scene.add(new THREE.HemisphereLight(0xffe6c4, 0x5a3420, 0.75));
  const glow = new THREE.PointLight(0xffc890, 7, 9);
  glow.position.set(0.5, 2.6, 2.6);
  scene.add(glow);

  // Dragging walks you around the picture, the wheel brings you closer, and the view leans a little with the mouse.
  const hands = new AbortController(), wish = { around: -0.12, up: 0.02, near: 1 }, now = { around: -0.5, up: 0.12, near: 1.25 }, lean = { x: 0, y: 0 };
  const listen = <K extends keyof HTMLElementEventMap>(kind: K, then: (event: HTMLElementEventMap[K]) => void) => canvas.addEventListener(kind, then as EventListener, { signal: hands.signal, passive: false });
  listen('pointerdown', (event) => { canvas.setPointerCapture(event.pointerId); });
  listen('pointermove', (event) => {
    lean.x = event.clientX / innerWidth - 0.5; lean.y = event.clientY / innerHeight - 0.5;
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    wish.around = THREE.MathUtils.clamp(wish.around - event.movementX * 0.003, -1.05, 0.95);
    wish.up = THREE.MathUtils.clamp(wish.up + event.movementY * 0.002, -0.2, 0.36);
  });
  listen('wheel', (event) => { event.preventDefault(); wish.near = THREE.MathUtils.clamp(wish.near * Math.exp(event.deltaY * 0.001), 0.28, 1.25); });

  const target = new THREE.Vector3();
  let before = performance.now();
  renderer.setAnimationLoop((time) => {
    const dt = Math.min(0.1, Math.max(0, time - before) / 1000), ease = 1 - Math.exp(-dt * 3.2);
    before = time;
    wait(dt);
    for (const key of ['around', 'up', 'near'] as const) now[key] += (wish[key] - now[key]) * ease;
    const { clientWidth: w, clientHeight: h } = canvas;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || camera.aspect !== w / h) {
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    const close = THREE.MathUtils.clamp((1 - now.near) / 0.72, 0, 1), far = 5.9 * now.near * Math.max(1, 1.6 / camera.aspect), around = now.around + lean.x * 0.12, up = now.up - lean.y * 0.06;
    target.set(THREE.MathUtils.lerp(0.35, HUNG.x, close), THREE.MathUtils.lerp(1.78, HUNG.y, close), WALL);
    camera.position.set(THREE.MathUtils.clamp(target.x + Math.sin(around) * far, -5.6, 5.6), THREE.MathUtils.clamp(target.y + Math.sin(up) * far, 0.4, 4.1), WALL + Math.cos(around) * far);
    camera.lookAt(target);
    renderer.render(scene, camera);
  });

  return () => {
    general.customDepthMaterial?.dispose();
    hands.abort();
    renderer.setAnimationLoop(null);
    scene.traverse((thing) => { if (thing instanceof THREE.Mesh) { thing.geometry.dispose(); const { map, bumpMap } = thing.material; map?.dispose(); bumpMap?.dispose(); thing.material.dispose(); } });
    renderer.dispose();
    renderer.forceContextLoss(); // browsers allow only a few at once
    canvas.replaceWith(canvas.cloneNode()); // and a canvas that lost its context can't get another
  };
}
