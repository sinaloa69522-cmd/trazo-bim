import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Escena compacta para el trazado de rayos: junta todas las mallas visibles en una por material.
 * El trazador guarda un material por malla; con cientos de mallas pasa de 255 y el índice de
 * material se lee mal (colores cruzados). Con una malla por material quedan unas pocas decenas
 * y además el árbol de búsqueda se construye más rápido.
 */
export function traceScene(src: THREE.Scene): THREE.Scene {
  src.updateMatrixWorld(true);
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  // vidrio de verdad para el trazador: deja pasar la luz y refleja según el ángulo
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xf4f8f8, transmission: 1, roughness: 0, metalness: 0, ior: 1.52, thickness: 0.006 });
  const add = (m0: THREE.Material, g: THREE.BufferGeometry) => {
    const m = m0.name === "glass" ? glass : m0;
    const l = parts.get(m);
    if (l) l.push(g); else parts.set(m, [g]);
  };
  const out = new THREE.Scene();
  src.traverseVisible((o) => {
    if ((o as THREE.Light).isLight && (o as THREE.DirectionalLight).isDirectionalLight) {
      const l = o as THREE.DirectionalLight, c = l.clone();
      c.position.setFromMatrixPosition(l.matrixWorld);
      c.target.position.setFromMatrixPosition(l.target.matrixWorld);
      out.add(c, c.target);
      return;
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    const mats = mesh.material;
    if (!mats || (!Array.isArray(mats) && (mats as THREE.Material).type === "ShaderMaterial")) return;
    let g = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone());
    const vc = !Array.isArray(mats) && (mats as THREE.MeshStandardMaterial).vertexColors;
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv" && !(vc && k === "color")) g.deleteAttribute(k);
    if (vc && !g.attributes.color) g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(mesh.matrixWorld);
    if (mesh.matrixWorld.determinant() < 0) flip(g);
    if (Array.isArray(mats) && g.groups.length) {
      for (const gr of g.groups) {
        const m = mats[gr.materialIndex ?? 0];
        if (m && m.visible) add(m, slice(g, gr.start, gr.count));
      }
    } else {
      const m = Array.isArray(mats) ? mats[0] : mats;
      g.clearGroups();
      if (m && m.visible) add(m, g);
    }
  });
  for (const [m, gs] of parts) {
    const g = gs.length === 1 ? gs[0] : mergeGeometries(gs, false);
    if (g) out.add(new THREE.Mesh(g, m));
  }
  out.updateMatrixWorld(true);
  return out;
}

/** Parte de una geometría sin índice: los vértices [start, start + count). */
function slice(g: THREE.BufferGeometry, start: number, count: number) {
  const r = new THREE.BufferGeometry();
  const n = Math.min(count, g.attributes.position.count - start);
  for (const k of ["position", "normal", "uv"]) {
    const a = g.attributes[k] as THREE.BufferAttribute;
    r.setAttribute(k, new THREE.BufferAttribute((a.array as Float32Array).slice(start * a.itemSize, (start + n) * a.itemSize), a.itemSize));
  }
  return r;
}

/** Un espejo invierte el sentido de los triángulos: se devuelven a su orden. */
function flip(g: THREE.BufferGeometry) {
  for (const k of ["position", "normal", "uv"]) {
    const a = g.attributes[k] as THREE.BufferAttribute, s = a.itemSize, arr = a.array as Float32Array;
    for (let i = 0; i + 2 < a.count; i += 3) for (let j = 0; j < s; j++) {
      const t = arr[(i + 1) * s + j]; arr[(i + 1) * s + j] = arr[(i + 2) * s + j]; arr[(i + 2) * s + j] = t;
    }
  }
}
