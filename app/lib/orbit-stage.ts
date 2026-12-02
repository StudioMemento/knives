import {Euler,Quaternion,Vector3,type Mesh,type Object3D,type PerspectiveCamera} from 'three';
import {RAIL} from './choreography.ts';
import {presentation} from './presentation.ts';
import {clamp,smooth} from './state.ts';

export const STATION_SCALE=.78;
// All five assembled models can turn through 360° above this pivot.
export const stageCenter=new Vector3(0,RAIL.floorY+1.73,RAIL.centerZ);
const up=new Vector3(0,1,0);
const pitch=new Quaternion().setFromEuler(new Euler(-.10,0,0));
const installation=pitch.clone().multiply(presentation(.12,-.12,.67));
const rim=Array.from({length:64},(_,i)=>{
 const a=i*Math.PI/32;
 return new Vector3(RAIL.radius*Math.sin(a),RAIL.floorY,RAIL.centerZ+RAIL.radius*Math.cos(a));
});
const point=new Vector3();

function stageOrientation(aspect:number){
 const portrait=smooth(clamp((.95-aspect)/.55));
 return new Quaternion().setFromAxisAngle(up,.32*portrait).multiply(pitch);
}

export function stationHeroRotation(aspect:number){
 return stageOrientation(aspect).invert().multiply(installation);
}

// Set both camera matrices from viewport layout alone. All passes and picking
// use this one lens until the next viewport resize.
export function frameStage(camera:PerspectiveCamera,aspect:number,screenY:number,bottom:number){
 camera.aspect=aspect;
 camera.quaternion.copy(stageOrientation(aspect));
 camera.position.set(0,0,5.4).applyQuaternion(camera.quaternion).add(stageCenter);
 camera.updateMatrixWorld();
 camera.updateProjectionMatrix();
 const m=camera.projectionMatrix.elements;
 m[9]-=screenY;
 camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
 const low=Math.min(-.05,1-2*bottom+m[9]);
 let retreat=0;
 for(const p of rim){
  point.copy(p).applyMatrix4(camera.matrixWorldInverse);
  retreat=Math.max(retreat,point.z+Math.max(Math.abs(m[0]*point.x)/.89,m[5]*point.y/low));
 }
 camera.translateZ(retreat);camera.updateMatrixWorld();
 return 5.4+retreat;
}

// Place a point on the posed product at the requested pixel and optical depth.
// The offset is measured from its pivot, in world units after rotation.
export function placeProduct(group:Object3D,camera:PerspectiveCamera,offset:Vector3,depth:number,x:number,y:number,focus:Vector3){
 const m=camera.projectionMatrix.elements;
 focus.set((x+m[8])*depth/m[0],(y+m[9])*depth/m[5],-depth).applyMatrix4(camera.matrixWorld);
 group.position.copy(focus).sub(offset);
 group.updateMatrixWorld(true);
}

// Moving away along the framing ray keeps its anchor at the same pixel. Solve
// each frustum inequality against the actual posed meshes, including explosion.
export function fitProductDepth(camera:PerspectiveCamera,meshes:Mesh[],rect:number[],centerY:number,x:number,y:number){
 const m=camera.projectionMatrix.elements;
 const left=Math.min(-.015,2*rect[0]-1-x),right=Math.max(.015,2*rect[2]-1-x);
 const low=Math.min(-.015,1-2*rect[3]+centerY-y),high=Math.max(.015,1-2*rect[1]+centerY-y);
 let retreat=0;
 for(const mesh of meshes){
  if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
  const box=mesh.geometry.boundingBox!;
  for(let i=0;i<8;i++){
   point.set(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z)
    .applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
   const dx=m[0]*point.x+(x+m[8])*point.z,dy=m[5]*point.y+(y+m[9])*point.z;
   retreat=Math.max(retreat,point.z+Math.max(dx/(dx<0?left:right),dy/(dy<0?low:high)));
  }
 }
 return retreat;
}
