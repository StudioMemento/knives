// Build smoothing fans on manifold edges in position space. UV islands and mirrored
// tangent charts keep their own vertices. Faces meeting only at a point never mix.
export function shadeSurfaces(data, indices, role, lockPlateFlats = false) {
  const pos = data.POSITION, uv = data.TEXCOORD_0;
  const positions = new Map(), vertexIds = new Uint32Array(pos.length / 3);
  for (let i = 0; i < vertexIds.length; i++) {
    const key = pos.subarray(3*i, 3*i+3).join('/');
    if (!positions.has(key)) positions.set(key, positions.size);
    vertexIds[i] = positions.get(key);
  }
  const parents = Uint32Array.from(indices, (_, i) => i);
  function root(i) {
    while (parents[i] !== i) { parents[i] = parents[parents[i]]; i = parents[i]; }
    return i;
  }
  const faces = [], edges = new Map();
  const threshold = Math.cos((role === 'blade' ? 8 : 35) * Math.PI / 180);
  for (let i = 0; i < indices.length; i += 3) {
    const corners = indices.subarray(i, i + 3);
    const [a,b,c] = Array.from(corners, v => pos.subarray(3*v, 3*v+3));
    const ab = Array.from(b, (x,k) => x-a[k]), ac = Array.from(c, (x,k) => x-a[k]);
    const n = [ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]];
    const length = Math.hypot(...n);
    faces.push({normal:n.map(x => x/(length || 1)), area:length});
    if (!length) continue;
    for (let j = 0; j < 3; j++) {
      const first = i+j, second = i+(j+1)%3;
      const x = vertexIds[indices[first]], y = vertexIds[indices[second]];
      const key = Math.min(x,y)*vertexIds.length + Math.max(x,y);
      const uses = edges.get(key) || [];
      uses.push([first,second]); edges.set(key,uses);
    }
  }
  for (const uses of edges.values()) {
    if (uses.length !== 2) continue;
    const [[a,b],[c,d]] = uses;
    if (vertexIds[indices[a]] !== vertexIds[indices[d]]) continue;
    const n = faces[Math.floor(a/3)].normal, m = faces[Math.floor(c/3)].normal;
    if (n[0]*m[0]+n[1]*m[1]+n[2]*m[2] < threshold) continue;
    parents[root(a)] = root(d); parents[root(b)] = root(c);
  }
  // Edge has two parallel milled faces. A bevel may share their smoothing fan,
  // but must not tilt the normal across the large triangles spanning the holes.
  const plateFans = new Map();
  if (lockPlateFlats) {
    const axis = faces.reduce((best, face) => face.area > best.area ? face : best).normal;
    const coplanar = Math.cos(.12 * Math.PI / 180);
    const sum = [0, 0, 0];
    const flatFaces = [];
    for (const [i, face] of faces.entries()) {
      const alignment = face.normal.reduce((a, x, k) => a + x * axis[k], 0);
      if (Math.abs(alignment) < coplanar || !face.area) continue;
      const side = Math.sign(alignment);
      for (let k=0; k<3; k++) sum[k] += side * face.area * face.normal[k];
      flatFaces.push([i, side]);
    }
    const length = Math.hypot(...sum);
    for (const [i, side] of flatFaces) {
      const normal = sum.map(x => side * x / length);
      for (let k=0; k<3; k++) plateFans.set(root(3*i+k), normal);
    }
  }
  const sums = new Float64Array(indices.length*3);
  for (let i = 0; i < indices.length; i++) {
    const face = faces[Math.floor(i/3)], k = root(i)*3;
    const tri = i-i%3, a=indices[i]*3, b=indices[tri+(i+1)%3]*3, c=indices[tri+(i+2)%3]*3;
    let du=0,dv=0,dot=0;
    for (let j=0;j<3;j++) { const u=pos[b+j]-pos[a+j], v=pos[c+j]-pos[a+j]; du+=u*u;dv+=v*v;dot+=u*v; }
    const angle=Math.acos(Math.max(-1,Math.min(1,dot/(Math.sqrt(du*dv)||1))));
    // Angle weighting makes the flat divide independent of its triangulation.
    // A sublinear area weight keeps broad flats from inheriting the bevel normal.
    const weight = angle * Math.sqrt(face.area);
    for(let j=0;j<3;j++) sums[k+j] += face.normal[j]*weight;
  }
  const out={POSITION:[],NORMAL:[],TEXCOORD_0:[],TANGENT:[]}, lookup=new Map(), elements=new Uint32Array(indices.length);
  for (let i=0;i<indices.length;i++) {
    const vertex=indices[i], fan=root(i), face=Math.floor(i/3);
    let n=Array.from(sums.subarray(fan*3,fan*3+3));
    const len=Math.hypot(...n);
    n=len>0?n.map(x=>x/len):Array.from(data.NORMAL.subarray(vertex*3,vertex*3+3));
    n = plateFans.get(fan) ?? n;
    const geometric=faces[face].normal;
    // At a folded pole a long fan can wind past 90° in small increments.
    // Split only that corner when its interpolated normal would point into the face.
    const singular=geometric.reduce((dot,v,k)=>dot+v*n[k],0)<.055;
    const key=vertex+'/'+fan+(singular?'/'+face:'');
    if (!lookup.has(key)) {
      if(singular)n=geometric;
      const old=data.TANGENT.subarray(vertex*4,vertex*4+4);
      const d=old[0]*n[0]+old[1]*n[1]+old[2]*n[2];
      let t=n.map((x,j)=>old[j]-x*d), m=Math.hypot(...t);
      if (m<1e-8) { t=Math.abs(n[0])<.9?[0,n[2],-n[1]]:[-n[2],0,n[0]]; m=Math.hypot(...t); }
      lookup.set(key,out.NORMAL.length/3);
      out.POSITION.push(...pos.subarray(vertex*3,vertex*3+3));out.NORMAL.push(...n);
      out.TEXCOORD_0.push(...uv.subarray(vertex*2,vertex*2+2));out.TANGENT.push(...t.map(x=>x/m),old[3]);
    }
    elements[i]=lookup.get(key);
  }
  return {data:Object.fromEntries(Object.entries(out).map(([k,v])=>[k,Float32Array.from(v)])), indices:elements};
}
