import {Euler,Quaternion,Vector2,Vector3,type Object3D,type PerspectiveCamera} from 'three';
import {RAIL} from './choreography.ts';
import {clamp,smooth} from './state.ts';

export const STATION_SCALE=.78;
const stageCenter=new Vector3(0,RAIL.floorY+1.73,RAIL.centerZ);
const up=new Vector3(0,1,0);
const pitch=new Quaternion().setFromEuler(new Euler(-.10,0,0));
const rim=Array.from({length:64},(_,i)=>{
 const angle=i*Math.PI/32;
 return new Vector3(RAIL.radius*Math.sin(angle),RAIL.floorY-.019,RAIL.centerZ+RAIL.radius*Math.cos(angle));
});
const point=new Vector3();

// The camera mount and resting lens depend only on the viewport. The returned
// screen point is the centre of the projected ellipse, including perspective.
export function frameStage(camera:PerspectiveCamera,aspect:number,screenY:number,bottom:number){
 camera.aspect=aspect;
 camera.zoom=1;
 // Keep room for a full turn even on ultrawide screens.
 camera.fov=2*Math.atan(Math.tan(17*Math.PI/180)*Math.min(1,2/aspect))*180/Math.PI;
 camera.updateProjectionMatrix();
 const lens=camera.projectionMatrix.elements,fx=lens[0],fy=lens[5];
 const portrait=smooth(clamp((.95-aspect)/.55));
 camera.quaternion.setFromAxisAngle(up,.32*portrait).multiply(pitch);
 const inverse=camera.quaternion.clone().invert();
 const minY=1-2*bottom;
 let distance=5.4;
 for(const p of rim){
  point.copy(p).sub(stageCenter).applyQuaternion(inverse);
  distance=Math.max(distance,point.z+Math.abs(fx*point.x)/.89,(-fy*point.y-minY*point.z)/(screenY-minY));
 }
 camera.position.set(0,-screenY*distance/fy,distance).applyQuaternion(camera.quaternion).add(stageCenter);
 camera.updateMatrixWorld();
 const min=new Vector2(Infinity,Infinity),max=new Vector2(-Infinity,-Infinity);
 for(const p of rim){
  point.copy(p).project(camera);
  min.x=Math.min(min.x,point.x);min.y=Math.min(min.y,point.y);
  max.x=Math.max(max.x,point.x);max.y=Math.max(max.y,point.y);
 }
 return min.add(max).multiplyScalar(.5);
}

// Place the chosen point on the product at a fixed pixel and optical depth.
// Only its rotated offset from the assembly changes during a manual turn.
export function placeProduct(group:Object3D,camera:PerspectiveCamera,offset:Vector3,depth:number,x:number,y:number,focus:Vector3){
 const m=camera.projectionMatrix.elements;
 focus.set((x+m[8])*depth/m[0],(y+m[9])*depth/m[5],-depth).applyMatrix4(camera.matrixWorld);
 group.position.copy(focus).sub(offset);
 // The scene traversal updates the children once when the product actually draws.
 group.updateWorldMatrix(true,false);
}
