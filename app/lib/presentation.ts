import {Vector3,Quaternion,Euler} from 'three';
import outlines from './shot-outlines.json' with {type:'json'};
import type {ModelMeta} from './state';
import {clamp,IDLE_TILT_LIMIT} from './state.ts';

export const DISPLAY=4.2;
export const CAMERA_DISTANCE=9.5;
export type Frame={position:Vector3;rotation:Quaternion;scale:number;focus:Vector3;closed:number};
export type ScreenRect=[number,number,number,number];
export const rotation=(x:number,y:number,z:number)=>new Quaternion().setFromEuler(new Euler(x,y,z,'XYZ'));
const CANONICAL=new Quaternion(0,1,0,0);
export const presentation=(pitch:number,yaw:number,roll:number)=>rotation(0,0,roll).multiply(rotation(pitch,yaw,0)).multiply(CANONICAL);

/** Framing area for a selected component above the controls. */
export function productArea(aspect:number):ScreenRect{
 const halfWidth=Math.min(.40,.59/aspect);
 return [.5-halfWidth,.20,.5+halfWidth,.80];
}

const envelopes=outlines as Record<string,{assembled:number[];blade:number[];folded:number[];exploded:number[]}>;
type Prepared={positions:Float32Array; focus:Vector3; pitch:number; yaw:number};
const cached=new WeakMap<ModelMeta,Map<number,Prepared>>();
function prepare(meta:ModelMeta,chapter:number){
 let byChapter=cached.get(meta);
 if(!byChapter){byChapter=new Map();cached.set(meta,byChapter);}
 const previous=byChapter.get(chapter);
 if(previous)return previous;
 const pitch=[.12,.13,.36,.83,0][chapter],yaw=[-.12,-.09,-.30,-.09,0][chapter];
 const part=chapter===1?'blade':chapter===2?'folded':chapter===3?'exploded':'assembled';
 const focus=new Vector3(...meta.focusPoints[part==='folded'?'handle':part==='exploded'?'assembled':part]);
 const points=envelopes[meta.id][part],positions=new Float32Array(points.length);
 const q=presentation(pitch,yaw,0),p=new Vector3();
 for(let i=0;i<points.length;i+=3){
  p.fromArray(points,i).multiplyScalar(.00001).sub(focus).multiplyScalar(DISPLAY/meta.bounds.size[0]).applyQuaternion(q);
  p.toArray(positions,i);
 }
 const result={positions,focus,pitch,yaw};byChapter.set(chapter,result);return result;
}

/** Fit the convex silhouette to four perspective planes. Translation centers the
 * actual projected outline, including off-center pivots and the far end of the clip. */
function fittedShot(meta:ModelMeta,chapter:number,width:number,height:number,portrait:boolean,rect:ScreenRect):Frame{
 const {focus,pitch,yaw,positions}=prepare(meta,chapter);
 const left=(rect[0]-.5)*width,right=(rect[2]-.5)*width,top=(.5-rect[1])*height,bottom=(.5-rect[3])*height;
 function measure(roll:number){
  let xLow=Infinity,xHigh=-Infinity,yLow=Infinity,yHigh=-Infinity;
  const cs=Math.cos(roll),sn=Math.sin(roll);
  for(let i=0;i<positions.length;i+=3){
   const x=positions[i]*cs-positions[i+1]*sn,y=positions[i]*sn+positions[i+1]*cs,z=positions[i+2]/CAMERA_DISTANCE;
   xLow=Math.min(xLow,x+left*z);xHigh=Math.max(xHigh,x+right*z);
   yLow=Math.min(yLow,y+bottom*z);yHigh=Math.max(yHigh,y+top*z);
  }
  return {xLow,xHigh,yLow,yHigh,sx:(right-left)/(xHigh-xLow),sy:(top-bottom)/(yHigh-yLow)};
 }
 // A flatter widescreen shot and steeper portrait shot use both dimensions.
 let lo=.025,hi=1.54;
 for(let i=0;i<11;i++){
  const mid=(lo+hi)/2,fit=measure(mid);
  if(fit.sx<fit.sy)lo=mid;else hi=mid;
 }
 let roll=(lo+hi)/2;
 if(chapter===3)roll=clamp(roll,portrait?.75:.23,portrait?1.14:.56);
 if(chapter===4)roll=0;
 let fit=measure(roll);
 // A folded outline can lean relative to its own long axis. Some need a few
 // degrees beyond horizontal or vertical to occupy both sides of the frame.
 if(chapter===2&&Math.min(fit.sx,fit.sy)/Math.max(fit.sx,fit.sy)<.98){
  const seed=roll;
  for(let i=1;i<=32;i++)for(const sign of [-1,1]){
   const angle=seed+sign*i*.018,candidate=measure(angle);
   if(Math.abs(Math.log(candidate.sx/candidate.sy))<Math.abs(Math.log(fit.sx/fit.sy))){roll=angle;fit=candidate;}
  }
 }
 const scale=Math.min(fit.sx,fit.sy);
 const x=(left+right-scale*(fit.xLow+fit.xHigh))/2,y=(bottom+top-scale*(fit.yLow+fit.yHigh))/2;
 return {position:new Vector3(x,y,0),rotation:presentation(pitch,yaw,roll),scale,focus,closed:chapter===2?1:0};
}

export const HERO_DIAGONAL=.90;

// Measure the tip-to-end length using the farthest pair on the assembled
// outline. Both screen axes must use the same units.
function diagonalFraction(meta:ModelMeta,frame:Frame,width:number,height:number){
 const coords=envelopes[meta.id].assembled,xy=new Float64Array(coords.length/3*2);
 const p=new Vector3(),scale=frame.scale*DISPLAY/meta.bounds.size[0];
 let longestSquared=0;
 for(let i=0,k=0;i<coords.length;i+=3,k+=2){
  p.fromArray(coords,i).multiplyScalar(.00001).sub(frame.focus).multiplyScalar(scale).applyQuaternion(frame.rotation).add(frame.position);
  const perspective=CAMERA_DISTANCE/(CAMERA_DISTANCE-p.z);
  const x=p.x*perspective,y=p.y*perspective;
  for(let j=0;j<k;j+=2){
   const dx=x-xy[j],dy=y-xy[j+1];
   longestSquared=Math.max(longestSquared,dx*dx+dy*dy);
  }
  xy[k]=x;xy[k+1]=y;
 }
 return Math.sqrt(longestSquared)/Math.hypot(width,height);
}

export function stageFrame(meta:ModelMeta,width:number,height:number):Frame{
 // A centred inset picks the roll appropriate to this screen. Calibrate that
 // inset against the real silhouette only when the model or viewport changes.
 const fit=(fraction:number)=>{
  const margin=(1-fraction)*.5;
  return fittedShot(meta,0,width,height,height>width,[margin,margin,1-margin,1-margin]);
 };
 let fill=HERO_DIAGONAL,frame=fit(fill);
 for(let i=0;i<3;i++){
  const fraction=diagonalFraction(meta,frame,width,height);
  if(Math.abs(fraction-HERO_DIAGONAL)<.00015)break;
  fill=clamp(fill*HERO_DIAGONAL/fraction,.86,.995);
  frame=fit(fill);
 }
 return frame;
}
export function chapterFrame(chapter:number,meta:ModelMeta,hero:Frame,width:number,height:number,portrait:boolean,rect=productArea(width/height)){
 if(chapter===0||chapter===5)return hero;
 const inset=(1-HERO_DIAGONAL)/2;
 const area:ScreenRect=chapter===4?[inset,.045,1-inset,.955]:chapter===3?[inset,rect[1],1-inset,rect[3]]:rect;
 return fittedShot(meta,chapter,width,height,portrait,area);
}
const idleAngles=new Euler();
export function livingPose(time:number,reduced:boolean,out=new Quaternion()){
 if(reduced)return out.identity();
 const fullTurn=2*Math.PI;
 return out.setFromEuler(idleAngles.set(
  IDLE_TILT_LIMIT*Math.sin(time*fullTurn/60),
  -IDLE_TILT_LIMIT*Math.sin(time*fullTurn/72),
  IDLE_TILT_LIMIT*Math.sin(time*fullTurn/84)
 ));
}
