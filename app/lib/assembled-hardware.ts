import {BufferGeometry, Matrix4, Mesh, MeshPhysicalMaterial, type Object3D} from 'three';
import {deinterleaveGeometry,mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Static batches are built once during boot. The individual mesh nodes
// remain the targets for animation, picking and macro views.
export class AssembledHardware {
 private readonly parts:Mesh[];
 private readonly rest:Matrix4[];
 private readonly group:Object3D;
 private batch?:Mesh;
 private disposed=false;
 constructor(group:Object3D, meshes:Mesh[], surface='metals') {
  this.group=group;
  const buckets=new Map<MeshPhysicalMaterial,Mesh[]>();
  const inverse=group.matrixWorld.clone().invert();
  for (const mesh of meshes) {
   const material=mesh.material;
   if (mesh.userData.surface!==surface||mesh.children.length||!(material instanceof MeshPhysicalMaterial)||(surface!=='handle'&&material.transmission>0)) continue;
   if (new Matrix4().multiplyMatrices(inverse,mesh.matrixWorld).determinant()<=0) continue;
   if (!buckets.has(material)) buckets.set(material,[]);
   buckets.get(material)!.push(mesh);
  }
  const largest=[...buckets.values()].sort((a,b)=>b.length-a.length)[0]??[];
  this.parts=largest.length>=8?largest:[];
  this.rest=this.parts.map(mesh=>new Matrix4().multiplyMatrices(inverse,mesh.matrixWorld));
 }
 get drawSavings(){return this.batch?.visible?this.parts.length-1:0;}
 async warm(){
  if(!this.parts.length||this.batch||this.disposed)return;
  const copies:BufferGeometry[]=[];
  let start=performance.now();
  try{
   for(let i=0;i<this.parts.length;i++){
    const copy=this.parts[i].geometry.clone();copies.push(copy);
    deinterleaveGeometry(copy);copy.applyMatrix4(this.rest[i]);
    if(performance.now()-start>4){
     await new Promise(resolve=>window.setTimeout(resolve,0));
     if(this.disposed)return;
     start=performance.now();
    }
   }
   const merged=mergeGeometries(copies);
   if(!merged)return;
   const source=this.parts[0],batch=new Mesh(merged,source.material);
   batch.name='Static '+source.userData.surface;batch.visible=false;
   batch.castShadow=source.castShadow;batch.receiveShadow=source.receiveShadow;
   batch.layers.mask=source.layers.mask;batch.frustumCulled=false;batch.matrixAutoUpdate=false;
   this.group.add(batch);this.batch=batch;
  }finally{for(const copy of copies)copy.dispose();}
 }
 update(assembled:boolean){
  if(!this.batch||this.batch.visible===assembled)return;
  this.batch.visible=assembled;
  for(const part of this.parts)part.visible=!assembled;
 }
 dispose(){
  this.disposed=true;this.batch?.removeFromParent();this.batch?.geometry.dispose();this.batch=undefined;
 }
}

// Each side of the TRIS handle has twenty surfaces with the same authored relative motion.
// Parenting its merged geometry to that side preserves the fold and explosion transforms.
export class ProductBatches {
 private readonly fittings:AssembledHardware;
 private readonly panels:AssembledHardware[]=[];
 constructor(root:Object3D,meshes:Mesh[],mergePanels:boolean){
  this.fittings=new AssembledHardware(root,meshes);
  if(mergePanels)for(const side of ['L','R']){
   const prefix='TRIS__handle_'+side+'_';
   const parts=meshes.filter(mesh=>mesh.userData.surface==='handle'&&mesh.name.startsWith(prefix));
   const anchor=parts.find(mesh=>mesh.name===prefix+'_low')?.parent;
   if(anchor)this.panels.push(new AssembledHardware(anchor,parts,'handle'));
  }
 }
 get drawSavings(){return this.fittings.drawSavings+this.panels.reduce((sum,p)=>sum+p.drawSavings,0);}
 update(assembled:boolean){this.fittings.update(assembled);for(const p of this.panels)p.update(true);}
 async warm(){await Promise.all([this.fittings.warm(),...this.panels.map(p=>p.warm())]);}
 dispose(){this.fittings.dispose();for(const p of this.panels)p.dispose();}
}
