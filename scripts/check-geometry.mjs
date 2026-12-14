import {expectedMesh} from './mesh-reference.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Matrix4,Mesh,MeshPhysicalMaterial,Vector3,AnimationMixer,LoopOnce} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {addStockCoordinates} from '../app/lib/mesh-detail.ts';
import {AssembledHardware,ProductBatches} from '../app/lib/assembled-hardware.ts';
import {createExplosion,sampleExplosion} from '../app/lib/explosion.ts';

globalThis.window={setTimeout,clearTimeout};
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const manifest=JSON.parse(await readFile('public/models/v85/manifest.json'));
async function parse(url) {
 const bytes=await readFile((url.startsWith('/models/v72/')?'tools/source':'public')+url);
 return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
}
const meshesOf=root=>{const output=[];root.traverse(n=>{if(n instanceof Mesh)output.push(n);});return output;};
const triangles=g=>g.index.count/3;
const sum=meshes=>meshes.reduce((n,m)=>n+triangles(m.geometry),0);
const positionKey=(g,i)=>{
 const p=g.attributes.position;
 return [p.getX(i),p.getY(i),p.getZ(i)].join('/');
};
function meshSignature(g,ids) {
 const keys=[];
 for (let i=0;i<g.index.count;i+=3) {
  const a=ids[g.index.getX(i)],b=ids[g.index.getX(i+1)],c=ids[g.index.getX(i+2)];
  const key=a<b&&a<c?[a,b,c]:b<c?[b,c,a]:[c,a,b];
  keys.push(key.join('/'));
 }
 return createHash('sha256').update([...new Set(keys)].sort().join(';')).digest('hex');
}
function geometryCheck(source,candidate) {
 const vertices=source.attributes.position.count, buckets=new Map(), baselineIds=[];
 for(let i=0;i<vertices;i++){
  const key=positionKey(source,i);
  if(!buckets.has(key)) buckets.set(key,{id:buckets.size,items:[]});
  const bucket=buckets.get(key);bucket.items.push(i);baselineIds.push(bucket.id);
 }
 const ids=[], a=new Vector3(),b=new Vector3(),c=new Vector3(),d=new Vector3();let maxAngle=0;
 for(let i=0;i<candidate.attributes.position.count;i++){
  const bucket=buckets.get(positionKey(candidate,i));assert.ok(bucket,'Exported position changed');ids.push(bucket.id);
  a.fromBufferAttribute(candidate.attributes.normal,i);b.fromBufferAttribute(candidate.attributes.tangent,i);
  assert.ok(Math.abs(a.dot(b))<.00025&&Math.abs(b.length()-1)<.0001);
  let angle=Infinity;
  for(const j of bucket.items){
   c.fromBufferAttribute(source.attributes.normal,j);
   angle=Math.min(angle,a.angleTo(c));
  }
  maxAngle=Math.max(maxAngle,angle*180/Math.PI);
 }
 assert.ok(maxAngle<.012,'Normal packing exceeded its angular tolerance: '+maxAngle);
 assert.equal(meshSignature(source,baselineIds),meshSignature(candidate,ids),'Full oriented triangle set changed');
 for(let i=0;i<candidate.index.count;i+=3){
  const ix=[candidate.index.getX(i),candidate.index.getX(i+1),candidate.index.getX(i+2)];
  assert.ok(ix.every(k=>k>=0&&k<ids.length));
  a.fromBufferAttribute(candidate.attributes.position,ix[0]);b.fromBufferAttribute(candidate.attributes.position,ix[1]);c.fromBufferAttribute(candidate.attributes.position,ix[2]);
  b.sub(a).cross(c.sub(a));assert.ok(b.lengthSq()>0,'Degenerate triangle');b.normalize();
  for(const k of ix)assert.ok(b.dot(d.fromBufferAttribute(candidate.attributes.normal,k))>=-.00015,'Inverted shading normal');
 }
 return maxAngle;
}
for(const meta of manifest.models){
 const [old,stage]=await Promise.all([parse(meta.url.replace('/v85/','/v72/')),parse(meta.url)]);
 const original=new Map(meshesOf(old.scene).map(m=>[m.name,expectedMesh(m)])), meshes=meshesOf(stage.scene);
 assert.equal(meshes.length,original.size);assert.equal(sum(meshes),meta.triangles);
 assert.deepEqual(stage.parser.json.nodes,old.parser.json.nodes);
 for(const c of old.animations){const next=stage.animations.find(k=>k.name===c.name);assert.equal(next.tracks.length,c.tracks.length);
  for(let i=0;i<c.tracks.length;i++){assert.equal(next.tracks[i].name,c.tracks[i].name);assert.deepEqual(next.tracks[i].times,c.tracks[i].times);assert.deepEqual(next.tracks[i].values,c.tracks[i].values);}}
 const bound=new Map(),shared=new Map();let angle=0;
 stage.scene.updateMatrixWorld(true);
 const toRoot=stage.scene.matrixWorld.clone().invert();
 for(const m of meshes){
  const rest=new Matrix4().multiplyMatrices(toRoot,m.matrixWorld);bound.set(m.name,rest);assert.deepEqual(Object.keys(m.geometry.attributes).sort(),['normal','position']);
  addStockCoordinates(m.geometry,rest,m.name);m.userData.surface=m.userData.materialRole;
  const key=m.userData.surface==='metals'&&meta.id==='TRIS'&&m.name.includes('__clip_back__')?'transmitting':m.userData.surface;
  if(!shared.has(key))shared.set(key,new MeshPhysicalMaterial({transmission:key==='transmitting'?.5:0}));m.material=shared.get(key);
  const stock=m.geometry.attributes.stock;
  const a=new Vector3(),b=new Vector3();
  for(let i=0;i<stock.count;i++){
   a.fromBufferAttribute(m.geometry.attributes.position,i).applyMatrix4(rest).multiplyScalar(1000);
   b.fromBufferAttribute(stock,i);assert.ok(a.distanceTo(b)<.00002);
  }
  assert.ok(!m.geometry.hasAttribute('uv1'));angle=Math.max(angle,geometryCheck(original.get(m.name).geometry,m.geometry));
 }
 const hardware=new AssembledHardware(stage.scene,meshes);
 const mixer=new AnimationMixer(stage.scene),clip=stage.animations.find(c=>c.name===meta.motion.openCloseClip);
 const open=mixer.clipAction(clip);open.setLoop(LoopOnce,1);open.play();open.paused=true;
 const parts=createExplosion(stage.scene,stage.animations.find(c=>c.name===meta.motion.explodeClip),meta.motion.explodePeakTime);
 open.time=0;mixer.update(0);sampleExplosion(parts,0);stage.scene.updateMatrixWorld(true);
 for(const m of meshes){const world=m.matrixWorld.elements,bind=bound.get(m.name).elements;
  if(m.userData.surface==='metals')assert.ok(world.every((x,i)=>Math.abs(x-bind[i])<2e-6),'Assembled batch rest pose mismatch '+m.name);}
 await hardware.warm();
 hardware.update(true);
 const visible=[];stage.scene.traverseVisible(n=>{if(n instanceof Mesh)visible.push(n);});
 assert.equal(sum(visible),sum(meshes));assert.equal(visible.length,meshes.length-hardware.drawSavings);
 assert.ok(hardware.drawSavings>0);
 console.log('PASS',meta.id,meshes.length,'parts',meta.triangles,'triangles, angular packing error',angle.toFixed(5),'degrees');
 hardware.update(false);assert.ok(meshes.every(m=>m.visible));
 hardware.dispose();
 if(meta.id==='TRIS'){
  open.time=0;mixer.update(0);sampleExplosion(parts,0);stage.scene.updateMatrixWorld(true);
  for(const m of meshes){m.visible=true;m.material.transmission=0;}
  for(const transmission of [0,.64]){
   open.time=0;mixer.update(0);sampleExplosion(parts,0);stage.scene.updateMatrixWorld(true);
   for(const m of meshes)m.visible=true;
   for(const m of meshes)if(m.userData.surface==='handle')m.material.transmission=transmission;
   const panels=new ProductBatches(stage.scene,meshes,true);await panels.warm();
   for(const [fold,spread] of [[0,0],[.4,0],[.3,.52],[1,1],[0,1]]){
    open.time=meta.motion.closedTime*fold;mixer.update(0);sampleExplosion(parts,spread);panels.update(!fold&&!spread);stage.scene.updateMatrixWorld(true);
    const visible=[];stage.scene.traverseVisible(n=>{if(n instanceof Mesh)visible.push(n);});assert.equal(sum(visible),sum(meshes));
    assert.ok(panels.drawSavings>=38,'Both rigid panels must batch in every pose');
    for(const side of ['L','R']){
     const group=meshes.filter(m=>m.name.startsWith('TRIS__handle_'+side+'_'));
     const anchor=group.find(m=>m.name==='TRIS__handle_'+side+'__low');
     const motion=anchor.matrixWorld.clone().multiply(bound.get(anchor.name).clone().invert());
     for(const m of group){const predicted=motion.clone().multiply(bound.get(m.name));
      assert.ok(m.matrixWorld.elements.every((v,i)=>Math.abs(v-predicted.elements[i])<2e-6),'Rigidity of '+m.name);}
    }
   }
   panels.dispose();
  }
  console.log('PASS — both TRIS panels follow their original parts through fold and explosion in both profiles');
 }

}
