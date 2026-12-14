import {readFileSync as read, writeFileSync as write} from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {Matrix4,Vector3} from 'three';
import {MeshDetail} from '../../../app/lib/mesh-detail.ts';
import assert from 'node:assert/strict';
const version=process.argv[2]||'v84';
const models=JSON.parse(read('public/models/'+version+'/manifest.json')).models;
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const decode=async url=>{let b=read('public'+url);return loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')};
const temp=new Vector3(),xyz=(a,i)=>new Vector3().fromBufferAttribute(a,i);
function analyze(mesh){
 const g=mesh.geometry,{position:p,normal:n,tangent:t,uv}=g.attributes,idx=g.index.array;
 const report={name:mesh.name,triangles:idx.length/3,vertices:p.count,degenerate:0,duplicated:0,flipped:0,invalidBasis:0,open:0,nonmanifold:0,orientation:0,splitSmooth:0,blendedHard:0};
 const key=new Map(),edges=new Map(),pos=[],ns=[],seen=new Set();
 for(let i=0;i<p.count;i++){
  const h=xyz(p,i).toArray().join('/');
  if(!key.has(h))key.set(h,key.size);
  pos.push(key.get(h));const normal=xyz(n,i),tan=xyz(t,i);ns.push(normal);
  if(![...normal,...tan,t.getW(i),...xyz(p,i),uv.getX(i),uv.getY(i)].every(Number.isFinite)||Math.abs(normal.length()-1)>.0001||Math.abs(tan.length()-1)>.0001||Math.abs(normal.dot(tan))>.00025||Math.abs(Math.abs(t.getW(i))-1)>.0001)report.invalidBasis++;
 }
 let normal=new Vector3(),a=new Vector3(),b=new Vector3();
 for(let i=0;i<idx.length;i+=3){
  a.fromBufferAttribute(p,idx[i]);b.fromBufferAttribute(p,idx[i+1]).sub(a);normal.fromBufferAttribute(p,idx[i+2]).sub(a).cross(b).negate().normalize();
  if(normal.lengthSq()<.5)report.degenerate++;
  const sorted=[pos[idx[i]],pos[idx[i+1]],pos[idx[i+2]]].sort((a,b)=>a-b).join('/');
  if(seen.has(sorted))report.duplicated++;seen.add(sorted);
  for(let j=0;j<3;j++){
   const k=idx[i+j],l=idx[i+(j+1)%3];if(ns[k].dot(normal)<-.00015)report.flipped++;
   const x=pos[k],y=pos[l],id=Math.min(x,y)*p.count+Math.max(x,y);
   if(!edges.has(id))edges.set(id,{k,l,norm:normal.clone(),count:1});
   else{
    const e=edges.get(id);
    if(++e.count>2){report.nonmanifold++;continue;}
    if(x===pos[e.k])report.orientation++;
    const d=e.norm.dot(normal),smooth=Math.min(ns[k].dot(ns[e.l]),ns[l].dot(ns[e.k]));
    if(d>.9781476&&smooth<.9945)report.splitSmooth++;
    if(d<.5735764&&smooth>.995)report.blendedHard++;
   }
  }
 }
 for(const e of edges.values())if(e.count===1)report.open++;
 assert.ok(!idx.some(k=>k>=p.count));
 return report;
}
const results=[];
for(let m of models){
 const gltf=await decode(m.url),lod=new MeshDetail(m.detail,decode),meshes=[];
 gltf.scene.updateMatrixWorld(true);
 gltf.scene.traverse(n=>{if(n.isMesh){meshes.push(n);lod.register(n,new Matrix4().copy(gltf.scene.matrixWorld).invert().multiply(n.matrixWorld));}});
 assert.equal(meshes.length,m.meshCount);await lod.prepare(true);
 for(const detail of [false,true]){
  lod.update(detail,0);
  const parts=meshes.map(analyze);
  const totals=Object.fromEntries(Object.keys(parts[0]).slice(1).map(k=>[k,parts.reduce((s,p)=>s+p[k],0)]));
  console.log(m.id,detail?'detail':'stage',JSON.stringify(totals));
  if(version==='v84'){
   assert.equal(totals.triangles,detail?m.inspectionTriangles:m.triangles);
   for(const k of ['degenerate','flipped','invalidBasis','duplicated','nonmanifold','orientation','blendedHard'])assert.equal(totals[k],0,m.id+' '+k);
  }
  results.push({model:m.id,level:detail?'detail':'stage',totals,parts});
 }
 lod.dispose();
}
if(process.argv[3])write(process.argv[3],JSON.stringify(results,null,2));
