import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { furnitureSolids, furnitureToPlan } from "../core/furniture";
import { discOfSystem, mepDef, systemDef } from "../core/mep";
import { topAt, wallTop } from "../core/roofClip";
import { isExterior } from "../core/permit";
import { bounds, dir, endExt, loc, parapet, pieces, roofAlongX, roofGeom, solidPts, wallEnds, type P3, type Pt, type RoofGeom } from "../core/geometry";
import { stairGeom } from "../core/stairs";
import type { Level, Opening, Roof, Wall } from "../core/model";
import { openingStyle } from "../core/openingStyles";
import { dormerGeom } from "../core/dormers";
import { finish, gableWall, outward, roofFinish, ROOFINGS, wallFinish, type Finish } from "../core/finishes";
import { finishNormal, finishTile, shade } from "./finishTextures";
import { framing, MEMBER_COLOR, type Member } from "../core/framing";
import { foundation, gradeLevel, rimBottom } from "../core/foundation";
import { deckBoxes, type Box } from "../core/decks";
import type { Editor } from "./Editor";
import { bedSpots, grassTufts, mulchBed, bush, bushSpots, farTreeSpots, grass, hillHeight, pavingMaterial, SKY, skyColor, skyDome, skyEnvironment, tintGround, tree, treeSpots } from "./scenery";
import { IN } from "../core/units";
import { sunVector } from "../core/sun";
import { retainingWalls, terrainModel, type TerrainModel } from "../core/terrain";
import { traceScene } from "./traceScene";
import { woodGrain } from "./scenery";
import { BODY, collide, EYE, floorAt, walkStart } from "./walk";

/** Block de concreto (CMU) de la cimentación: piezas de 16" × 8" a hueso. */
const CMU: Finish = { id: "cmu-foundation", name: "Block de concreto", en: "CMU", color: "#a9a69e", style: "brick", row: 8 * IN, len: 16 * IN, bond: true, vary: 0.05 };

/** Muro o pilar de block (no de concreto) de la cimentación. */
const isCmu = (m: Member) => (m.kind === "foundation" || m.kind === "pier") && !/CONC/.test(m.size);

/** Caras (hacia fuera) de una pieza recta como prisma: la base en planta entre sus dos alturas. */
function memberFaces(m: Member): P3[][] {
  const vertical = Math.abs(m.b.z - m.a.z) > 1e-6;
  let base: Pt[], z0: number, z1: number;
  if (vertical) {
    const al = m.along ?? { x: 1, y: 0 }, n = { x: -al.y, y: al.x }, hw = m.w / 2, hh = m.h / 2;
    base = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: m.a.x + al.x * hw * i + n.x * hh * j, y: m.a.y + al.y * hw * i + n.y * hh * j }));
    z0 = Math.min(m.a.z, m.b.z); z1 = Math.max(m.a.z, m.b.z);
  } else {
    const L = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) || 1, nx = (-(m.b.y - m.a.y) / L) * (m.w / 2), ny = ((m.b.x - m.a.x) / L) * (m.w / 2);
    base = [{ x: m.a.x + nx, y: m.a.y + ny }, { x: m.b.x + nx, y: m.b.y + ny }, { x: m.b.x - nx, y: m.b.y - ny }, { x: m.a.x - nx, y: m.a.y - ny }];
    z0 = m.a.z - m.h / 2; z1 = m.a.z + m.h / 2;
  }
  const out: P3[][] = base.map((a, i) => { const b = base[(i + 1) % 4]; return [{ ...a, z: z0 }, { ...b, z: z0 }, { ...b, z: z1 }, { ...a, z: z1 }]; });
  out.push(base.map((q) => ({ ...q, z: z1 })), [...base].reverse().map((q) => ({ ...q, z: z0 })));
  return out;
}

/** Modelo 3D generado a partir de la planta. Se reconstruye en cada cambio. */
export class Viewer3D {
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  private ren: THREE.WebGLRenderer;
  private ctl: OrbitControls;
  private sun = new THREE.DirectionalLight(0xffffff, 0.7);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x8a8576, 0.75 * Math.PI);
  private group = new THREE.Group();
  /** Vista realista: cielo, sol cálido, reflejos, pasto y árboles. Si no, la vista de modelo de siempre. */
  private realistic = true;
  private sky = skyDome();
  private env?: THREE.Texture;
  /** Render fotorrealista por trazado de rayos (three-gpu-pathtracer), cargado la primera vez que se usa. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private pt: any = null;
  private rendering = false;
  private ptSky: THREE.Texture | null = null;
  private saved: { bg: THREE.Scene["background"]; env: THREE.Scene["environment"]; fog: THREE.Scene["fog"] } | null = null;
  /** Muestras acumuladas del render (null al salir de él). */
  onRender?: (samples: number | null) => void;
  private dirty = true;
  private raf = 0;
  private timer = 0;
  private unsub: () => void;
  private ro: ResizeObserver;
  private mat = {
    wall: new THREE.MeshStandardMaterial({ color: 0xece9e2, roughness: 0.92 }),
    sel: new THREE.MeshStandardMaterial({ color: 0x6e9cff, roughness: 0.6 }),
    floor: new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 1 }),
    door: new THREE.MeshStandardMaterial({ color: 0x9a6640, roughness: 0.7 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8fc5e8, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.1 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x40464a, roughness: 0.5 }),
    slab: new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.95 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xa4553a, roughness: 0.85, side: THREE.DoubleSide }),
    roofSel: new THREE.MeshStandardMaterial({ color: 0x6e9cff, roughness: 0.6, side: THREE.DoubleSide }),
    gable: new THREE.MeshStandardMaterial({ color: 0xece9e2, roughness: 0.92, side: THREE.DoubleSide, shadowSide: THREE.FrontSide }),
    stair: new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.9 }),
    furn: new THREE.MeshStandardMaterial({ color: 0xc7b299, roughness: 0.85 }),
    /** Azotea sin material elegido: impermeabilizante elastomérico rojo óxido */
    azotea: new THREE.MeshStandardMaterial({ color: 0xa65a42, roughness: 0.85, side: THREE.DoubleSide, shadowSide: THREE.FrontSide }),
    /** Remate del pretil y gárgolas: concreto */
    coping: new THREE.MeshStandardMaterial({ color: 0xb9b5ad, roughness: 0.9 }),
    edge: new THREE.LineBasicMaterial({ color: 0x2b3330, transparent: true, opacity: 0.55 }),
    /** Fascia y plafón del alero: madera pintada de blanco */
    trim: new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.6, side: THREE.DoubleSide }),
    soffit: new THREE.MeshStandardMaterial({ color: 0xe4dfd5, roughness: 0.9, side: THREE.DoubleSide }),
    /** Canalón y bajadas de aluminio color bronce */
    gutter: new THREE.MeshStandardMaterial({ color: 0x6a5e52, roughness: 0.4, metalness: 0.2 }),
    knob: new THREE.MeshStandardMaterial({ color: 0xc9b98c, roughness: 0.3, metalness: 1 }),
    blind: new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.95 }),
    doorGroove: new THREE.MeshStandardMaterial({ color: 0x4a2f1c, roughness: 0.8 }),
  };

  private mepMats = new Map<string, THREE.Material>();
  private mepMat(color: string, line = false) {
    const k = `${line ? "l" : "m"}${color}`;
    let m = this.mepMats.get(k);
    if (!m) { m = line ? new THREE.LineBasicMaterial({ color }) : new THREE.MeshStandardMaterial({ color, roughness: 0.6 }); this.mepMats.set(k, m); }
    return m;
  }

  private finMats = new Map<string, THREE.Material>();
  /** Material con la textura del acabado; las UV de las caras van en metros. */
  private finishMat(f: Finish) {
    let m = this.finMats.get(f.id);
    if (!m) {
      const t = finishTile(f), tex = new THREE.CanvasTexture(t.canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1 / t.tw, 1 / t.th);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const metal = f.style === "seam" || f.style === "corr" || f.style === "panel";
      // las piezas de cubierta tienen relieve: la propia textura hace de mapa de alturas (las juntas oscuras se hunden)
      const roof = ROOFINGS.some((r) => r.id === f.id), relief = f.style !== "membrane";
      // relieve con mapa de normales (lo usan también el render por trazado de rayos)
      const nt = relief ? new THREE.CanvasTexture(finishNormal(f, roof ? 3 : 2.2)) : null;
      if (nt) { nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.repeat.copy(tex.repeat); nt.anisotropy = 4; }
      const vinyl = f.style === "lap" || f.style === "dutch" || f.style === "batten";
      m = new THREE.MeshStandardMaterial({ map: tex, roughness: metal ? 0.45 : vinyl ? 0.62 : 0.9, metalness: metal ? 0.35 : 0, side: THREE.DoubleSide, ...(nt ? { normalMap: nt } : {}) });
      this.finMats.set(f.id, m);
    }
    return m;
  }

  /**
   * Carpintería de un hueco según su tipo: hojas, vidrios, montantes y travesaños.
   * a..b es el vano a lo largo del muro y top la altura del dintel sobre el nivel.
   */
  private carpentry(box: (w: Wall, sa: number, sb: number, z0: number, z1: number, th: number, mat: THREE.Material, edges?: boolean, ext?: undefined, n?: number) => void,
    w: Wall, o: Opening, a: number, b: number, top: number, sel: boolean, out: 1 | -1 = 1) {
    const st = openingStyle(o).id, W = b - a, m = (a + b) / 2, t = w.thick, real = this.realistic && !sel;
    const leafM = sel ? this.mat.sel : this.mat.door, frameM = sel ? this.mat.sel : this.mat.frame, glass = this.mat.glass;
    /** Hoja acristalada: bastidor de ancho fw y vidrio dentro. */
    const glazed = (sa: number, sb: number, z0: number, z1: number, th: number, fw = 0.06, n = 0, fm = frameM) => {
      box(w, sa, sb, z0, z0 + fw, th, fm, false, undefined, n); box(w, sa, sb, z1 - fw, z1, th, fm, false, undefined, n);
      box(w, sa, sa + fw, z0 + fw, z1 - fw, th, fm, false, undefined, n); box(w, sb - fw, sb, z0 + fw, z1 - fw, th, fm, false, undefined, n);
      box(w, sa + fw, sb - fw, z0 + fw, z1 - fw, th * 0.4, glass, false, undefined, n);
    };
    /** Hoja de puerta; en la vista realista con tableros en relieve en las dos caras y manija. */
    const leaf = (sa: number, sb: number, z0 = 0, z1 = top - 0.02, knob = true) => {
      box(w, sa, sb, z0, z1, 0.045, leafM);
      if (!real || sb - sa < 0.3) return;
      const st = Math.min(0.12, (sb - sa) * 0.16), H = z1 - z0, cols = sb - sa > 0.55 ? 2 : 1, cw = (sb - sa - st * (cols + 1)) / cols;
      // tres filas de tableros (alto, mediano y bajo) como en una puerta de seis tableros
      const rows = H > 1.4 ? [[0.62, 0.9], [0.36, 0.58], [0.06, 0.32]] : [[0.1, 0.9]];
      for (const [r0, r1] of rows) for (let c = 0; c < cols; c++) {
        const x0 = sa + st + c * (cw + st);
        // ranura en sombra alrededor y tablero en relieve al centro
        box(w, x0, x0 + cw, z0 + H * r0, z0 + H * r1, 0.053, this.mat.doorGroove, false);
        box(w, x0 + 0.018, x0 + cw - 0.018, z0 + H * r0 + 0.018, z0 + H * r1 - 0.018, 0.071, leafM, false);
      }
      if (knob) {
        const k = o.flip ? sa + 0.07 : sb - 0.07, hz = Math.min(0.95, z0 + H * 0.47);
        box(w, k - 0.03, k + 0.03, hz - 0.03, hz + 0.03, 0.17, this.mat.knob, false);
        box(w, k - 0.025, k + 0.025, hz - 0.07, hz + 0.07, 0.06, this.mat.knob, false);
      }
    };
    if (o.kind === "door") {
      switch (st) {
        case "double": leaf(a + 0.02, m - 0.005, 0, top - 0.02, false); leaf(m + 0.005, b - 0.02); break;
        case "french": glazed(a + 0.02, m - 0.005, 0, top - 0.02, 0.045, 0.1, 0, leafM); glazed(m + 0.005, b - 0.02, 0, top - 0.02, 0.045, 0.1, 0, leafM); break;
        case "entry": {
          const side = Math.min(0.36, W * 0.22);
          glazed(a, a + side, 0, top, 0.06); glazed(b - side, b, 0, top, 0.06);
          leaf(a + side + 0.02, b - side - 0.02);
          break;
        }
        case "slider": glazed(a, m + 0.05, 0, top, 0.05, 0.06, -0.03); glazed(m - 0.05, b, 0, top, 0.05, 0.06, 0.03); break;
        case "bifold": for (let i = 0; i < 4; i++) leaf(a + 0.01 + (i * W) / 4, a + ((i + 1) * W) / 4 - 0.006, 0, top - 0.02, false); break;
        case "dutch": leaf(a + 0.02, b - 0.02, 0, top * 0.5 - 0.008); leaf(a + 0.02, b - 0.02, top * 0.5 + 0.008, top - 0.02, false); break;
        case "barn": {
          const sd = o.flip ? -1 : 1;
          box(w, a - 0.05, b + 0.05, 0.01, top + 0.05, 0.04, leafM, true, undefined, sd * (t / 2 + 0.035));
          box(w, a - 0.1, b + W, top + 0.08, top + 0.12, 0.03, frameM, true, undefined, sd * (t / 2 + 0.02));
          break;
        }
        case "garage": {
          const gm = sel ? this.mat.sel : this.mepMat("#ecebe6"), k = 4, hh = (top - 0.02) / k;
          for (let i = 0; i < k; i++) box(w, a + 0.01, b - 0.01, i * hh + 0.004, (i + 1) * hh - 0.004, 0.05, gm);
          // ventanillas en la sección de arriba
          const n = Math.max(2, Math.round(W / 0.6));
          for (let i = 0; i < n; i++) { const s0 = a + 0.1 + (i * (W - 0.2)) / n; box(w, s0 + 0.04, s0 + (W - 0.2) / n - 0.04, 3 * hh + 0.08, 4 * hh - 0.08, 0.055, glass, false); }
          break;
        }
        default: leaf(a + 0.02, b - 0.02);
      }
      return;
    }
    // ventanas: marco completo, vidrio y montantes o travesaños según el tipo
    const z0 = o.sill, z1 = top, fw = st === "picture" ? 0.07 : 0.05, th = t * 0.6;
    box(w, a, b, z0, z0 + fw, th, frameM, false); box(w, a, b, z1 - fw, z1, th, frameM, false);
    box(w, a, a + fw, z0 + fw, z1 - fw, th, frameM, false); box(w, b - fw, b, z0 + fw, z1 - fw, th, frameM, false);
    if (st === "jalousie") {
      for (let z = z0 + fw; z + 0.09 <= z1 - fw + 1e-6; z += 0.1) box(w, a + fw, b - fw, z, z + 0.09, 0.012, glass, false);
      return;
    }
    box(w, a + fw, b - fw, z0 + fw, z1 - fw, 0.02, glass, false);
    const mid = (z0 + z1) / 2;
    if (real) {
      // persiana de tela por dentro, bajada a distinta altura en cada ventana, y repisa por fuera
      const k = 0.15 + ((o.id * 37 + 11) % 40) / 100;
      box(w, a + fw * 0.6, b - fw * 0.6, z1 - fw - (z1 - z0 - 2 * fw) * k, z1 - fw * 0.6, 0.012, this.mat.blind, false, undefined, -out * (th / 2 + 0.03));
      if (z0 > 0.05) box(w, a - 0.04, b + 0.04, z0 - 0.045, z0, 0.07, this.mat.trim, false, undefined, out * (t / 2 + 0.01));
    }
    if (st === "single-hung" || st === "double-hung") box(w, a + fw, b - fw, mid - 0.025, mid + 0.025, th, frameM, false);
    if (st === "slider" || st === "casement2") box(w, m - 0.025, m + 0.025, z0 + fw, z1 - fw, th, frameM, false);
    if (st === "awning" || st === "hopper" || st === "casement") {
      // bastidor de la hoja dentro del marco
      const i = fw + 0.03;
      box(w, a + i, b - i, z0 + i, z0 + i + 0.03, th * 0.5, frameM, false); box(w, a + i, b - i, z1 - i - 0.03, z1 - i, th * 0.5, frameM, false);
    }
  }

  /** Vista de la estructura: solo las piezas de madera y las zapatas, sobre las losas en transparencia. */
  private buildFraming(polys: (ps: P3[][], mat: THREE.Material) => void) {
    const ghost = new THREE.MeshStandardMaterial({ color: 0xb9b6ae, transparent: true, opacity: 0.25, roughness: 1, depthWrite: false });
    for (const lv of this.ed.project.levels) for (const sl of lv.slabs) {
      if (sl.pts.length < 3) continue;
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(sl.pts.map((p) => new THREE.Vector2(p.x, p.y))), { depth: sl.thick, bevelEnabled: false });
      const mesh = new THREE.Mesh(g, ghost);
      mesh.rotation.x = Math.PI / 2; mesh.position.y = lv.elev;
      this.group.add(mesh);
    }
    // el muro y los pilares de block con su aparejo, como en la vista normal
    const ms = framing(this.ed.project).filter((m) => !this.ed.hiddenMembers.has(m.kind)), cmu = this.finishMat(CMU);
    this.members(ms.filter((m) => !isCmu(m)));
    for (const m of ms.filter(isCmu)) polys(memberFaces(m), cmu);
  }

  /** Piezas como cajas orientadas: las verticales según su muro, las demás apuntando de a a b. */
  private members(ms: Member[]) {
    this.boxes(ms.map((m) => ({ ...m, color: MEMBER_COLOR[m.kind] })));
  }

  private glassMats = new Map<string, THREE.Material>();
  /** Cajas orientadas de color (piezas de estructura, decks y barandales); con opacity, translúcidas y sin arista. */
  private boxes(ms: Box[], sel = false) {
    const unit = new THREE.BoxGeometry(1, 1, 1), edges = new THREE.EdgesGeometry(unit), tmp = new THREE.Vector3();
    for (const m of ms) {
      const A = new THREE.Vector3(m.a.x, m.a.z, m.a.y), B = new THREE.Vector3(m.b.x, m.b.z, m.b.y), L = A.distanceTo(B);
      if (L < 1e-3) continue;
      let mat = sel ? this.mat.sel : this.mepMat(m.color);
      if (m.opacity !== undefined && !sel) {
        const k = `${m.color}${m.opacity}`;
        mat = this.glassMats.get(k) ?? new THREE.MeshStandardMaterial({ color: m.color, transparent: true, opacity: m.opacity, depthWrite: false, roughness: 0.2 });
        this.glassMats.set(k, mat);
      }
      const mesh = new THREE.Mesh(unit, mat);
      mesh.position.copy(A).add(B).multiplyScalar(0.5);
      if (m.along) {
        // montante: alto en y, w a lo largo del muro y h a través
        mesh.scale.set(m.w, L, m.h);
        mesh.rotation.y = -Math.atan2(m.along.y, m.along.x);
      } else {
        // pieza tumbada o inclinada: el largo en z local apuntando a B, el canto en y
        mesh.scale.set(m.w, m.h, L);
        mesh.lookAt(tmp.copy(B));
      }
      mesh.castShadow = m.opacity === undefined;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      if (m.opacity !== undefined || Math.min(m.w, m.h) < 0.03) continue;
      const e = new THREE.LineSegments(edges, this.mat.edge);
      e.position.copy(mesh.position); e.rotation.copy(mesh.rotation); e.scale.copy(mesh.scale);
      this.group.add(e);
    }
  }

  constructor(private host: HTMLElement, private ed: Editor, private background: () => string) {
    // profundidad logarítmica: sin ella, caras a pocos centímetros (losa y muro, pretil y chaflán) parpadean de lejos
    this.ren = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    this.ren.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.ren.shadowMap.enabled = true;
    this.ren.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.ren.domElement);
    this.ctl = new OrbitControls(this.cam, this.ren.domElement);
    if (import.meta.env.DEV) (window as unknown as { __v: Viewer3D }).__v = this; // para pruebas
    this.ctl.enableDamping = true;
    this.ctl.maxPolarAngle = Math.PI / 2.05;
    this.ctl.addEventListener("change", () => (this.dirty = true));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.hemi, this.sun, this.sun.target, this.group, this.sky);
    this.look();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.unsub = ed.onModel(() => this.schedule());
    this.resize();
    this.build();
    this.fit();
    let last = performance.now();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (this.walk) this.walkStep(dt);
      // render: cada cuadro suma una muestra; al mover la cámara vuelve a empezar
      if (this.rendering && this.pt) {
        if (this.ctl.update()) this.pt.updateCamera();
        this.pt.renderSample();
        this.onRender?.(Math.floor(this.pt.samples));
        return;
      }
      if ((!this.walk && this.ctl.update()) || this.dirty) { this.dirty = false; this.sky.position.copy(this.cam.position); this.ren.render(this.scene, this.cam); }
    };
    loop();
  }

  dispose() {
    this.stopWalk();
    this.pt?.dispose();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.unsub();
    this.ro.disconnect();
    this.ctl.dispose();
    this.ren.dispose();
    this.ren.domElement.remove();
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.ren.setSize(w, h);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.dirty = true;
  }

  /**
   * Foto del 3D en alta resolución, con el mismo encuadre que se ve. width: ancho en píxeles de la imagen
   * (la altura sigue la proporción de la vista). Se dibuja y se lee en el mismo paso, sin preserveDrawingBuffer.
   */
  snapshot(width = 3200): Blob | null {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return null;
    if (this.rendering && this.pt) {
      // el render tal como va: se vuelve a dibujar y se lee en el mismo paso
      this.pt.renderSample();
      const url = this.ren.domElement.toDataURL("image/png"), bin = atob(url.slice(url.indexOf(",") + 1)), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: "image/png" });
    }
    const gl = this.ren.getContext();
    const maxDim = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, 8192);
    const ratio = Math.max(1, Math.min(width / w, maxDim / Math.max(w, h)));
    const old = this.ren.getPixelRatio();
    this.ren.setPixelRatio(ratio);
    this.ren.setSize(w, h, false);
    this.sky.position.copy(this.cam.position);
    this.ren.render(this.scene, this.cam);
    const url = this.ren.domElement.toDataURL("image/png");
    this.ren.setPixelRatio(old);
    this.ren.setSize(w, h, false);
    this.dirty = true;
    const bin = atob(url.slice(url.indexOf(",") + 1)), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: "image/png" });
  }

  isRealistic() { return this.realistic; }
  setRealistic(on: boolean) {
    if (on === this.realistic) return;
    if (!on && this.rendering) this.stopRender();
    this.realistic = on;
    this.look();
    this.build();
  }

  /** Luces, tono y materiales de cada modo. */
  private look() {
    const r = this.realistic, m = this.mat;
    this.ren.toneMapping = r ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    this.ren.toneMappingExposure = r ? 0.9 : 1;
    if (r && !this.env) this.env = skyEnvironment(this.ren);
    this.scene.environment = r ? this.env! : null;
    this.sky.visible = r;
    this.hemi.color.set(r ? 0xcfe0ff : 0xffffff);
    this.hemi.groundColor.set(r ? 0x7a7560 : 0x8a8576);
    this.hemi.intensity = r ? 0.9 : 0.75 * Math.PI;
    this.sun.color.set(r ? 0xfff0dc : 0xffffff);
    this.sun.intensity = r ? 3 : 0.7 * Math.PI;
    this.sun.shadow.radius = r ? 3 : 1;
    // en la vista realista no se dibujan aristas: los muros se arman por piezas (junto a puertas y ventanas) y sus uniones se verían
    m.edge.visible = !r;
    Object.assign(m.glass, r ? { opacity: 0.72, roughness: 0.02, metalness: 0.75, envMapIntensity: 1.6 } : { opacity: 0.35, roughness: 0.1, metalness: 0.1, envMapIntensity: 1 });
    m.glass.color.set(r ? 0x3d4f5c : 0x8fc5e8);
    m.glass.name = "glass";
    // carpintería de vinilo blanco como en las casas de EE. UU.; la puerta con veta de madera
    m.frame.color.set(r ? 0xf1efe9 : 0x40464a);
    m.frame.metalness = 0;
    m.frame.roughness = r ? 0.42 : 0.5;
    m.door.map = r ? woodGrain() : null;
    m.door.roughness = r ? 0.55 : 0.7;
    m.door.needsUpdate = m.frame.needsUpdate = true;
    m.roof.envMapIntensity = r ? 0.5 : 1;
    if (!r) this.scene.fog = null;
    // estudio de sol: más débil y cálido cerca del horizonte; de noche solo la luz del cielo
    const st = this.study;
    if (st) {
      const f = Math.max(0, Math.min(1, Math.sin(st.alt * Math.PI / 180) / Math.sin(30 * Math.PI / 180)));
      this.sun.intensity *= st.alt > 0 ? 0.35 + 0.65 * f : 0;
      if (st.alt > 0) this.sun.color.lerp(new THREE.Color(0xffa860), 1 - f);
      this.hemi.intensity *= st.alt > 0 ? 0.5 + 0.5 * f : 0.25;
    }
    this.dirty = true;
  }

  /** Terreno con pendiente del último build (null: plano). */
  private terrain: TerrainModel | null = null;

  /** Terreno inclinado con la plataforma de la casa y los muros de contención en sus orillas. */
  private buildTerrain(tm: TerrainModel, gl: number, cx: number, cz: number, size: number, real: boolean) {
    const r = tm.pad, X0 = cx - size / 2, Z0 = cz - size / 2, e = 0.03;
    // el terreno es un plano fuera de la plataforma y horizontal dentro: basta con vértices en sus orillas
    const cut = (a: number, b: number, lo: number) => [lo, a - e, a, b, b + e, lo + size].filter((v) => v >= lo && v <= lo + size).sort((p, q) => p - q);
    const xs = [...new Set(cut(r.x0, r.x1, X0).flatMap((v, i, a) => i ? [...Array.from({ length: 8 }, (_, k) => a[i - 1] + ((v - a[i - 1]) * (k + 1)) / 8)] : [v]))];
    const zs = [...new Set(cut(r.y0, r.y1, Z0).flatMap((v, i, a) => i ? [...Array.from({ length: 8 }, (_, k) => a[i - 1] + ((v - a[i - 1]) * (k + 1)) / 8)] : [v]))];
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const z of zs) for (const x of xs) {
      pos.push(x, gl - 0.03 + tm.at({ x, y: z }), z);
      uv.push((x - X0) / size, 1 - (z - Z0) / size);
    }
    const nx = xs.length;
    for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    tintGround(g);
    const gm = grass(this.ren, cx, cz, 0, size), mat = real ? (gm.material as THREE.Material) : this.mat.floor;
    gm.geometry.dispose();
    const ground = new THREE.Mesh(g, mat);
    ground.receiveShadow = true;
    this.group.add(ground);
    // muros de contención de concreto: tramos cortos que siguen el desnivel de cada orilla
    for (const w of retainingWalls(tm)) {
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), n = Math.max(4, Math.ceil(L / 0.5)), ang = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, h = w.ha + (w.hb - w.ha) * t;
        if (Math.abs(h) < 0.05) continue;
        const y0 = gl + Math.min(0, h) - 0.3, y1 = gl + Math.max(0, h) + 0.1;
        const box = new THREE.Mesh(new THREE.BoxGeometry(L / n + 0.002, y1 - y0, 0.2), this.mat.coping);
        box.position.set(w.a.x + (w.b.x - w.a.x) * t, (y0 + y1) / 2, w.a.y + (w.b.y - w.a.y) * t);
        box.rotation.y = -ang;
        box.castShadow = box.receiveShadow = true;
        this.group.add(box);
      }
    }
  }

  /** Estudio de asoleamiento: el sol en esa altura y acimut (grados). null vuelve al sol de siempre. */
  private study: { alt: number; az: number } | null = null;
  private sunArgs: [number, number, number, number] | null = null;
  setSunStudy(s: { alt: number; az: number } | null) {
    this.study = s;
    this.look();
    if (this.sunArgs) this.placeSun(...this.sunArgs);
  }

  schedule() { clearTimeout(this.timer); this.timer = window.setTimeout(() => { if (this.rendering) this.stopRender(); this.build(); }, 60); }

  isRendering() { return this.rendering; }
  /**
   * Render fotorrealista: trazado de rayos con luz del cielo y del sol, rebotes de luz, sombras y reflejos
   * reales. Se va afinando cuadro a cuadro; la imagen se guarda con «Imagen».
   */
  async startRender() {
    if (this.rendering) return;
    if (this.walk) this.stopWalk();
    if (!this.realistic) this.setRealistic(true);
    this.onRender?.(0);
    const { WebGLPathTracer, ProceduralEquirectTexture } = await import("three-gpu-pathtracer");
    if (!this.pt) {
      this.pt = new WebGLPathTracer(this.ren);
      this.pt.bounces = 5;
      this.pt.filterGlossyFactor = 0.5;
      this.pt.tiles.set(2, 2);
      this.pt.minSamples = 1;
      this.pt.renderDelay = 0;
      this.pt.fadeDuration = 250;
      this.pt.dynamicLowRes = true;
    }
    if (!this.ptSky) {
      // cielo para el trazado: el mismo degradado de la vista realista (lineal) y el suelo oscuro
      const sky = new ProceduralEquirectTexture(1024, 512), d = new THREE.Vector3();
      sky.generationCallback = (polar: THREE.Spherical, _uv: THREE.Vector2, _c: THREE.Vector2, col: THREE.Color) => { skyColor(d.setFromSpherical(polar), col); };
      sky.update();
      this.ptSky = sky;
    }
    this.saved = { bg: this.scene.background, env: this.scene.environment, fog: this.scene.fog };
    await new Promise((r) => setTimeout(r, 30)); // deja pintar el aviso antes del trabajo pesado
    this.sky.visible = false; // el cielo del trazado es el mapa de entorno, no la cúpula
    this.disposeTrace();
    const ts = this.traced = traceScene(this.scene);
    this.sky.visible = true;
    ts.background = ts.environment = this.ptSky;
    this.pt.setScene(ts, this.cam);
    this.rendering = true;
  }
  private traced: THREE.Scene | null = null;
  private disposeTrace() {
    this.traced?.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.traced = null;
  }
  stopRender() {
    if (!this.saved) return;
    this.rendering = false;
    this.disposeTrace();
    this.scene.background = this.saved.bg;
    this.scene.environment = this.saved.env;
    this.scene.fog = this.saved.fog;
    this.saved = null;
    this.look();
    this.dirty = true;
    this.onRender?.(null);
  }

  build() {
    const { project, vis, active } = this.ed;
    this.ren.setClearColor(this.realistic ? SKY.horizon : new THREE.Color(this.background() || "#e4e8e6"));
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      (c as THREE.Mesh).geometry?.dispose();
      const mt = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mt?.userData?.temp) { mt.map?.dispose(); mt.dispose(); }
    }
    let base = 0; // cota del nivel que se está construyendo
    /** ext: revestimiento en la cara exterior (+1 la de la normal izquierda, −1 la otra). */
    const box = (w: Wall, sa: number, sb: number, z0: number, z1: number, th: number, mat: THREE.Material, edges = true, ext?: { mat: THREE.Material; side: 1 | -1 }, n = 0) => {
      if (sb - sa < 1e-3 || z1 - z0 < 1e-3) return;
      const { ux, uy } = dir(w), g = new THREE.BoxGeometry(sb - sa, z1 - z0, th), c = loc(w, (sa + sb) / 2, n);
      if (ext) {
        // UV en metros desde el arranque del muro y la cota 0, para que las hiladas casen entre piezas
        const uv = g.attributes.uv as THREE.BufferAttribute, i0 = ext.side > 0 ? 16 : 20;
        for (let i = i0; i < i0 + 4; i++) uv.setXY(i, ext.side > 0 ? sa + uv.getX(i) * (sb - sa) : uv.getX(i) * (sb - sa) - sb, base + z0 + uv.getY(i) * (z1 - z0));
      }
      const mesh = new THREE.Mesh(g, ext ? [mat, mat, mat, mat, ext.side > 0 ? ext.mat : mat, ext.side > 0 ? mat : ext.mat] : mat);
      mesh.position.set(c.x, base + (z0 + z1) / 2, c.y);
      mesh.rotation.y = -Math.atan2(uy, ux);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      if (edges) {
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.mat.edge);
        e.position.copy(mesh.position); e.rotation.copy(mesh.rotation);
        this.group.add(e);
      }
    };
    /** Polígonos convexos (x, y de planta y z de altura) como una malla triangulada en abanico. */
    const polys = (ps: P3[][], mat: THREE.Material) => {
      const v: number[] = [];
      for (const f of ps) for (let i = 1; i + 1 < f.length; i++)
        for (const q of [f[0], f[i], f[i + 1]]) v.push(q.x, base + q.z, q.y);
      if (!v.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
      // UV en metros sobre el plano de cada cara: u a lo largo del alero (horizontal), v según la pendiente
      const uv: number[] = [];
      for (const f of ps) {
        if (f.length < 3) continue;
        const A = new THREE.Vector3(f[0].x, f[0].z, f[0].y), B = new THREE.Vector3(f[1].x, f[1].z, f[1].y), C = new THREE.Vector3(f[2].x, f[2].z, f[2].y);
        const n = B.clone().sub(A).cross(C.clone().sub(A)).normalize();
        const e1 = Math.abs(n.y) > 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize(), e2 = n.clone().cross(e1);
        if (e2.y < 0) e2.negate();
        const at = (q: P3) => { const p = new THREE.Vector3(q.x, base + q.z, q.y); uv.push(p.dot(e1), p.dot(e2)); };
        for (let i = 1; i + 1 < f.length; i++) for (const q of [f[0], f[i], f[i + 1]]) at(q);
      }
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), this.mat.edge);
      this.group.add(e);
    };
    /**
     * Muro entero como un prisma: el alzado (con muescas para las puertas y huecos para las ventanas) extruido al grueso.
     * Devuelve false si el hueco corta el muro de arriba abajo o toca sus extremos; entonces se arma por piezas.
     */
    const wallSolid = (lv: Level, w: Wall, solids: [number, number][], ops: { o: Opening; a: number; b: number }[], H: number, mat: THREE.Material, ext?: { mat: THREE.Material; side: 1 | -1 }) => {
      if (!solids.length || w.thick < 1e-3 || H < 1e-3) return false;
      const e = 1e-3, s0 = Math.min(solids[0][0], ...ops.map((p) => p.a)), s1 = Math.max(solids[solids.length - 1][1], ...ops.map((p) => p.b));
      // en las esquinas los extremos van a inglete: si los dos muros se traslapan, las caras de uno asoman por la del otro como una línea
      const [m0, m1] = wallEnds(lv, w);
      if (ops.some((p) => p.a < Math.max(s0, ...(m0 ?? [])) + e || p.b > Math.min(s1, ...(m1 ?? [])) - e)) return false;
      const cuts = ops.map(({ o, a, b: bb }) => ({ a, b: bb, lo: Math.max(0, o.sill), hi: Math.min(H, o.sill + o.height) }));
      if (cuts.some((c) => c.a < s0 + e || c.b > s1 - e || (c.lo < e && c.hi > H - e) || c.hi - c.lo < e)) return false;
      const outline: THREE.Vector2[] = [new THREE.Vector2(s0, 0)];
      for (const c of cuts.filter((c) => c.lo < e)) outline.push(new THREE.Vector2(c.a, 0), new THREE.Vector2(c.a, c.hi), new THREE.Vector2(c.b, c.hi), new THREE.Vector2(c.b, 0));
      // coronación recortada por la cubierta de encima: se arma por piezas si un hueco llega hasta ella
      const tp = wallTop(lv, w, s0, s1);
      if (tp && cuts.some((c) => c.hi > Math.min(topAt(tp, c.a, H), topAt(tp, c.b, H)) - e)) return false;
      outline.push(new THREE.Vector2(s1, 0), new THREE.Vector2(s1, topAt(tp, s1, H)));
      if (tp) for (const q of [...tp].reverse()) { if (q.s > s0 + e && q.s < s1 - e) outline.push(new THREE.Vector2(q.s, q.h)); }
      else for (const c of cuts.filter((c) => c.hi > H - e).reverse()) outline.push(new THREE.Vector2(c.b, H), new THREE.Vector2(c.b, c.lo), new THREE.Vector2(c.a, c.lo), new THREE.Vector2(c.a, H));
      outline.push(new THREE.Vector2(s0, topAt(tp, s0, H)));
      const shape = new THREE.Shape(outline);
      for (const c of cuts.filter((c) => c.lo >= e && c.hi <= H - e))
        shape.holes.push(new THREE.Path([new THREE.Vector2(c.a, c.lo), new THREE.Vector2(c.b, c.lo), new THREE.Vector2(c.b, c.hi), new THREE.Vector2(c.a, c.hi)]));
      const g = new THREE.ExtrudeGeometry(shape, { depth: w.thick, bevelEnabled: false, curveSegments: 1 });
      // grupos: cara de atrás (z = 0), cara de enfrente (z = grueso) y cantos
      const lids = g.groups[0].count, half = lids / 2, rest = g.attributes.position.count - lids;
      g.clearGroups();
      g.addGroup(0, half, 0); g.addGroup(half, half, 1); g.addGroup(lids, rest, 2);
      const pos = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), k = pos.getZ(i) / w.thick, me = Math.abs(x - s0) < 1e-6 ? m0 : Math.abs(x - s1) < 1e-6 ? m1 : null;
        if (me) pos.setX(i, me[0] + (me[1] - me[0]) * k);
      }
      g.computeVertexNormals();
      // UV en metros: s a lo largo del muro (al revés en la cara de atrás, que se ve desde el otro lado) y la cota
      for (let i = 0; i < lids; i++) uv.setXY(i, i < half ? -pos.getX(i) : pos.getX(i), base + pos.getY(i));
      const back = ext && ext.side < 0 ? ext.mat : mat, front = ext && ext.side > 0 ? ext.mat : mat;
      const { ux, uy } = dir(w), o = loc(w, 0, -w.thick / 2);
      const mesh = new THREE.Mesh(g, [back, front, mat]);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.makeBasis(new THREE.Vector3(ux, 0, uy), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-uy, 0, ux)).setPosition(o.x, base, o.y);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      const ed = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.mat.edge);
      ed.matrixAutoUpdate = false; ed.matrix.copy(mesh.matrix);
      this.group.add(ed);
      return true;
    };
    /** Prisma de base en planta (con huecos) que baja `depth` desde la cota y; mats: [cara de arriba, de abajo, cantos]. */
    const plate = (outer: Pt[], holes: Pt[][], depth: number, y: number, mats: THREE.Material | THREE.Material[]) => {
      const shape = new THREE.Shape(outer.map((p) => new THREE.Vector2(p.x, p.y)));
      for (const h of holes) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, p.y))));
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      if (Array.isArray(mats)) {
        const lids = g.groups[0].count, half = lids / 2;
        g.clearGroups();
        g.addGroup(0, half, 0); g.addGroup(half, half, 1); g.addGroup(lids, g.attributes.position.count - lids, 2);
      }
      const mesh = new THREE.Mesh(g, mats);
      mesh.rotation.x = Math.PI / 2; // (x, y) de la planta pasa a (x, z); la extrusión baja
      mesh.position.y = y;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.mat.edge);
      e.rotation.copy(mesh.rotation); e.position.copy(mesh.position);
      this.group.add(e);
    };
    /**
     * Azotea: losa maciza con su espesor (frente y plafón aplanados), impermeabilizante arriba, pretil con remate de
     * concreto, chaflán en el encuentro con el pretil y gárgolas en el lado de atrás.
     */
    const azotea = (r: Roof, sel: boolean) => {
      const g = roofGeom(r), rf = roofFinish(r), zr = r.base + r.thick, top = base + zr;
      const skin = sel ? this.mat.roofSel : rf ? this.finishMat(rf) : this.mat.azotea, plaster = sel ? this.mat.roofSel : this.mat.wall;
      plate(g.outline, r.holes ?? [], r.thick, top, [skin, plaster, plaster]);
      const pp = parapet(r);
      if (!pp) return;
      plate(pp.outer, [pp.inner], pp.h, top + pp.h, plaster);
      const grow = (q: Pt[], d: number) => { const [a, , c] = q; return [{ x: a.x - d, y: a.y - d }, { x: c.x + d, y: a.y - d }, { x: c.x + d, y: c.y + d }, { x: a.x - d, y: c.y + d }]; };
      plate(grow(pp.outer, 0.025), [grow(pp.inner, 0.025)], 0.05, top + pp.h + 0.05, sel ? this.mat.roofSel : this.mat.coping);
      // chaflán de 10 cm: cuatro faldones a 45° que se cortan a inglete en las esquinas
      const c = Math.min(0.1, pp.h / 2), lo = grow(pp.inner, -c), hi = pp.inner;
      polys(hi.map((_, i) => { const j = (i + 1) % 4; return [{ ...lo[i], z: zr }, { ...lo[j], z: zr }, { ...hi[j], z: zr + c }, { ...hi[i], z: zr + c }]; }), skin);
      // gárgolas en el lado de atrás (y menor en planta): salen 30 cm del paño del pretil, al ras de la azotea
      const [o0, , o2] = pp.outer, len = pp.t + 0.3;
      for (const k of [0.25, 0.75]) {
        const gg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, len), sel ? this.mat.roofSel : this.mat.coping);
        gg.position.set(o0.x + (o2.x - o0.x) * k, top + 0.05, o0.y + pp.t - len / 2);
        gg.castShadow = true;
        this.group.add(gg);
      }
    };
    /** Pieza alargada (canalón, bajada, caballete) de sección w × h entre dos puntos en 3D. */
    const bar = (a: P3, c: P3, w: number, h: number, mat: THREE.Material, round = false) => {
      const A = new THREE.Vector3(a.x, base + a.z, a.y), C = new THREE.Vector3(c.x, base + c.z, c.y), L = A.distanceTo(C);
      if (L < 1e-3) return;
      const g = round ? new THREE.CylinderGeometry(w / 2, w / 2, L, 12) : new THREE.BoxGeometry(w, L, h);
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.copy(A).add(C).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), C.clone().sub(A).normalize());
      mesh.castShadow = true;
      this.group.add(mesh);
    };
    /**
     * Remates de una cubierta inclinada: espesor del faldón con su plafón por debajo, fascia blanca en aleros y
     * bordes de los hastiales, caballete sobre la cumbrera y las limatesas, y canalón con bajadas en los aleros.
     */
    const roofTrim = (r: Roof, g: RoofGeom, rf: Finish | undefined, sel: boolean) => {
      const [o0, , o2] = g.outline, eps = 1e-3, lift = r.thick / Math.cos((Math.max(0, Math.min(75, r.pitch)) * Math.PI) / 180);
      // lado del contorno en el que queda el borde a–b (0 arriba, 1 derecha, 2 abajo, 3 izquierda), o −1 si es interior
      const on = (q: Pt) => [Math.abs(q.y - o0.y) < eps, Math.abs(q.x - o2.x) < eps, Math.abs(q.y - o2.y) < eps, Math.abs(q.x - o0.x) < eps];
      const side = (a: Pt, b: Pt) => { const A = on(a), B = on(b); return A.findIndex((v, i) => v && B[i]); };
      const N = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
      const trim = sel ? this.mat.roofSel : this.mat.trim;
      // plafón: la cara inferior del faldón
      polys(g.faces.map((f) => f.map((q) => ({ ...q, z: q.z - lift })).reverse()), sel ? this.mat.roofSel : this.mat.soffit);
      const fh = lift + 0.1, out = 0.02, spouts = new Map<string, P3>();
      for (const f of g.faces) f.forEach((a, i) => {
        const b = f[(i + 1) % f.length], sa = side(a, b);
        if (sa < 0) return;
        const n = N[sa], o = (q: P3, dz: number) => ({ x: q.x + n.x * out, y: q.y + n.y * out, z: q.z + dz });
        // fascia: tabla vertical en el borde, del canto superior del faldón a 10 cm bajo el inferior
        polys([[o(a, 0.01), o(b, 0.01), o(b, -fh), o(a, -fh)]], trim);
        if (Math.abs(a.z - b.z) > 0.02 || a.z > Math.min(...f.map((q) => q.z)) + 0.02) return;
        // alero horizontal: canalón por fuera de la fascia, con su bajada en cada extremo hasta el terreno
        const k = 0.07, gz = a.z - 0.08, ga = { x: a.x + n.x * (out + k), y: a.y + n.y * (out + k), z: gz }, gb = { x: b.x + n.x * (out + k), y: b.y + n.y * (out + k), z: gz };
        bar(ga, gb, 0.12, 0.11, sel ? this.mat.roofSel : this.mat.gutter);
        const L = Math.hypot(gb.x - ga.x, gb.y - ga.y);
        // las bajadas van en los aleros paralelos a la cumbrera (en la de cuatro aguas, no en las cabezas)
        if (L < 1 || (sa % 2 === 0) !== roofAlongX(r)) return;
        for (const [p, q] of [[ga, gb], [gb, ga]]) {
          // cerca de la esquina de la casa, un poco dentro del paño del muro de al lado
          const t = { x: (q.x - p.x) / L, y: (q.y - p.y) / L }, d = r.overhang + 0.3, back = r.overhang + out + k - 0.2;
          const top = { x: p.x + t.x * d, y: p.y + t.y * d }, wall = { x: top.x - n.x * back, y: top.y - n.y * back };
          const key = `${Math.round(wall.x * 4)},${Math.round(wall.y * 4)}`;
          if (spouts.has(key)) continue;
          spouts.set(key, { ...wall, z: gz });
          // codo del canalón al muro y bajada pegada a él
          bar({ ...top, z: gz - 0.04 }, { ...wall, z: gz - 0.3 }, 0.075, 0, this.mat.gutter, true);
          bar({ ...wall, z: gz - 0.3 }, { ...wall, z: gl - base }, 0.075, 0, this.mat.gutter, true);
        }
      });
      // buhardillas: los mismos remates en su techito, con un canalón corto en los aleros que vierte al faldón
      for (const dm of r.dormers ?? []) {
        const dg = dormerGeom(r, dm);
        if (!dg) continue;
        polys(dg.roof.map((f) => f.map((q) => ({ ...q, z: q.z - lift })).reverse()), sel ? this.mat.roofSel : this.mat.soffit);
        const pts = dg.roof.flat(), cx = pts.reduce((s, q) => s + q.x, 0) / pts.length, cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
        for (const { a, b, eave } of dg.edges) {
          const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          let n = { x: (b.y - a.y) / L, y: -(b.x - a.x) / L };
          if (n.x * (mx - cx) + n.y * (my - cy) < 0) n = { x: -n.x, y: -n.y };
          const o = (q: P3, dz: number, k = out) => ({ x: q.x + n.x * k, y: q.y + n.y * k, z: q.z + dz });
          polys([[o(a, 0.01), o(b, 0.01), o(b, -fh), o(a, -fh)]], trim);
          if (eave) bar(o(a, -0.08, out + 0.06), o(b, -0.08, out + 0.06), 0.1, 0.09, sel ? this.mat.roofSel : this.mat.gutter);
        }
        if (dg.ridge) bar(dg.ridge[0], dg.ridge[1], rf?.style === "barrel" ? 0.18 : 0.12, 0, sel ? this.mat.roofSel : this.mepMat(rf ? shade(rf.color, -0.12) : "#8e4a33"), true);
      }
      // caballete: piezas redondas sobre la cumbrera y las limatesas, del color de la cubierta
      const zAt = (q: Pt) => Math.max(...g.faces.flat().filter((v) => Math.hypot(v.x - q.x, v.y - q.y) < eps).map((v) => v.z));
      const cap = sel ? this.mat.roofSel : this.mepMat(rf ? shade(rf.color, -0.12) : "#8e4a33");
      for (const [a, b] of g.ridges) bar({ ...a, z: zAt(a) }, { ...b, z: zAt(b) }, rf?.style === "barrel" ? 0.22 : 0.14, 0, cap, true);
    };
    const b = projectBounds(this.ed);
    const real = this.realistic && !this.ed.framing, gl = gradeLevel(project), cx = (b.x0 + b.x1) / 2, cz = (b.y0 + b.y1) / 2;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(b.x1 - b.x0, 0.1, b.y1 - b.y0), real ? pavingMaterial(this.ren, b.x1 - b.x0, b.y1 - b.y0) : this.mat.floor);
    floor.position.set(cx, gl - 0.05, cz);
    floor.receiveShadow = true;
    this.group.add(floor);
    const span = Math.max(b.x1 - b.x0, b.y1 - b.y0, 10);
    const tm = (this.terrain = this.ed.framing ? null : terrainModel(project));
    if (tm) this.buildTerrain(tm, gl, cx, cz, real ? Math.max(160, span * 8) : span * 3, real);
    if (real) {
      const clear = span * 1.5 + 12; // hasta aquí el terreno es plano; después, lomas suaves
      if (!tm) this.group.add(grass(this.ren, cx, cz, gl - 0.03, Math.max(400, span * 20), clear));
      if (project.entourage !== false) {
        treeSpots(b.x0, b.y0, b.x1, b.y1).forEach((t, i) => this.group.add(tree(t.x, t.z, gl + (tm ? tm.at({ x: t.x, y: t.z }) : 0), t.h, i * 101 + 7)));
        const ground = (x: number, z: number) => gl - 0.03 + (tm ? tm.at({ x, y: z }) : hillHeight(x, z, cx, cz, clear));
        const beds = bedSpots(b.x0, b.y0, b.x1, b.y1);
        beds.forEach((d) => this.group.add(mulchBed(d.x, d.z, ground(d.x, d.z) + 0.012, d.r)));
        const onPad = (x: number, z: number) => (x > b.x0 - 0.05 && x < b.x1 + 0.05 && z > b.y0 - 0.05 && z < b.y1 + 0.05) || beds.some((d) => Math.hypot(x - d.x, z - d.z) < d.r * 1.02);
        this.group.add(grassTufts(cx, cz, Math.min(clear, span + 16), onPad, ground));
        bushSpots(b.x0, b.y0, b.x1, b.y1).forEach((t, i) => this.group.add(bush(t.x, t.z, gl - 0.03 + (tm ? tm.at({ x: t.x, y: t.z }) : 0), t.s, i * 37 + 3)));
        if (!tm) farTreeSpots(cx, cz, clear + 8).forEach((t, i) => this.group.add(tree(t.x, t.z, gl - 0.3 + hillHeight(t.x, t.z, cx, cz, clear), t.h, i * 53 + 11, 0.8)));
      }
      this.scene.fog = new THREE.Fog(SKY.horizon, span * 3, span * 14);
    } else this.scene.fog = null;
    this.placeSun(cx, cz, span / 2 + (real ? 10 : 4), floor.position.y);
    // en la vista de estructura el terreno baja para que se vean las zapatas
    if (this.ed.framing) {
      const zs = foundation(project).flatMap((m) => [m.a.z - m.h / 2, m.b.z - m.h / 2]);
      floor.position.y = Math.min(-0.75, ...zs) - 0.1;
      this.buildFraming(polys); this.dirty = true; return;
    }
    // la cimentación se ve donde asoma sobre el terreno (block del crawl space, pilares)
    // el muro y los pilares de block llevan su aparejo (hiladas de 8" y piezas de 16"); lo demás, su color
    if (vis.losas) {
      const fnd = foundation(project).filter((m) => ["footing", "foundation", "pier", "girder"].includes(m.kind));
      this.members(fnd.filter((m) => !isCmu(m)));
      const cmu = this.finishMat(CMU);
      for (const m of fnd.filter(isCmu)) polys(memberFaces(m), cmu);
    }

    project.levels.forEach((m, li) => {
      base = m.elev;
      const isSel = (t: "wall" | "opening" | "slab" | "roof" | "stair" | "furniture", id: number) => li === active && this.ed.isSelected(t, id);
      // losas: el contorno se extruye hacia abajo desde la cota del nivel
      if (vis.losas) for (const sl of m.slabs) {
        if (sl.pts.length < 3) continue;
        const shape = new THREE.Shape(sl.pts.map((p) => new THREE.Vector2(p.x, p.y)));
        for (const h of sl.holes) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, p.y))));
        const g = new THREE.ExtrudeGeometry(shape, { depth: sl.thick, bevelEnabled: false });
        const mesh = new THREE.Mesh(g, isSel("slab", sl.id) ? this.mat.sel : this.mat.slab);
        mesh.rotation.x = Math.PI / 2; // (x, y) de la planta pasa a (x, z); la extrusión baja
        mesh.position.y = base;
        mesh.castShadow = mesh.receiveShadow = true;
        this.group.add(mesh);
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.mat.edge);
        e.rotation.copy(mesh.rotation); e.position.copy(mesh.position);
        this.group.add(e);
      }
      if (vis.cubiertas) for (const r of m.roofs) {
        if (r.kind === "flat") { azotea(r, isSel("roof", r.id)); continue; }
        const g = roofGeom(r);
        const rf = roofFinish(r);
        polys(g.faces, isSel("roof", r.id) ? this.mat.roofSel : rf ? this.finishMat(rf) : this.mat.roof);
        roofTrim(r, g, rf, isSel("roof", r.id));
        // cada hastial con el revestimiento del muro sobre el que se levanta
        for (const f of g.gables) { const fin = finish(gableWall(m.walls, f)?.finish); polys([f], fin ? this.finishMat(fin) : this.mat.gable); }
        // las buhardillas se forran con el revestimiento de la casa (el del hastial, o el de cualquier muro que lo lleve)
        const siding = g.gables.map((f) => wallFinish(gableWall(m.walls, f))).find(Boolean) ?? m.walls.map((w) => wallFinish(w)).find(Boolean);
        for (const dm of r.dormers ?? []) {
          const dg = dormerGeom(r, dm);
          if (!dg) continue;
          polys(dg.roof, isSel("roof", r.id) ? this.mat.roofSel : rf ? this.finishMat(rf) : this.mat.roof);
          polys(dg.walls, siding ? this.finishMat(siding) : this.mat.gable);
          polys(dg.frames, this.mat.frame);
          polys(dg.glass, this.mat.glass);
        }
      }
      if (vis.escaleras) for (const st of m.stairs) {
        const mat = isSel("stair", st.id) ? this.mat.sel : this.mat.stair;
        // cada pieza como prisma: tapa, fondo y costados, con las caras hacia fuera
        for (const pc of stairGeom(st).pieces) {
          const q = pc.pts, top = q.map((p) => ({ ...p, z: pc.z })), bot = q.map((p) => ({ ...p, z: pc.z0 }));
          const sides = q.map((a, i) => { const b = q[(i + 1) % q.length]; return [{ ...b, z: pc.z0 }, { ...a, z: pc.z0 }, { ...a, z: pc.z }, { ...b, z: pc.z }]; });
          polys([[...top].reverse(), bot, ...sides], mat);
        }
      }
      if (vis.columnas) for (const c of m.columns) {
        // hasta la losa: la altura del muro más alto del nivel
        const H = Math.max(2.4, ...m.walls.map((w) => w.height));
        box({ x1: c.x - c.w / 2, y1: c.y, x2: c.x + c.w / 2, y2: c.y } as Wall, 0, c.w, 0, H, c.d, li === active && this.ed.isSelected("column", c.id) ? this.mat.sel : this.mat.wall);
      }
      if (vis.decks) for (const dk of m.decks) this.boxes(deckBoxes(dk, m.walls, gradeLevel(project)), li === active && this.ed.isSelected("deck", dk.id));
      if (vis.mobiliario) for (const f of m.furniture) {
        const sel = isSel("furniture", f.id);
        for (const s of furnitureSolids(f.kind)) {
          // cilindros, esferas y conos se hacen unitarios y se escalan a la caja del sólido
          const g = s.shape === "cyl" ? new THREE.CylinderGeometry(0.5, 0.5, 1, 20) : s.shape === "sphere" ? new THREE.SphereGeometry(0.5, 20, 14) : s.shape === "cone" ? new THREE.ConeGeometry(0.5, 1, 20) : new THREE.BoxGeometry(s.w, s.h, s.d);
          const mesh = new THREE.Mesh(g, sel ? this.mat.sel : s.color ? this.mepMat(s.color) : this.mat.furn), c = furnitureToPlan(f, s);
          if (s.shape) mesh.scale.set(s.w, s.h, s.d);
          mesh.position.set(c.x, base + s.z0 + s.h / 2, c.y);
          mesh.rotation.y = (-f.rot * Math.PI) / 180;
          mesh.castShadow = mesh.receiveShadow = true;
          this.group.add(mesh);
        }
      }
      // instalaciones: puntos como pequeñas cajas a su altura y recorridos como líneas de su color
      for (const f of m.fixtures) {
        const d = mepDef(f.kind);
        if (!vis[d.disc === "elec" ? "electricidad" : "plomeria"]) continue;
        const sz = f.kind === "termo" ? 0.45 : f.kind === "luz" ? 0.25 : 0.1, hh = f.kind === "termo" ? 0.8 : 0.06;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(sz, hh, sz), this.mepMat(systemDef(d.sys).color));
        const c = furnitureToPlan(f, { x: 0, y: f.kind === "termo" ? 0.2 : 0 });
        mesh.position.set(c.x, base + f.h + hh / 2, c.y);
        mesh.rotation.y = (-f.rot * Math.PI) / 180;
        this.group.add(mesh);
      }
      for (const r of m.runs) {
        if (!vis[discOfSystem(r.system) === "elec" ? "electricidad" : "plomeria"] || r.pts.length < 2) continue;
        const z = base + (r.system === "san" ? 0.02 : r.system === "elec" ? 2.6 : 2.5);
        const g = new THREE.BufferGeometry().setFromPoints(r.pts.map((q) => new THREE.Vector3(q.x, z, q.y)));
        this.group.add(new THREE.Line(g, this.mepMat(systemDef(r.system).color, true)));
      }
      if (vis.muros) for (const w of m.walls) {
        const { solids, ops } = pieces(m, w), H = w.height;
        // por piezas, cada una llega a lo más bajo de la cubierta sobre su tramo
        const tp = wallTop(m, w, Math.min(0, ...solids.map((q) => q[0])), Math.max(dir(w).L, ...solids.map((q) => q[1])));
        const hTo = (a: number, c: number) => tp ? Math.min(...Array.from({ length: 9 }, (_, i) => topAt(tp, a + ((c - a) * i) / 8, H))) : H;
        const mat = isSel("wall", w.id) ? this.mat.sel : this.mat.wall, fin = wallFinish(w);
        const ext = fin && !isSel("wall", w.id) ? { mat: this.finishMat(fin), side: outward(m.walls, w) } : undefined;
        // el muro sale de una sola pieza con sus huecos; por piezas (junto a puertas y ventanas) quedaban rendijas que se veían como líneas
        const one = wallSolid(m, w, solids, ops, H, mat, ext);
        // planta baja sobre piso de madera: el muro exterior baja, con su revestimiento, a tapar la solera y la viga de borde
        const rb = li === 0 ? rimBottom(project) : null;
        if (rb !== null && rb < m.elev - 1e-3 && isExterior(w, 0, m.walls)) box(w, -endExt(m, w, 0), dir(w).L + endExt(m, w, 1), rb - m.elev, 0.002, w.thick, mat, true, ext);
        for (const [a, c] of one ? [] : solids) box(w, a, c, 0, hTo(a, c), w.thick, mat, true, ext);
        for (const { o, a, b: bb } of ops) {
          const top = Math.min(H, o.sill + o.height), om = isSel("opening", o.id);
          if (!one) {
            if (hTo(a, bb) > top) box(w, a, bb, top, hTo(a, bb), w.thick, mat, true, ext);
            if (o.sill > 0) box(w, a, bb, 0, o.sill, w.thick, mat, true, ext);
          }
          if (o.kind === "door" ? vis.puertas : vis.ventanas) {
            const n0 = this.group.children.length;
            this.carpentry(box, w, o, a, bb, top, om, outward(m.walls, w));
            // en el recorrido las puertas se abren (se ocultan) al acercarse
            if (o.kind === "door") {
              const c = loc(w, (a + bb) / 2, 0), tag = { x: c.x, y: c.y, level: li };
              for (const ch of this.group.children.slice(n0)) ch.userData.door = tag;
            }
          }
        }
      }
    });
    // el primer muro (o losa, cubierta…) de un proyecto vacío o recién importado se encuadra solo
    if (this.fitEmpty && projectBounds(this.ed).solid) this.fit();
    this.dirty = true;
  }

  /** Sol alto desde un costado (la fachada de enfrente iluminada y la lateral en sombra), a media altura, con la cámara de sombras ajustada al proyecto (sombras más nítidas). */
  private placeSun(cx: number, cz: number, half: number, y: number) {
    this.sunArgs = [cx, cz, half, y];
    const v = this.study && this.study.alt > 0 ? sunVector(this.study.alt, this.study.az) : null;
    // la planta (x, y) va a (x, z) y la altura a y
    const d = v ? new THREE.Vector3(v.x, v.z, v.y).normalize() : new THREE.Vector3(-0.5, 0.78, 0.55).normalize(), dist = half * 2 + 30;
    this.sun.position.set(cx + d.x * dist, y + d.y * dist, cz + d.z * dist);
    this.sun.target.position.set(cx, y, cz);
    Object.assign(this.sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: dist + half * 2 + 20 });
    this.sun.shadow.camera.updateProjectionMatrix();
  }

  /** El último encuadre se hizo sin nada que ver en 3D: se vuelve a encuadrar con el primer muro. */
  private fitEmpty = false;

  // ---------- recorrido en primera persona ----------
  private walk: null | {
    x: number; y: number; yaw: number; pitch: number; eye: number; level: number;
    keys: Set<string>; hold: { f: number; s: number; t: number };
    saved: { pos: THREE.Vector3; target: THREE.Vector3; fov: number; near: number };
    off: () => void;
  } = null;
  /** Aviso a la interfaz cuando el recorrido empieza o termina. */
  onWalk?: (on: boolean) => void;

  isWalking() { return !!this.walk; }

  /** Entra a la casa a la altura de los ojos: teclas WASD o flechas, arrastrar para mirar, Esc para salir. */
  startWalk() {
    if (this.rendering) this.stopRender();
    if (this.walk) return;
    const { project, active } = this.ed, lv = project.levels[active], b = projectBounds(this.ed);
    const st = walkStart(lv, { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
    const keys = new Set<string>(), el = this.ren.domElement;
    const MOVE = ["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"];
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t?.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === "escape") { e.preventDefault(); e.stopPropagation(); this.stopWalk(); return; }
      if (MOVE.includes(k)) { e.preventDefault(); e.stopPropagation(); keys.add(k); }
    };
    const ku = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    const blur = () => keys.clear();
    let drag: { x: number; y: number; id: number } | null = null;
    const pd = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; el.setPointerCapture(e.pointerId); };
    const pm = (e: PointerEvent) => {
      if (!drag || !this.walk || e.pointerId !== drag.id) return;
      const w = this.walk, k = 3.2 / Math.max(300, el.clientWidth);
      w.yaw += (e.clientX - drag.x) * k; w.pitch = Math.max(-1.2, Math.min(1.2, w.pitch - (e.clientY - drag.y) * k));
      drag = { ...drag, x: e.clientX, y: e.clientY }; this.dirty = true;
    };
    const pu = () => { drag = null; };
    const wh = (e: WheelEvent) => { e.preventDefault(); this.walkBy(-Math.sign(e.deltaY) * 0.5, 0); };
    window.addEventListener("keydown", kd, true); window.addEventListener("keyup", ku, true); window.addEventListener("blur", blur);
    el.addEventListener("pointerdown", pd); el.addEventListener("pointermove", pm); el.addEventListener("pointerup", pu); el.addEventListener("pointercancel", pu);
    el.addEventListener("wheel", wh, { passive: false });
    const off = () => {
      window.removeEventListener("keydown", kd, true); window.removeEventListener("keyup", ku, true); window.removeEventListener("blur", blur);
      el.removeEventListener("pointerdown", pd); el.removeEventListener("pointermove", pm); el.removeEventListener("pointerup", pu); el.removeEventListener("pointercancel", pu);
      el.removeEventListener("wheel", wh);
    };
    const p = collide(lv, st.p), grade = gradeLevel(project);
    this.walk = {
      x: p.x, y: p.y, yaw: st.yaw, pitch: -0.05, level: active, keys, hold: { f: 0, s: 0, t: 0 },
      eye: floorAt(lv, p, grade, active === 0) + EYE,
      saved: { pos: this.cam.position.clone(), target: this.ctl.target.clone(), fov: this.cam.fov, near: this.cam.near },
      off,
    };
    this.ctl.enabled = false;
    this.cam.fov = 65; this.cam.near = 0.05; this.cam.updateProjectionMatrix();
    this.walkCamera();
    this.onWalk?.(true);
  }

  stopWalk() {
    const w = this.walk;
    if (!w) return;
    w.off();
    this.walk = null;
    this.cam.fov = w.saved.fov; this.cam.near = w.saved.near; this.cam.updateProjectionMatrix();
    this.cam.position.copy(w.saved.pos); this.ctl.target.copy(w.saved.target);
    this.ctl.enabled = true; this.ctl.update();
    for (const ch of this.group.children) if (ch.userData.door) ch.visible = true;
    this.dirty = true;
    this.onWalk?.(false);
  }

  /** Movimiento sostenido desde los botones de la pantalla (f: adelante/atrás, s: lado, t: girar), −1..1. */
  walkHold(f: number, s: number, t = 0) { if (this.walk) this.walk.hold = { f, s, t }; }

  /** Avanza f metros y se desplaza s metros a la derecha, chocando con los muros. */
  private walkBy(f: number, s: number) {
    const w = this.walk;
    if (!w) return;
    const lv = this.ed.project.levels[w.level];
    if (!lv) { this.stopWalk(); return; }
    const c = Math.cos(w.yaw), sn = Math.sin(w.yaw);
    // pasos cortos para no atravesar muros delgados
    const n = Math.max(1, Math.ceil(Math.hypot(f, s) / (BODY * 0.8)));
    let p = { x: w.x, y: w.y };
    for (let i = 0; i < n; i++) p = collide(lv, { x: p.x + (c * f - sn * s) / n, y: p.y + (sn * f + c * s) / n });
    w.x = p.x; w.y = p.y;
    this.dirty = true;
  }

  private walkStep(dt: number) {
    const w = this.walk!, k = w.keys, h = w.hold;
    const run = k.has("shift") ? 2.2 : 1;
    const f = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0) + h.f;
    const s = (k.has("d") ? 1 : 0) - (k.has("a") ? 1 : 0) + h.s;
    const t = (k.has("arrowright") || k.has("e") ? 1 : 0) - (k.has("arrowleft") || k.has("q") ? 1 : 0) + h.t;
    if (t) { w.yaw += t * 1.6 * dt; this.dirty = true; }
    if (f || s) this.walkBy(f * 1.5 * run * dt, s * 1.2 * run * dt);
    const lv = this.ed.project.levels[w.level];
    if (lv) {
      const target = floorAt(lv, w, gradeLevel(this.ed.project) + (this.terrain ? this.terrain.at(w) : 0), w.level === 0) + EYE;
      if (Math.abs(target - w.eye) > 1e-3) { w.eye += Math.sign(target - w.eye) * Math.min(Math.abs(target - w.eye), 2 * dt); this.dirty = true; }
    }
    // puertas abiertas a menos de 1.8 m (en el nivel por el que se camina)
    for (const ch of this.group.children) {
      const d = ch.userData.door as { x: number; y: number; level: number } | undefined;
      if (!d) continue;
      const vis = !(d.level === w.level && Math.hypot(d.x - w.x, d.y - w.y) < 1.8);
      if (ch.visible !== vis) { ch.visible = vis; this.dirty = true; }
    }
    if (this.dirty) this.walkCamera();
  }

  private walkCamera() {
    const w = this.walk!;
    this.cam.position.set(w.x, w.eye, w.y);
    this.cam.lookAt(w.x + Math.cos(w.yaw) * Math.cos(w.pitch), w.eye + Math.sin(w.pitch), w.y + Math.sin(w.yaw) * Math.cos(w.pitch));
    this.dirty = true;
  }

  fit() {
    this.stopWalk();
    const b = projectBounds(this.ed);
    this.fitEmpty = !b.solid;
    const cx = (b.x0 + b.x1) / 2, cz = (b.y0 + b.y1) / 2;
    const top = Math.max(...this.ed.project.levels.map((l) => l.elev)) + 3;
    const r = Math.max(b.x1 - b.x0, b.y1 - b.y0, top * 1.5);
    this.ctl.target.set(cx, top / 3, cz);
    this.cam.position.set(cx + r * 1.0, top / 3 + r * (this.realistic ? 0.55 : 1.1), cz + r * 1.3);
    // que no se corte el modelo en proyectos grandes
    this.cam.far = Math.max(500, r * 12); this.cam.near = Math.max(0.05, r / 5000); this.cam.updateProjectionMatrix();
    this.ctl.maxDistance = Math.max(this.ctl.maxDistance, r * 6);
    this.ctl.update();
    this.dirty = true;
  }
}

/**
 * Extensión de lo que se ve en 3D en todos los niveles. Las líneas, cotas y textos (por ejemplo un DWG
 * importado, que puede ser enorme o tener restos a kilómetros) no salen en 3D: solo cuentan si no hay nada más.
 */
export function projectBounds(ed: Editor) {
  const pts = ed.project.levels.flatMap(solidPts);
  if (pts.length) {
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), mg = 1.5;
    return { x0: Math.min(...xs) - mg, y0: Math.min(...ys) - mg, x1: Math.max(...xs) + mg, y1: Math.max(...ys) + mg, solid: true };
  }
  const bs = ed.project.levels.map((l) => bounds(l, [], true));
  return {
    x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)),
    x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)), solid: false,
  };
}

