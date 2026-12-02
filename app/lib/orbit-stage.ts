import {Euler,Quaternion,Vector3,type Mesh,type PerspectiveCamera} from 'three';
import {RAIL} from './choreography.ts';
import {CAMERA_DISTANCE,DISPLAY,presentation,type Frame} from './presentation.ts';
import {KNIVES,clamp,smooth,type ModelMeta} from './state.ts';

const up = new Vector3(0,1,0);
export const STATION_SCALE = .78;
const STATION_ROLL=.67;
const radius = RAIL.radius+2.10, height = RAIL.floorY+1.32;
const pitch = new Quaternion().setFromEuler(new Euler(-.115,0,0));
const installation = pitch.clone().multiply(presentation(.12,-.12,STATION_ROLL));
const angleAt=(slot:number)=>slot*2*Math.PI/KNIVES.length;

export function stationHeroRotation(aspect:number){
 // A three-quarter view on narrow screens makes the diagonal steeper while
 // keeping the illuminated ring in frame and the mounted product in place.
 const portrait=smooth(clamp((.95-aspect)/.55));
 const lens=new Quaternion().setFromAxisAngle(up,.32*portrait).multiply(pitch)
  .multiply(new Quaternion().setFromEuler(new Euler(0,0,-.10*portrait)));
 return lens.invert().multiply(installation);
}

export function stationPose(slot:number) {
 const angle=angleAt(slot);
 return {
  position:new Vector3(radius*Math.sin(angle),height,RAIL.centerZ+radius*Math.cos(angle)),
  rotation:new Quaternion().setFromAxisAngle(up,angle).multiply(installation),
 };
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

// Both endpoints describe a shot in the local reference frame of their station.
// A single unwrapped azimuth drives the dolly, lens and focus plane, including 4 → 0.
export function orbitCamera(camera:PerspectiveCamera,phase:number,from:CameraShot,to:CameraShot,screenY:number){
 const fraction=phase-Math.floor(phase), weight=fraction*fraction*(3-2*fraction);
 const travel=Math.sin(Math.PI*fraction)**2, angle=angleAt(phase);
 const yaw=new Quaternion().setFromAxisAngle(up,angle);
 const aimRadius=radius*(1-(1-Math.cos(Math.PI/KNIVES.length))*travel);
 const focus=from.target.clone().lerp(to.target,weight).applyQuaternion(yaw)
  .add(new Vector3(aimRadius*Math.sin(angle),height,RAIL.centerZ+aimRadius*Math.cos(angle)));
 const base=from.distance+(to.distance-from.distance)*weight;
 const halfWidth=Math.tan(camera.fov*Math.PI/360)*camera.aspect;
 const distance=base+travel*Math.min(11,Math.max(1.6,radius*.66/halfWidth));
 camera.quaternion.copy(yaw).multiply(from.rotation.clone().slerp(to.rotation,weight));
 camera.position.set(0,0,distance).applyQuaternion(camera.quaternion).add(focus);
 // Keep the lens above the floor when a low inspection angle reaches the stage.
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
 return {focus,distance:focus.distanceTo(camera.position)};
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
