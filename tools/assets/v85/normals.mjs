// Compute shading fans in position space independently of UV islands.
export function shadeSurfaces(data, indices, role, lockPlateFlats = false, detectPlanes = true) {
  const pos = data.POSITION;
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
    // Keep distinct long planes separate even at a shallow angle. Tiny
    // transitions remain smooth along rounded contours.
    if(role==='blade' && alignment<.9969 && Math.max(faces[Math.floor(a/3)].area,faces[Math.floor(c/3)].area)>1.5e-6)continue;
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
  // Project broad coplanar sheets onto their own weighted axis. A vertex at
  // a shallow design crease must not bend either sheet across its triangles.
  const flatMap=new Map(), buckets=new Map();
  // Small curved patches on TRIS are a split surface. A single facet
  // there occupies a large area of its own patch but is not a broad flat.
  if(detectPlanes && (role!=='metals' || faces.length>140)){
    const total=faces.reduce((s,f)=>s+f.area,0);
    for(const [i,f] of faces.entries()){
      if(!f.area)continue;
      const key=f.normal.map(x=>Math.round(x*330)).join('/');
      let b=buckets.get(key);
      if(!b){b={area:0,normal:[0,0,0],items:[]};buckets.set(key,b);}
      b.items.push(i);b.area+=f.area;
      for(let j=0;j<3;j++)b.normal[j]+=f.normal[j]*f.area;
    }
    const candidates=[...buckets.values()].filter(b=>role==='metals'?
      b.area>total*.043&&b.items.length>=5:b.area>total*.018).sort((a,b)=>b.area-a.area);
    const planes=[];
    const dot=(u,v)=>u[0]*v[0]+u[1]*v[1]+u[2]*v[2];
    const unit=v=>v.map(x=>x/Math.hypot(...v));
    // Adjacent triangles exported with small angular jitter must not create
    // different highlights on what should read as one uninterrupted surface.
    for(const b of candidates){
      const axis=unit(b.normal);
      const near=planes.find(group=>dot(axis,group.axis)>(role==='blade'?.99993:.999998));
      if(near){
       near.items.push(...b.items);
       for(let j=0;j<3;j++)near.normal[j]+=b.normal[j];
       near.axis=unit(near.normal);
      }else planes.push({...b,axis});
    }
    const fans=new Map();
    for(const p of planes)for(const i of p.items)flatMap.set(i,p.axis);
    for(const [i,f] of faces.entries()){
      if(!flatMap.has(i))for(const p of planes)if(dot(f.normal,p.axis)>.9999976){flatMap.set(i,p.axis);break;}
      if(!flatMap.has(i))continue;
      for(let j=0;j<3;j++){
       const fan=root(3*i+j),p=fans.get(fan);
       if(!p||p.area<f.area)fans.set(fan,{area:f.area,axis:flatMap.get(i)});
      }
    }
    // Carry a plane's normal across the shared edge when the next face is
    // a continuation. A distinct facet keeps its own normal on both corners.
    for(const [fan,p] of fans)plateFans.set(fan,p.axis);
  }
  const out={POSITION:[],NORMAL:[]}, lookup=new Map(), elements=new Uint32Array(indices.length);
  for (let i=0;i<indices.length;i++) {
    const vertex=indices[i], fan=root(i), face=Math.floor(i/3);
    let n=Array.from(sums.subarray(fan*3,fan*3+3));
    const len=Math.hypot(...n);
    n=len>0?n.map(x=>x/len):Array.from(data.NORMAL.subarray(vertex*3,vertex*3+3));
    const geometric=faces[face].normal,axis=plateFans.get(fan);
    if(flatMap.has(face))n=flatMap.get(face);
    else if(axis && (lockPlateFlats || geometric.reduce((a,x,j)=>a+x*axis[j],0)>.9992))n=axis;
    if((!flatMap.has(face)&&breaks.has(i))||geometric.reduce((dot,v,k)=>dot+v*n[k],0)<.42)n=geometric;
    // Share vertices only when both the point and the final shading normal match.
    const key=vertexIds[vertex]+'/'+n.map(v=>Math.round(v*1e6)).join('/');
    if (!lookup.has(key)) {
      lookup.set(key,out.NORMAL.length/3);
      out.POSITION.push(...pos.subarray(vertex*3,vertex*3+3));out.NORMAL.push(...n);
    }
    elements[i]=lookup.get(key);
  }
  return {data:{POSITION:Float32Array.from(out.POSITION),NORMAL:Float32Array.from(out.NORMAL)},indices:elements,lockedFaces:flatMap.size};
}
