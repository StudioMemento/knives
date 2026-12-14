import {MeshoptSimplifier} from 'meshoptimizer';



const lanes = {POSITION: 3, NORMAL: 3};
function compact(data, remap, count) {
  return Object.fromEntries(Object.entries(data).map(([name, values]) => {
    const size = lanes[name], out = new Float32Array(count * size);
    for (let i = 0; i < remap.length; i++) {
      const dest = remap[i];
      if (dest !== 0xffffffff) out.set(values.subarray(i * size, (i + 1) * size), dest * size);
    }
    return [name, out];
  }));
}
export {compact};
function faceVector(p, a, b, c) {
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
export function clean(data, indices) {
  const vertices = data.POSITION.length / 3;
  const ids = new Uint32Array(vertices), keys = new Map();
  // Weld duplicate atlas splits without changing final normals.
  for (let i = 0; i < vertices; i++) {
    const values = [];
    for (const [name, size] of Object.entries(lanes)) values.push(...data[name].subarray(i * size, (i + 1) * size));
    const key = values.join('/');
    if (!keys.has(key)) keys.set(key, i);
    ids[i] = keys.get(key);
  }
  const seen = new Set(), kept = [];
  let zeroArea = 0, duplicates = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = ids[indices[i]], b = ids[indices[i + 1]], c = ids[indices[i + 2]];
    if (faceVector(data.POSITION, a, b, c).every(x => x === 0)) {zeroArea++; continue;}
    const key = a < b && a < c ? `${a}/${b}/${c}` : b < c ? `${b}/${c}/${a}` : `${c}/${a}/${b}`;
    if (seen.has(key)) {duplicates++; continue;}
    seen.add(key); kept.push(a, b, c);
  }
  const faces = Uint32Array.from(kept);
  const [remap, count] = MeshoptSimplifier.compactMesh(faces);
  return {data: compact(data, remap, count), indices: faces, removedVertices: vertices - count, zeroArea, duplicates};
}
