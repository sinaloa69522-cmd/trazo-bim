// Entorno de la vista 3D realista: cielo, mapa de entorno para reflejos, pasto, pavimento y árboles.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const SKY = { top: new THREE.Color(0x3f7fd0), horizon: new THREE.Color(0xd3e2f0), ground: new THREE.Color(0x6f7458) };

/** Cúpula de cielo degradado (azul arriba, bruma en el horizonte); siempre detrás de todo. */
export function skyDome() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: SKY.top }, horizon: { value: SKY.horizon }, ground: { value: SKY.ground } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vDir;
      float hh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p) { float a = 0.5, r = 0.0; for (int i = 0; i < 5; i++) { r += a * vn(p); p *= 2.03; a *= 0.5; } return r; }
      void main() {
        vec3 d = normalize(vDir); float h = d.y;
        vec3 c = h > 0.0 ? mix(horizon, top, pow(min(1.0, h * 2.5), 0.55)) : mix(horizon, ground, min(1.0, -h * 6.0));
        if (h > 0.0) {
          vec2 uv = d.xz / (h + 0.12) * 0.9;
          float n = fbm(uv + vec2(3.1, 1.7)), k = smoothstep(0.44, 0.68, n) * smoothstep(0.0, 0.07, h);
          c = mix(c, vec3(0.93, 0.94, 0.96) * (0.82 + 0.25 * fbm(uv * 2.7)), k * 0.85);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), m);
  s.frustumCulled = false; s.renderOrder = -1;
  return s;
}

/** Mapa de entorno (cielo, sol y suelo) para que vidrios, metales y techos reflejen algo creíble. */
export function skyEnvironment(ren: THREE.WebGLRenderer) {
  const sc = new THREE.Scene(), dome = skyDome();
  dome.scale.setScalar(50);
  sc.add(dome);
  const sun = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(12, 11, 9) }));
  sun.position.set(24, 32, 16);
  sc.add(sun);
  const pm = new THREE.PMREMGenerator(ren), rt = pm.fromScene(sc, 0.02);
  pm.dispose();
  return rt.texture;
}

const hh = (x: number, y: number) => {
  let px = (x * 123.34) % 1, py = (y * 456.21) % 1;
  if (px < 0) px += 1; if (py < 0) py += 1;
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d; py += d;
  const v = (px * py) % 1; return v < 0 ? v + 1 : v;
};
function vn(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hh(ix, iy), b = hh(ix + 1, iy), c = hh(ix, iy + 1), d = hh(ix + 1, iy + 1);
  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
}
/** Ruido fractal 0..1 (el mismo del cielo en el sombreador). */
export function fbm(x: number, y: number, oct = 5) {
  let a = 0.5, r = 0;
  for (let i = 0; i < oct; i++) { r += a * vn(x, y); x *= 2.03; y *= 2.03; a *= 0.5; }
  return r;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Color del cielo (lineal) en la dirección d, con nubes: lo usa el render por trazado de rayos. */
export function skyColor(d: THREE.Vector3, out: THREE.Color, groundDim = 0.6) {
  const h = d.y;
  if (h >= 0) out.lerpColors(SKY.horizon, SKY.top, Math.pow(Math.min(1, h * 2.5), 0.55));
  else return out.copy(SKY.horizon).lerp(SKY.ground.clone().multiplyScalar(groundDim), Math.min(1, -h * 6));
  const ux = (d.x / (h + 0.12)) * 0.9, uy = (d.z / (h + 0.12)) * 0.9;
  const k = smooth(0.44, 0.68, fbm(ux + 3.1, uy + 1.7)) * smooth(0, 0.07, h);
  if (k > 0) { const v = 0.82 + 0.25 * fbm(ux * 2.7, uy * 2.7); out.lerp(new THREE.Color(0.93 * v, 0.94 * v, 0.96 * v), k * 0.85); }
  return out;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Lienzo de pasto: manchas de verdes y miles de briznas en varios tonos. Se repite cada 3 m. */
function grassCanvas() {
  const N = 512, cv = document.createElement("canvas"), R = rng(7);
  cv.width = cv.height = N;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#5d7a37"; g.fillRect(0, 0, N, N);
  const wrap = (f: (dx: number, dy: number) => void) => { for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) f(dx, dy); };
  for (let i = 0; i < 420; i++) {
    const x = R() * N, y = R() * N, r = 8 + R() * 40, l = 24 + R() * 16, hue = 72 + R() * 26;
    g.fillStyle = `hsla(${hue},${30 + R() * 20}%,${l}%,0.16)`;
    wrap((dx, dy) => { g.beginPath(); g.arc(x + dx, y + dy, r, 0, 7); g.fill(); });
  }
  // briznas: trazos cortos casi verticales en verdes y paja
  g.lineCap = "round";
  for (let i = 0; i < 26000; i++) {
    const x = R() * N, y = R() * N, len = 3 + R() * 7, ang = -Math.PI / 2 + (R() - 0.5) * 1.1;
    const hue = 70 + R() * 32, sat = 28 + R() * 32, l = R() < 0.12 ? 52 + R() * 14 : 18 + R() * 26;
    g.strokeStyle = `hsla(${hue},${sat}%,${l}%,${0.35 + R() * 0.4})`;
    g.lineWidth = 0.7 + R() * 0.9;
    const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
    g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
    if (x < 12 || y < 12 || x > N - 12 || y > N - 12) wrap((dx, dy) => { if (dx || dy) { g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(ex + dx, ey + dy); g.stroke(); } });
  }
  return cv;
}

/** Lienzo de concreto con juntas cada 1,5 m (el módulo es de 3 m). */
function pavingCanvas() {
  const N = 256, cv = document.createElement("canvas"), R = rng(11);
  cv.width = cv.height = N;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#b9b4aa"; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 3000; i++) {
    const v = 150 + R() * 70;
    g.fillStyle = `rgba(${v},${v - 4},${v - 10},0.25)`;
    g.fillRect(R() * N, R() * N, 1 + R() * 2, 1 + R() * 2);
  }
  g.strokeStyle = "rgba(80,76,70,0.55)"; g.lineWidth = 2;
  for (const p of [0, N / 2]) { g.beginPath(); g.moveTo(p + 1, 0); g.lineTo(p + 1, N); g.moveTo(0, p + 1); g.lineTo(N, p + 1); g.stroke(); }
  return cv;
}

/** Material hecho para una sola reconstrucción: el visor lo libera al rehacer la escena. */
const temp = (m: THREE.MeshStandardMaterial) => { m.userData.temp = true; return m; };

const texCache = new Map<string, THREE.CanvasTexture>();
function tex(key: string, make: () => HTMLCanvasElement, ren: THREE.WebGLRenderer) {
  let t = texCache.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(make());
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ren.capabilities.getMaxAnisotropy();
    texCache.set(key, t);
  }
  return t;
}

/**
 * Altura del terreno natural lejos de la casa: lomas suaves que crecen a partir de `clear` metros
 * del centro (cx, cz) para que el horizonte no sea una raya recta. Dentro de `clear` es plano.
 */
export function hillHeight(x: number, z: number, cx: number, cz: number, clear: number) {
  const d = Math.hypot(x - cx, z - cz);
  if (d <= clear) return 0;
  const k = smooth(clear, clear + 45, d);
  return k * ((fbm(x / 55 + 7.3, z / 55 + 2.1, 4) - 0.35) * 9 + smooth(clear + 40, clear + 220, d) * 6);
}

/** Variación grande del pasto (zonas más verdes, más secas o más oscuras) en colores de vértice. */
export function tintGround(g: THREE.BufferGeometry) {
  const p = g.attributes.position as THREE.BufferAttribute, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const n = fbm(x / 14 + 11, z / 14 + 5, 4), dry = smooth(0.55, 0.75, fbm(x / 31 + 2, z / 31 + 9, 3));
    const v = 0.78 + n * 0.45;
    col[i * 3] = v * (1 + dry * 0.22); col[i * 3 + 1] = v * (1 + dry * 0.08); col[i * 3 + 2] = v * (1 - dry * 0.1);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
}

/** Material del pasto (textura de briznas con relieve y colores de vértice). */
export function grassMaterial(ren: THREE.WebGLRenderer, repeat: number) {
  const t = tex("grass", grassCanvas, ren).clone();
  t.needsUpdate = true;
  t.repeat.set(repeat, repeat);
  return temp(new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 1.2, roughness: 1, color: 0xc4cba8, vertexColors: true }));
}

/** Pasto grande centrado en (cx, cz), plano junto a la casa y con lomas suaves a lo lejos. */
export function grass(ren: THREE.WebGLRenderer, cx: number, cz: number, y: number, size: number, clear = Infinity) {
  const seg = Math.min(200, Math.ceil(size / 3));
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  geo.translate(cx, y, cz);
  const p = geo.attributes.position as THREE.BufferAttribute;
  if (clear < Infinity) for (let i = 0; i < p.count; i++) p.setY(i, y + hillHeight(p.getX(i), p.getZ(i), cx, cz, clear));
  geo.computeVertexNormals();
  tintGround(geo);
  const m = new THREE.Mesh(geo, grassMaterial(ren, size / 3));
  m.receiveShadow = true;
  return m;
}

/** Material de pavimento (banqueta alrededor de la casa), UV en metros desde el origen. */
export function pavingMaterial(ren: THREE.WebGLRenderer, w: number, d: number) {
  const t = tex("paving", pavingCanvas, ren).clone();
  t.needsUpdate = true;
  t.repeat.set(w / 3, d / 3);
  return temp(new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }));
}

// ——— vegetación: follaje de tarjetas con hojas recortadas (como en los renders de arquitectura) ———

/** Lienzo de un manojo de hojas con fondo transparente; `needles` dibuja ramitas de pino. */
function foliageCanvas(needles: boolean) {
  const N = 256, cv = document.createElement("canvas"), R = rng(needles ? 23 : 19);
  cv.width = cv.height = N;
  const g = cv.getContext("2d")!;
  const gauss = () => (R() + R() + R() - 1.5) / 1.5;
  if (needles) {
    for (let b = 0; b < 9; b++) {
      const x0 = N / 2 + gauss() * 40, y0 = N - 10 - R() * 40, ang = -Math.PI / 2 + gauss() * 0.9, L = 120 + R() * 90;
      for (let t = 0; t < 1; t += 0.012) {
        const x = x0 + Math.cos(ang) * L * t, y = y0 + Math.sin(ang) * L * t, nl = 16 * (1 - t * 0.6);
        for (const s of [-1, 1]) {
          const a = ang + s * (0.9 + R() * 0.3);
          g.strokeStyle = `hsl(${105 + R() * 25},${30 + R() * 20}%,${20 + R() * 18}%)`;
          g.lineWidth = 1.4;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * nl, y + Math.sin(a) * nl); g.stroke();
        }
      }
    }
  } else {
    for (let i = 0; i < 700; i++) {
      const r = Math.pow(R(), 0.7) * N * 0.42, a = R() * Math.PI * 2, x = N / 2 + Math.cos(a) * r, y = N / 2 + Math.sin(a) * r;
      const len = 9 + R() * 11, rot = R() * Math.PI, l = 21 + R() * 26 + (y < N / 2 ? 7 : 0);
      g.save(); g.translate(x, y); g.rotate(rot);
      g.fillStyle = `hsl(${78 + R() * 34},${34 + R() * 26}%,${l}%)`;
      g.beginPath(); g.ellipse(0, 0, len, len * 0.42, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `hsla(${80 + R() * 20},30%,${l + 12}%,0.5)`; g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(-len * 0.9, 0); g.lineTo(len * 0.9, 0); g.stroke();
      g.restore();
    }
  }
  return cv;
}

/** Corteza: vetas verticales cafés y grises. */
function barkCanvas() {
  const W = 128, H = 256, cv = document.createElement("canvas"), R = rng(31);
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#57473a"; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    const x = R() * W, y = R() * H, l = 18 + R() * 30;
    g.fillStyle = `hsla(${22 + R() * 14},${12 + R() * 14}%,${l}%,0.5)`;
    g.fillRect(x, y, 1 + R() * 3, 8 + R() * 40);
  }
  return cv;
}

/** Mata de pasto: briznas curvas que salen de abajo, fondo transparente. */
function tuftCanvas() {
  const N = 256, cv = document.createElement("canvas"), R = rng(41);
  cv.width = cv.height = N;
  const g = cv.getContext("2d")!;
  for (let i = 0; i < 170; i++) {
    const x0 = N / 2 + (R() + R() - 1) * N * 0.4, h = N * (0.35 + R() * 0.6), lean = (R() - 0.5) * N * 0.35, w = 2 + R() * 2.5;
    const tx = x0 + lean, ty = N - h, mx = x0 + lean * 0.3, my = N - h * 0.55;
    const grad = g.createLinearGradient(0, N, 0, ty);
    const hue = 72 + R() * 30, l = 24 + R() * 18;
    grad.addColorStop(0, `hsl(${hue},${35 + R() * 20}%,${l * 0.8}%)`);
    grad.addColorStop(1, `hsl(${hue - (R() < 0.15 ? 25 : 0)},${30 + R() * 25}%,${l + 10}%)`);
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(x0 - w, N); g.quadraticCurveTo(mx - w * 0.5, my, tx, ty); g.quadraticCurveTo(mx + w * 0.5, my, x0 + w, N); g.closePath(); g.fill();
  }
  return cv;
}

/** Mantillo (corteza triturada) para las jardineras. */
function mulchCanvas() {
  const N = 256, cv = document.createElement("canvas"), R = rng(43);
  cv.width = cv.height = N;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#3d2a1d"; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 2600; i++) {
    g.save(); g.translate(R() * N, R() * N); g.rotate(R() * Math.PI);
    g.fillStyle = `hsl(${18 + R() * 14},${30 + R() * 25}%,${12 + R() * 22}%)`;
    g.fillRect(-3 - R() * 4, -1 - R(), 6 + R() * 8, 2 + R() * 2);
    g.restore();
  }
  return cv;
}

let foliage: { leaf: THREE.MeshStandardMaterial[]; pine: THREE.MeshStandardMaterial; bush: THREE.MeshStandardMaterial; bark: THREE.MeshStandardMaterial; tuft: THREE.MeshStandardMaterial; mulch: THREE.MeshStandardMaterial } | null = null;
function plantMats() {
  if (foliage) return foliage;
  const mk = (cv: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const leafT = mk(foliageCanvas(false)), pineT = mk(foliageCanvas(true)), barkT = mk(barkCanvas());
  barkT.wrapS = barkT.wrapT = THREE.RepeatWrapping;
  const mulchT = mk(mulchCanvas()); mulchT.wrapS = mulchT.wrapT = THREE.RepeatWrapping;
  const leafMat = (color: number, t = leafT) => new THREE.MeshStandardMaterial({ map: t, color, alphaTest: 0.5, roughness: 0.85, vertexColors: true });
  foliage = {
    leaf: [0xffffff, 0xe9f2c6, 0xd2dcb8, 0xf4e6b4].map((c) => leafMat(c)),
    pine: leafMat(0xd8e2d0, pineT),
    bush: leafMat(0xc4d4a8),
    bark: new THREE.MeshStandardMaterial({ map: barkT, roughness: 1 }),
    tuft: new THREE.MeshStandardMaterial({ map: mk(tuftCanvas()), color: 0xc4cba8, alphaTest: 0.45, roughness: 0.95, vertexColors: true }),
    mulch: new THREE.MeshStandardMaterial({ map: mulchT, roughness: 1 }),
  };
  return foliage;
}

/**
 * Tarjetas de follaje dentro de un elipsoide: cada una es un cuadro con un manojo de hojas,
 * orientado al azar. La normal apunta hacia fuera de la copa, así se ilumina como un volumen.
 */
type Cards = { pos: number[]; nor: number[]; uv: number[]; col: number[] };
const newCards = (): Cards => ({ pos: [], nor: [], uv: [], col: [] });
function cards(out: Cards, R: () => number, c: THREE.Vector3, rx: number, ry: number, rz: number, n: number, size: number, droop = 0) {
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), nn = new THREE.Vector3();
  const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, -0.5, 0, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
  for (let i = 0; i < n; i++) {
    // más tarjetas cerca de la superficie de la copa
    const u = R() * 2 - 1, a = R() * Math.PI * 2, r = 0.45 + 0.55 * Math.cbrt(R()), sq = Math.sqrt(1 - u * u);
    const p = new THREE.Vector3(c.x + Math.cos(a) * sq * r * rx, c.y + u * r * ry, c.z + Math.sin(a) * sq * r * rz);
    e.set((R() - 0.5) * Math.PI - droop, R() * Math.PI * 2, (R() - 0.5) * Math.PI);
    q.setFromEuler(e);
    const s = size * (0.7 + R() * 0.6);
    // cada manojo con su tono, y más oscuro hacia el interior de la copa (ahí llega menos luz)
    const shadeIn = 0.55 + 0.45 * r, tone = (0.82 + R() * 0.36) * shadeIn, warm = (R() - 0.5) * 0.16;
    for (const [x, y, tu, tv] of corners) {
      v.set(x * s, y * s, 0).applyQuaternion(q).add(p);
      nn.set((v.x - c.x) / rx, (v.y - c.y) / ry + 0.35, (v.z - c.z) / rz).normalize();
      out.pos.push(v.x, v.y, v.z); out.nor.push(nn.x, nn.y, nn.z); out.uv.push(tu, tv); out.col.push(tone * (1 + warm), tone, tone * (1 - warm));
    }
  }
}
/**
 * Duplica cada triángulo con el orden invertido: así las dos caras de una tarjeta conservan la
 * normal "hacia fuera" (con DoubleSide la cara de atrás la invierte y se ve negra).
 */
function twoFaced(o: Cards) {
  const n = o.pos.length / 3;
  for (let i = 0; i < n; i += 3) for (const k of [0, 2, 1]) {
    const j = i + k;
    o.pos.push(o.pos[j * 3], o.pos[j * 3 + 1], o.pos[j * 3 + 2]);
    o.nor.push(o.nor[j * 3], o.nor[j * 3 + 1], o.nor[j * 3 + 2]);
    o.uv.push(o.uv[j * 2], o.uv[j * 2 + 1]);
    o.col.push(o.col[j * 3], o.col[j * 3 + 1], o.col[j * 3 + 2]);
  }
  return o;
}
function cardGeo(o: Cards) {
  twoFaced(o);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(o.pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(o.nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(o.uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(o.col, 3));
  return g;
}

/** Tronco cónico de (x0,y0,z0) a (x1,y1,z1), sin tapas, sin índice (para juntarlo con las ramas). */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  const L = a.distanceTo(b), g = new THREE.CylinderGeometry(r1, r0, L, 7, 1, true).toNonIndexed();
  g.translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate(a.x, a.y, a.z);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * L / 2);
  return g;
}

function woody(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** Árbol: frondoso de copa redonda o, uno de cada cuatro, pino; h: altura total. */
export function tree(x: number, z: number, y: number, h: number, seed: number, detail = 1) {
  const R = rng(seed), g = new THREE.Group(), M = plantMats();
  const pine = R() < 0.25, o = newCards();
  const O = new THREE.Vector3(0, 0, 0), wood: THREE.BufferGeometry[] = [];
  if (pine) {
    const H = h * 1.15, base = H * 0.12;
    wood.push(limb(O, new THREE.Vector3(0, H * 0.95, 0), h * 0.035, h * 0.008));
    const tiers = 7;
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers, cy = base + t * (H - base) + (H - base) / tiers / 2, rr = (1 - t) * h * 0.24 + h * 0.03;
      cards(o, R, new THREE.Vector3(0, cy, 0), rr, (H - base) / tiers * 0.75, rr, Math.round((26 - k * 2) * detail), h * 0.16, 0.5);
    }
  } else {
    const th = h * 0.36, cr = h * 0.3, top = new THREE.Vector3((R() - 0.5) * 0.3, th + cr * 0.9, (R() - 0.5) * 0.3);
    wood.push(limb(O, top, h * 0.03, h * 0.012));
    const lobes = 5 + Math.floor(R() * 3);
    // copa irregular: varias masas de hojas alrededor del centro, cada una con su rama
    for (let i = 0; i < lobes; i++) {
      const a = (i / lobes) * Math.PI * 2 + R() * 0.8, d = i === 0 ? 0 : cr * (0.45 + R() * 0.3);
      const c = new THREE.Vector3(Math.cos(a) * d, th + cr * (i === 0 ? 1.15 : 0.6 + R() * 0.7), Math.sin(a) * d);
      const r = cr * (i === 0 ? 0.75 : 0.5 + R() * 0.2);
      if (i) wood.push(limb(new THREE.Vector3(0, th + R() * cr * 0.4, 0), c.clone().multiplyScalar(0.85), h * 0.014, h * 0.005));
      cards(o, R, c, r, r * 0.85, r, Math.round((i === 0 ? 85 : 55) * detail), cr * 0.42);
    }
  }
  const trunk = new THREE.Mesh(woody(wood), M.bark);
  trunk.castShadow = true;
  g.add(trunk);
  const leaves = new THREE.Mesh(cardGeo(o), pine ? M.pine : M.leaf[Math.floor(R() * M.leaf.length)]);
  leaves.castShadow = leaves.receiveShadow = true;
  leaves.rotation.y = R() * Math.PI * 2;
  g.add(leaves);
  g.position.set(x, y, z);
  return g;
}

/** Arbusto redondeado de radio s apoyado en (x, y, z). */
export function bush(x: number, z: number, y: number, s: number, seed: number) {
  const R = rng(seed), o = newCards();
  cards(o, R, new THREE.Vector3(0, s * 0.62, 0), s, s * 0.68, s, 34, s * 0.75);
  const m = new THREE.Mesh(cardGeo(o), plantMats().bush);
  m.castShadow = m.receiveShadow = true;
  m.position.set(x, y, z);
  return m;
}

/**
 * Árboles alrededor del rectángulo [x0,x1]×[z0,z1] (planta con su margen), a unos metros de él.
 * El frente que mira la cámara inicial (lados +x y +z) queda despejado salvo las esquinas lejanas.
 */
export function treeSpots(x0: number, z0: number, x1: number, z1: number) {
  const R = rng(Math.round((x1 - x0) * 31 + (z1 - z0) * 17)), out: { x: number; z: number; h: number }[] = [];
  const off = () => 3 + R() * 3, h = () => 6 + R() * 3.5;
  const along = (a: number, b: number, at: (t: number) => void) => {
    const n = Math.max(1, Math.round((b - a) / 7));
    for (let i = 0; i < n; i++) at(a + ((i + 0.5) / n) * (b - a) + (R() - 0.5) * 2);
  };
  along(x0 - 2, x1 + 2, (x) => out.push({ x, z: z0 - off(), h: h() })); // fondo
  along(z0 - 2, z1 + 2, (z) => out.push({ x: x0 - off(), z, h: h() })); // costado izquierdo
  out.push({ x: x1 + off() + 2, z: z0 - off(), h: h() }, { x: x0 - off(), z: z1 + off() + 2, h: h() });
  return out;
}

/** Arbustos en las cuatro esquinas, justo fuera del rectángulo (no tapan puertas ni ventanas). */
export function bushSpots(x0: number, z0: number, x1: number, z1: number) {
  const R = rng(5), out: { x: number; z: number; s: number }[] = [];
  for (const [cx, cz, sx, sz] of [[x0, z0, -1, -1], [x1, z0, 1, -1], [x0, z1, -1, 1], [x1, z1, 1, 1]]) {
    out.push({ x: cx + sx * 0.55, z: cz + sz * 0.55, s: 0.55 + R() * 0.2 });
    out.push({ x: cx - sx * 0.6, z: cz + sz * 0.6, s: 0.4 + R() * 0.15 });
    out.push({ x: cx + sx * 0.6, z: cz - sz * 0.6, s: 0.4 + R() * 0.15 });
  }
  return out;
}

/** Arboleda lejana en anillo alrededor de (cx, cz), desde `r0` metros: da un horizonte natural. */
export function farTreeSpots(cx: number, cz: number, r0: number) {
  const R = rng(97), out: { x: number; z: number; h: number }[] = [];
  for (let i = 0; i < 70; i++) {
    const a = R() * Math.PI * 2, r = r0 + Math.pow(R(), 1.5) * r0 * 1.4;
    out.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, h: 7 + R() * 6 });
  }
  return out;
}

/** Jardineras de mantillo en las esquinas de la casa, bajo los arbustos. */
export function bedSpots(x0: number, z0: number, x1: number, z1: number) {
  return [[x0, z0, -1, -1], [x1, z0, 1, -1], [x0, z1, -1, 1], [x1, z1, 1, 1]].map(([cx, cz, sx, sz]) => ({ x: cx + sx * 0.25, z: cz + sz * 0.25, r: 1.35 }));
}
export function mulchBed(x: number, z: number, y: number, r: number) {
  const g = new THREE.CircleGeometry(r, 28);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 1; i < p.count; i++) { const k = 0.88 + 0.12 * fbm(p.getX(i) * 1.7 + x, p.getZ(i) * 1.7 + z, 2) * 2; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 1.2, p.getZ(i) / 1.2);
  const m = new THREE.Mesh(g, plantMats().mulch);
  m.position.set(x, y, z);
  m.receiveShadow = true;
  return m;
}

/**
 * Matas de pasto en 3D alrededor de la casa: tarjetas cruzadas con briznas, densas cerca y
 * cada vez más ralas hasta `radius`. `skip` descarta puntos (banqueta, jardineras);
 * `at` da la altura del suelo.
 */
export function grassTufts(cx: number, cz: number, radius: number, skip: (x: number, z: number) => boolean, at: (x: number, z: number) => number) {
  const R = rng(61), pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  const n = Math.round(radius * radius * 14);
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * radius, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (R() > 1.15 - d / radius || skip(x, z)) continue; // menos matas en la orilla, se funden con la textura
    const y = at(x, z), w = 0.28 + R() * 0.22, h = 0.12 + R() * 0.16, rot = R() * Math.PI;
    const nz = fbm(x / 14 + 11, z / 14 + 5, 4), dry = smooth(0.55, 0.75, fbm(x / 31 + 2, z / 31 + 9, 3)), v = (0.78 + nz * 0.45) * (0.85 + R() * 0.3);
    for (const r of [rot, rot + Math.PI / 2]) {
      const dx = Math.cos(r) * w / 2, dz = Math.sin(r) * w / 2;
      const q = [[x - dx, y - 0.02, z - dz, 0, 0], [x + dx, y - 0.02, z + dz, 1, 0], [x + dx, y + h, z + dz, 1, 1], [x - dx, y - 0.02, z - dz, 0, 0], [x + dx, y + h, z + dz, 1, 1], [x - dx, y + h, z - dz, 0, 1]];
      for (const [px, py, pz, u, t] of q) {
        pos.push(px, py, pz); nor.push(0, 1, 0); uv.push(u, t);
        col.push(v * (1 + dry * 0.22), v * (1 + dry * 0.08), v * (1 - dry * 0.1));
      }
    }
  }
  const g = cardGeo({ pos, nor, uv, col });
  const m = new THREE.Mesh(g, plantMats().tuft);
  m.receiveShadow = true;
  return m;
}

let grain: THREE.CanvasTexture | null = null;
/** Veta de madera en grises (se multiplica por el color de la puerta). */
export function woodGrain() {
  if (grain) return grain;
  const W = 128, H = 512, cv = document.createElement("canvas"), R = rng(71);
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#e6e6e6"; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) {
    let x = R() * W; const v = 150 + R() * 100;
    g.strokeStyle = `rgba(${v},${v},${v},${0.25 + R() * 0.4})`; g.lineWidth = 0.6 + R() * 2.2;
    g.beginPath(); g.moveTo(x, 0);
    for (let y = 0; y <= H; y += 16) { x += (R() - 0.5) * 2.4; g.lineTo(x, y); }
    g.stroke();
  }
  grain = new THREE.CanvasTexture(cv);
  grain.colorSpace = THREE.SRGBColorSpace;
  return grain;
}
