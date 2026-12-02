import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {Matrix4,Mesh,PerspectiveCamera,Quaternion,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {orbitCamera,stationPose} from '../app/lib/orbit-stage.ts';
import {createState,KNIVES} from '../app/lib/state.ts';
import {shuffleConfiguration} from '../app/lib/shuffle.ts';
import {MeshDetail} from '../app/lib/mesh-detail.ts';
import {shadeSurfaces} from '../tools/assets/v74/normals.mjs';

const eye=new PerspectiveCamera(34,1.66,.05,80);
const shot={target:new Vector3(),rotation:new Quaternion(),distance:5};
const fixed=KNIVES.map((_,i)=>stationPose(i).position);
for(const phase of [-5,-.5,0,.49999,.50001,4.99999,5,7.25]){
 const focus=orbitCamera(eye,phase,shot,shot,.04).focus;
 const initial=eye.position.clone(),orientation=eye.quaternion.clone();
 orbitCamera(eye,phase+5,shot,shot,.04);
 assert.ok(eye.position.distanceTo(initial)<1e-8);
 assert.ok(1-Math.abs(eye.quaternion.dot(orientation))<1e-9);
 const coordinate=focus.clone().project(eye);
 assert.ok(Math.abs(coordinate.x)<1e-8&&Math.abs(coordinate.y-.04)<1e-8);
 if(Number.isInteger(phase)) assert.ok(focus.distanceTo(fixed[(phase%5+5)%5])<1e-8);
 for(let i=0;i<5;i++)assert.deepEqual(stationPose(i).position,fixed[i]);
}
orbitCamera(eye,.49999,shot,shot,0);const mid=eye.position.clone();orbitCamera(eye,.50001,shot,shot,0);
assert.ok(mid.distanceTo(eye.position)<.001);
const state=createState();
for(let i=0;i<180;i++){
 const before=structuredClone(state.configs),angle=state.cameraAngle,light=state.lightPreset;
 shuffleConfiguration(state,()=>((i*73)%179)/179);
 assert.notEqual(state.lightPreset,light);assert.notEqual(state.cameraAngle,angle);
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
 const bytes=await readFile('public'+url);
 return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
}
const manifest=JSON.parse(await readFile('public/models/v74/manifest.json'));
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
const a=new Vector3(),b=new Vector3(),c=new Vector3(),n=new Vector3(),t=new Vector3();
for(const meta of manifest.models){
 const [old,stage]=await Promise.all([parse('/models/v72/'+meta.id.toLowerCase()+'.glb'),parse(meta.url)]);
 const prior=new Map(meshes(old.scene).map(m=>[m.name,m]));
 const parts=meshes(stage.scene),lod=new MeshDetail(meta.detail,parse);
 for(const m of parts)lod.register(m,new Matrix4());
 for(let i=0;i<2000&&!lod.active;i++){lod.update(true,performance.now());await delay(2);}
 assert.ok(lod.active,'Optional detail failed for '+meta.id);
 let count=0,maxOrthogonalError=0;
 for(const m of parts){
  count+=m.geometry.index.count/3;
  const g=m.geometry,source=prior.get(m.name).geometry;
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
