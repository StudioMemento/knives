import {expectedMesh} from './mesh-reference.mjs';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {createLightStage} from '../app/lib/lighting.ts';
import {LIGHT_ORDER,LIGHT_PRESETS} from '../app/lib/light-presets.ts';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {Euler,Group,Matrix4,Mesh,PerspectiveCamera,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {frameStage,placeProduct} from '../app/lib/orbit-stage.ts';
import {zoomProjection} from '../app/lib/optics.ts';
import {createState,rotateProduct} from '../app/lib/state.ts';
import {RAIL} from '../app/lib/choreography.ts';
import {shuffleConfiguration} from '../app/lib/shuffle.ts';
import {MeshDetail} from '../app/lib/mesh-detail.ts';
import {shadeSurfaces} from '../tools/assets/v84/normals.mjs';

// The compact profile lights every surface from one of six valid prefiltered atlases.
const compactStage=createLightStage(3,true);const lights=[];
compactStage.group.traverse(o=>{if(o.isLight)lights.push(o);});assert.equal(lights.length,0);
for(const preset of LIGHT_ORDER){
 compactStage.setPreset(preset);assert.equal(compactStage.power,LIGHT_PRESETS[preset].ringLight);
 for(const size of [128,256]){
  const packed=gunzipSync(await readFile(`public/studio/v84/${size}/${preset}.bin`));
  const pixels=3*size*4*size;
  assert.equal(packed.length,pixels*6,'RGB half float atlas size');
  // The channels are stored in byte planes. Positive IEEE half floats are ordered
  // by their bit pattern; 0x4580 is the studio softbox radiance ceiling of 5.5.
  let peak=0;
  for(let plane=0;plane<6;plane+=2){
   const low=plane*pixels,high=low+pixels;
   for(let i=0;i<pixels;i++)peak=Math.max(peak,packed[low+i]+256*packed[high+i]);
  }
  assert.ok(peak>0 && peak<=0x4580,`Unbounded or empty studio reflection: ${preset}/${size}`);
 }
}
compactStage.dispose();console.log('PASS — six compact HDR studios, no live lights and twelve validated HDR atlases');

const eye=new PerspectiveCamera(34,1,.05,80),model=new Group(),focus=new Vector3();
for(const aspect of [.46,.75,1,1.66,2.4,3.55]){
 const ringCenter=frameStage(eye,aspect,.14,.85);
 const cameraWorld=eye.matrixWorld.clone(),base=eye.projectionMatrix.clone();
 const rim=Array.from({length:64},(_,i)=>{
  const a=i*Math.PI/32;
  return new Vector3(RAIL.radius*Math.sin(a),RAIL.floorY-.019,RAIL.centerZ+RAIL.radius*Math.cos(a));
 });
 const resting=rim.map(p=>p.clone().project(eye));
 assert.ok(resting.every(p=>Math.abs(p.x)<.891&&p.y>-.701),'Ring outside initial framing');
 const anchor=new Vector3(.3,-.13,.06),x=.08,y=.17,depth=3.1;
 for(const zoom of [1,.8,1.4,2.8,1]){
  zoomProjection(eye,base,ringCenter,zoom);
  const lens=eye.projectionMatrix.clone(),pivot=new Vector3();
  for(const [i,p] of rim.entries()){
   const q=p.clone().project(eye),r=resting[i];
   assert.ok(Math.abs(q.x-ringCenter.x-zoom*(r.x-ringCenter.x))<1e-8);
   assert.ok(Math.abs(q.y-ringCenter.y-zoom*(r.y-ringCenter.y))<1e-8);
  }
  for(const [i,angle] of [-2.4,-.01,0,.8,2.7].entries()){
   model.quaternion.setFromEuler(new Euler(angle*.5,angle,-angle*.3));
   const offset=anchor.clone().applyQuaternion(model.quaternion);
   placeProduct(model,eye,offset,depth,x,y,focus);
   const world=model.localToWorld(anchor.clone()),screen=world.clone().project(eye);
   if(i===0)pivot.copy(world);
   assert.ok(world.distanceTo(pivot)<1e-8,'Local pivot translated during rotation');
   assert.ok(Math.abs(screen.x-x)<1e-8&&Math.abs(screen.y-y)<1e-8,'Section pivot moved on screen');
   assert.ok(Math.abs(world.applyMatrix4(eye.matrixWorldInverse).z+depth)<1e-8,'Section dolly during drag');
   assert.ok(eye.matrixWorld.equals(cameraWorld)&&eye.projectionMatrix.equals(lens),'Drag moved the stage');
  }
 }
}
console.log('PASS — centred FOV zoom, rigid stage mount and pinned chapter pivots across six aspect ratios');
const state=createState();
state.view='clip';state.zoom=2.15;state.focus=[.042,.016,.005];state.orbit=12;
rotateProduct(state,.83,-.47);
for(let i=0;i<180;i++){
 const before=structuredClone(state.configs),light=state.lightPreset;
 const camera=structuredClone([state.zoom,state.rotation.toArray(),state.view,state.focus,state.orbit,state.target,state.knifeDestination]);
 shuffleConfiguration(state,()=>((i*73)%179)/179);
 assert.notEqual(state.lightPreset,light);
 assert.deepEqual([state.zoom,state.rotation.toArray(),state.view,state.focus,state.orbit,state.target,state.knifeDestination],camera);
 for(const role of ['blade','handle','metals'])for(const kind of ['color','style']){
  assert.notEqual(state.configs[0][role][kind],before[0][role][kind]);
  assert.ok(state.configs[0][role][kind]>=0&&state.configs[0][role][kind]<6);
 }
 assert.deepEqual(state.configs.slice(1),before.slice(1));
}
// Two coplanar blade patches share an edge across a UV seam. The perpendicular
// return next to them must keep a separate normal even at a shared source index.
const data={POSITION:Float32Array.from([0,0,0,1,0,0,0,1,0,1,0,0,1,1,0,0,1,0,0,0,1]),
 TEXCOORD_0:Float32Array.from([0,0,1,0,0,1,.1,.1,.9,.9,.3,.8,0,0]),
 NORMAL:Float32Array.from({length:21},(_,i)=>i%3===2?1:0),TANGENT:Float32Array.from({length:28},(_,i)=>i%4===0||i%4===3?1:0)};
const mesh=shadeSurfaces(data,new Uint32Array([0,1,2,3,4,5,1,0,6]),'blade');
const corner=i=>Array.from(mesh.data.NORMAL.subarray(mesh.indices[i]*3,mesh.indices[i]*3+3));
assert.deepEqual(corner(1),corner(3));assert.deepEqual(corner(2),corner(5));
assert.ok(Math.abs(corner(1)[2]-1)<1e-7&&Math.abs(corner(6)[1]-1)<1e-7);
assert.notEqual(mesh.indices[1],mesh.indices[6]);

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function parse(url){
 const bytes=await readFile((url.startsWith('/models/v72/')?'tools/source':'public')+url);
 return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
}
const manifest=JSON.parse(await readFile('public/models/v84/manifest.json'));
assert.equal(manifest.models.length,5);
const meshes=root=>{const out=[];root.traverse(m=>{if(m instanceof Mesh)out.push(m);});return out;};
function keys(g) {
 const p=g.attributes.position,u=g.attributes.uv,t=g.attributes.tangent;
 return Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i),u.getX(i),u.getY(i),Math.sign(t.getW(i))].join('/'));
}
function faces(g,ids) {
 const out=new Set();
 for(let i=0;i<g.index.count;i+=3){
  const tri=[ids[g.index.getX(i)],ids[g.index.getX(i+1)],ids[g.index.getX(i+2)]];
  const a=tri.indexOf(tri.reduce((x,y)=>x<y?x:y));
  out.add(tri[a]+';'+tri[(a+1)%3]+';'+tri[(a+2)%3]);
 }
 return out;
}
function plateDeviation(g){
 const p=g.attributes.position,n=g.attributes.normal,index=g.index;
 const a=new Vector3(),b=new Vector3(),c=new Vector3(),axis=new Vector3(),vertex=new Vector3();
 let largest=0,maxAngle=0,tested=0;
 function face(i){
  a.fromBufferAttribute(p,index.getX(i));b.fromBufferAttribute(p,index.getX(i+1)).sub(a);
  c.fromBufferAttribute(p,index.getX(i+2)).sub(a);return b.cross(c);
 }
 for(let i=0;i<index.count;i+=3){
  const area=face(i).length();
  if(area>largest){largest=area;axis.copy(b).normalize();}
 }
 for(let i=0;i<index.count;i+=3){
  const area=face(i).length();
  if(area<largest*.0003||Math.abs(b.multiplyScalar(1/area).dot(axis))<Math.cos(.035*Math.PI/180))continue;
  for(let j=0;j<3;j++){
   vertex.fromBufferAttribute(n,index.getX(i+j)).normalize();
   maxAngle=Math.max(maxAngle,b.angleTo(vertex)*180/Math.PI);tested++;
  }
 }
 assert.ok(tested>1000);
 return maxAngle;
}
const a=new Vector3(),b=new Vector3(),c=new Vector3(),n=new Vector3(),t=new Vector3();
for(const meta of manifest.models){
 const [old,stage]=await Promise.all([parse('/models/v72/'+meta.id.toLowerCase()+'.glb'),parse(meta.url)]);
 const prior=new Map(meshes(old.scene).map(m=>[m.name,expectedMesh(m)]));
 const parts=meshes(stage.scene);
 for(const m of parts.filter(m=>/^EDGE__handle_[LR]__/.test(m.name))) {const d=plateDeviation(m.geometry);console.log(m.name,"Stage flat error",d.toFixed(5));assert.ok(d<.09);}
 const lod=new MeshDetail(meta.detail,parse);
 for(const m of parts)lod.register(m,new Matrix4());
 for(let i=0;i<2000&&!lod.active;i++){lod.update(true,performance.now());await delay(2);}
 assert.ok(lod.active,'Optional detail failed for '+meta.id);
 let count=0,maxOrthogonalError=0;
 for(const m of parts){
  count+=m.geometry.index.count/3;
  const g=m.geometry,source=prior.get(m.name).geometry;
  if(/^EDGE__handle_[LR]__/.test(m.name)){const d=plateDeviation(g);console.log(m.name,"Inspect flat error",d.toFixed(5));assert.ok(d<.09);}
  const sig=faces(g,keys(g)),base=faces(source,keys(source));
  for(const key of sig)assert.ok(base.has(key),'Changed positions, winding or UVs in '+m.name);
  // Source can contain repeated or zero-area faces already cleaned by V73.
  if(!/__(blade|handle_[LR]|liner_[LR]|clip|clip_front|clip_edge|clip_back|tail_loop)__/.test(m.name))continue;
  const p=g.attributes.position,ns=g.attributes.normal,ts=g.attributes.tangent;
  for(let i=0;i<p.count;i++){
   n.fromBufferAttribute(ns,i);t.fromBufferAttribute(ts,i);
   maxOrthogonalError=Math.max(maxOrthogonalError,Math.abs(n.dot(t)));
   assert.ok(Number.isFinite(n.length())&&Math.abs(n.length()-1)<.001);
  }
  for(let i=0;i<g.index.count;i+=3){
   const ia=g.index.getX(i),ib=g.index.getX(i+1),ic=g.index.getX(i+2);
   a.fromBufferAttribute(p,ia);b.fromBufferAttribute(p,ib).sub(a);c.fromBufferAttribute(p,ic).sub(a);b.cross(c).normalize();
   for(const v of [ia,ib,ic])assert.ok(b.dot(n.fromBufferAttribute(ns,v))>=-.0002,'Inverted shading at '+m.name);
  }
 }
 assert.equal(count,meta.inspectionTriangles);assert.ok(maxOrthogonalError<.0004);
 lod.dispose();console.log(meta.id+': full-detail topology, UVs, winding and normal frames verified.');
}
