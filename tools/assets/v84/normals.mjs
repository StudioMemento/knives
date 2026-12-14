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
  const threshold = Math.cos((role === 'blade' ? 23 : 34) * Math.PI / 180);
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
    const alignment=n[0]*m[0]+n[1]*m[1]+n[2]*m[2];
    if (alignment < threshold) continue;
    // Keep the bevel break on broad panels. A narrow, curved side wall is
    // allowed to smooth across its UV islands even if a flat panel is nearby.
    if(role==='blade' && Math.max(Math.abs(n[1]),Math.abs(m[1]))>.973 &&
       Math.abs(n[1]-m[1])>.0015 && alignment<.9962)continue;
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
    const flat = role==='blade' && Math.abs(face.normal[1])>.999995;
    const weight = angle * Math.pow(face.area,role==='blade'?.44:.25) * (flat ? 22 : 1);
    for(let j=0;j<3;j++) sums[k+j] += face.normal[j]*weight;
  }
  // Some creases end inside a fan and can be reconnected through the
  // opposite side of the vertex. Split only the offending corner pair.
  const breaks=new Set();
  for(const uses of edges.values()){
    if(uses.length!==2)continue;
    const [[a,b],[c,d]]=uses;
    const A=faces[Math.floor(a/3)],B=faces[Math.floor(c/3)];
    if(A.normal.reduce((sum,x,j)=>sum+x*B.normal[j],0)>.59)continue;
    if(root(a)===root(d)||root(b)===root(c)){
      const cut=A.area<B.area?[a,b]:[c,d];for(const k of cut)breaks.add(k);
    }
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
    const singular=breaks.has(i)||geometric.reduce((dot,v,k)=>dot+v*n[k],0)<.25;
    // Preserve handedness and UV cuts, merge redundant tangent splits.
    const key=[fan,uv[2*vertex],uv[2*vertex+1],Math.sign(data.TANGENT[4*vertex+3])].join('/')+(singular?'/'+face:'');
    if (!lookup.has(key)) {
      if(singular)n=geometric;
      const old=data.TANGENT.subarray(vertex*4,vertex*4+4);
      const d=old[0]*n[0]+old[1]*n[1]+old[2]*n[2];
      let t=n.map((x,j)=>old[j]-x*d), m=Math.hypot(...t);
      if (m<1e-8) { t=Math.abs(n[0])<.9?[0,n[2],-n[1]]:[-n[2],0,n[0]]; m=Math.hypot(...t); }
      lookup.set(key,out.NORMAL.length/3);
      out.POSITION.push(...pos.subarray(vertex*3,vertex*3+3));out.NORMAL.push(...n);
      out.TEXCOORD_0.push(...uv.subarray(vertex*2,vertex*2+2));out.TANGENT.push(...t.map(x=>x/m),old[3]<0?-1:1);
    }
    elements[i]=lookup.get(key);
  }
  // Rebuild a UV-consistent tangent within each signed chart, then
  // Gram-Schmidt project it into the final weighted normal plane.
  const tan=new Float64Array(out.POSITION.length), P=out.POSITION,U=out.TEXCOORD_0;
  for(let i=0;i<elements.length;i+=3){
    const a=elements[i],b=elements[i+1],c=elements[i+2];
    const v1=U[b*2+1]-U[a*2+1],v2=U[c*2+1]-U[a*2+1];
    const det=(U[b*2]-U[a*2])*v2-(U[c*2]-U[a*2])*v1;
    if(Math.abs(det)<1e-14)continue;
    const d=[0,1,2].map(j=>(P[b*3+j]-P[a*3+j])*v2-(P[c*3+j]-P[a*3+j])*v1);
    const q=Math.sign(det)/(Math.hypot(...d)||1);
    for(const v of [a,b,c])for(let j=0;j<3;j++)tan[v*3+j]+=d[j]*q;
  }
  for(let i=0;i<tan.length;i+=3){
    const n=out.NORMAL, dot=n[i]*tan[i]+n[i+1]*tan[i+1]+n[i+2]*tan[i+2];
    for(let j=i;j<i+3;j++)tan[j]-=n[j]*dot;
    const len=Math.hypot(tan[i],tan[i+1],tan[i+2]);
    if(len>1e-7)for(let k=0;k<3;k++)out.TANGENT[4*i/3+k]=tan[i+k]/len;
  }
  return {data:Object.fromEntries(Object.entries(out).map(([k,v])=>[k,Float32Array.from(v)])), indices:elements};
}
