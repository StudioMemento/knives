import {Euler,Quaternion,Vector3,type Mesh,type PerspectiveCamera} from 'three';
import {RAIL} from './choreography.ts';
import {CAMERA_DISTANCE,DISPLAY,presentation,type Frame} from './presentation.ts';
import {clamp,smooth,type ModelMeta} from './state.ts';

const up = new Vector3(0,1,0);
export const STATION_SCALE = .78;
const STATION_ROLL=.67;
export const stageCenter = new Vector3(0,RAIL.floorY+1.40,RAIL.centerZ);
const pitch = new Quaternion().setFromEuler(new Euler(-.115,0,0));
const installation = pitch.clone().multiply(presentation(.12,-.12,STATION_ROLL));

export function stationHeroRotation(aspect:number){
 // A three-quarter view on narrow screens makes the diagonal steeper while
 // keeping the illuminated ring in frame and the mounted product in place.
 const portrait=smooth(clamp((.95-aspect)/.55));
 const lens=new Quaternion().setFromAxisAngle(up,.32*portrait).multiply(pitch);
 return lens.invert().multiply(installation);
}

export function stageMount() {
 return {position:stageCenter.clone(),rotation:installation.clone()};
}

export type CameraShot={target:Vector3; rotation:Quaternion; distance:number};
export function cameraShot(meta:ModelMeta,frame:Frame,focus:Vector3,rotation:Quaternion,magnification:number):CameraShot {
 const target=focus.clone().sub(new Vector3(...meta.focusPoints.assembled))
  .multiplyScalar(DISPLAY*STATION_SCALE/meta.bounds.size[0]).applyQuaternion(installation);
 const orientation=installation.clone().multiply(rotation.clone().invert());
 const correction=frame.position.clone().multiplyScalar(-STATION_SCALE/frame.scale);
 target.add(correction.applyQuaternion(orientation));
 return {target,rotation:orientation,distance:CAMERA_DISTANCE*STATION_SCALE/(frame.scale*magnification)};
}

// The showcase and the camera share one permanent centre. Model selection
// has no azimuth of its own. Only an explicit inspection gesture changes the view.
export function stageCamera(camera:PerspectiveCamera,shot:CameraShot,screenY:number){
 const focus=shot.target.clone().add(stageCenter);
 camera.quaternion.copy(shot.rotation);
 camera.position.set(0,0,shot.distance).applyQuaternion(camera.quaternion).add(focus);
 if(camera.position.y<RAIL.floorY+.07){
  const before=focus.clone().sub(camera.position).normalize();
  camera.position.y=RAIL.floorY+.07;
  const after=focus.clone().sub(camera.position).normalize();
  camera.quaternion.premultiply(new Quaternion().setFromUnitVectors(before,after));
 }
 camera.updateMatrixWorld();
 camera.updateProjectionMatrix();
 camera.projectionMatrix.elements[9]-=screenY;
 camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
 return focus;
}

const rimPoints=Array.from({length:48},(_,index)=>{
 const angle=index*Math.PI/24;
 return new Vector3(RAIL.radius*Math.sin(angle),RAIL.floorY,RAIL.centerZ+RAIL.radius*Math.cos(angle));
});
export function ringFit(camera:PerspectiveCamera,bottom:number){
 const m=camera.projectionMatrix.elements;
 const left=-.89+m[8],right=.89+m[8],low=1-2*bottom+m[9];
 let distance=0;
 for(const p of rimPoints){
  corner.copy(p).applyMatrix4(camera.matrixWorldInverse);
  distance=Math.max(distance,corner.z+Math.max(m[0]*corner.x/(corner.x<0?left:right),m[5]*corner.y/Math.min(-.05,low)));
 }
 return distance;
}

// Solve the four frustum inequalities by dollying the shared camera. Geometry,
// floor and reflections keep their world scale through a free inspection orbit.
const corner=new Vector3();
export function fitCameraDistance(camera:PerspectiveCamera,meshes:Mesh[],rect:number[],centerY:number){
 const m=camera.projectionMatrix.elements;
 const left=Math.min(-.01,2*rect[0]-1+m[8]),right=Math.max(.01,2*rect[2]-1+m[8]);
 const low=Math.min(-.01,1-2*rect[3]+centerY+m[9]),high=Math.max(.01,1-2*rect[1]+centerY+m[9]);
 let dolly=0;
 for(const mesh of meshes){
  if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
  const box=mesh.geometry.boundingBox!;
  for(let i=0;i<8;i++){
   corner.set(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z)
    .applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
   const x=m[0]*corner.x/(corner.x<0?left:right),y=m[5]*corner.y/(corner.y<0?low:high);
   dolly=Math.max(dolly,Math.max(x,y)+corner.z);
  }
 }
 return dolly;
}
