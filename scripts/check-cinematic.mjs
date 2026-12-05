import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Vector3,PerspectiveCamera,Euler} from 'three';
import {frameStage} from '../app/lib/orbit-stage.ts';
import {chapterFrame,stageFrame,livingPose,productArea,CAMERA_DISTANCE,DISPLAY} from '../app/lib/presentation.ts';
import {backdropOpacity,slotOffset,railPoint,RAIL} from '../app/lib/choreography.ts';
import {KNIVES,PREVIOUS_ORDER,IDLE_TILT_LIMIT} from '../app/lib/state.ts';
import {CATALOGUE,catalogueChoices,configurationPrice,SURFACES} from '../app/lib/catalogue.ts';

const metas=JSON.parse(fs.readFileSync('public/models/v75/manifest.json')).models;
const hulls=JSON.parse(fs.readFileSync('app/lib/shot-outlines.json'));
const sizes=[[320,568],[390,844],[430,932],[768,1024],[844,390],[1366,768],[1440,900],[2560,1080],[3440,1440],[3840,1080]];
let count=0;
for(const meta of metas)for(const [width,height] of sizes){
 const portrait=height>width,camera=new PerspectiveCamera(34,width/height,.05,80);
 frameStage(camera,width/height,.2,.8);
 const vh=2*CAMERA_DISTANCE/camera.projectionMatrix.elements[5],vw=vh*width/height;
 camera.quaternion.identity();camera.position.set(0,0,CAMERA_DISTANCE);camera.updateMatrixWorld();
 const rect=productArea(width/height);
 const stage=stageFrame(meta,vw,vh);
 const shots=[0,1,2,3,4].map(i=>chapterFrame(i,meta,stage,vw,vh,portrait,rect));
 for(const [i,shot] of shots.entries()){
  const key=i===1?'blade':i===2?'folded':i===3?'exploded':'assembled';
  const coords=hulls[meta.id][key],p=new Vector3(),xs=[],ys=[];
  for(let j=0;j<coords.length;j+=3){
   p.fromArray(coords,j).multiplyScalar(.00001).sub(shot.focus).multiplyScalar(shot.scale*DISPLAY/meta.bounds.size[0]);
   p.applyQuaternion(shot.rotation).add(shot.position).project(camera);xs.push((1+p.x)/2);ys.push((1-p.y)/2);
  }
  const [l,t,r,b]=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  const eps=.001;
  if(i===0){
   let longestSquared=0;
   for(let a=1;a<xs.length;a++)for(let b=0;b<a;b++){
    const dx=(xs[a]-xs[b])*width,dy=(ys[a]-ys[b])*height;
    longestSquared=Math.max(longestSquared,dx*dx+dy*dy);
   }
   const fraction=Math.sqrt(longestSquared)/Math.hypot(width,height);
   assert.ok(Math.abs(fraction-.90)<.00025,meta.id+' hero diagonal '+fraction);
   assert.ok(Math.min(l,t,1-r,1-b)>.015,'Hero clipped on '+width+'×'+height);
  }else{
   const area=i===4?[.05,.045,.95,.955]:i===3?[.05,rect[1],.95,rect[3]]:rect;
   assert.ok(l>=area[0]-eps&&r<=area[2]+eps&&t>=area[1]-eps&&b<=area[3]+eps,meta.id+' clips '+key);
   const fillX=(r-l)/(area[2]-area[0]),fillY=(b-t)/(area[3]-area[1]);
   if(i===4)assert.ok(Math.abs((r-l)-.90)<.001,meta.id+' side view width');
   assert.ok(Math.max(fillX,fillY)>.998,'The selected component fills its own chapter area');
   if(i<=2&&width/height<=3)assert.ok(Math.min(fillX,fillY)>.98,meta.id+' '+i);
  }
  count++;
 }
 const [hero,blade,handle,detail,inspect]=shots;
 assert.deepEqual(blade.focus.toArray(),meta.focusPoints.blade);
 assert.deepEqual(handle.focus.toArray(),meta.focusPoints.handle);
 assert.equal(handle.closed,1);assert.equal(detail.closed,0);assert.equal(blade.closed,0);
 assert.ok(new Vector3(0,1,0).applyQuaternion(detail.rotation).z>.63,'Details separates the visible layers');
 const axis=new Vector3(1,0,0).applyQuaternion(hero.rotation);
 assert.ok(axis.x<0&&axis.y<0);
 if(portrait&&height/width>1.8)assert.ok(Math.abs(axis.y/axis.x)>1,'Tall screens use a steep diagonal');
 const detailAxis=new Vector3(1,0,0).applyQuaternion(detail.rotation);
 assert.ok(Math.abs(detailAxis.y)>.15&&Math.abs(detailAxis.x)>.30,'Exploded details has a diagonal silhouette');
 assert.ok(new Vector3(1,0,0).applyQuaternion(inspect.rotation).x<-.999,'Inspection offers a horizontal side elevation');
 assert.equal(chapterFrame(5,meta,hero,vw,vh,portrait,rect),hero);
}
const step=.05;
let prior=livingPose(0,false),maxSpeed=0;
const peaks=[0,0,0];
assert.equal(prior.w,1);
for(let time=step;time<=120;time+=step){
 const q=livingPose(time,false),angles=new Euler().setFromQuaternion(q);
 for(const angle of [angles.x,angles.y,angles.z])assert.ok(Math.abs(angle)<=IDLE_TILT_LIMIT+1e-8);
 [angles.x,angles.y,angles.z].forEach((a,i)=>{peaks[i]=Math.max(peaks[i],Math.abs(a));});
 maxSpeed=Math.max(maxSpeed,prior.angleTo(q)/step);
 prior=q;
}
assert.ok(peaks.every(p=>Math.abs(p*180/Math.PI-3)<.0001));
assert.ok(maxSpeed*180/Math.PI<.48);
assert.deepEqual(livingPose(10.5,true).toArray(),[0,0,0,1]);
assert.equal(backdropOpacity(0),1);assert.equal(backdropOpacity(.62),0);
for(let i=0;i<=100;i++){
 const phase=i/100;
 assert.ok(backdropOpacity(phase+.01)<=backdropOpacity(phase));
 assert.equal(Math.abs(slotOffset(0,phase)+phase)<1e-8,true);
 assert.equal(Math.abs(slotOffset(1,phase)-(1-phase))<1e-8,true);
 const p=railPoint(phase*2*Math.PI);assert.ok(Math.abs(Math.hypot(p.x,p.z-RAIL.centerZ)-RAIL.radius)<1e-8);assert.equal(p.y,RAIL.floorY);
}
for(const [knife,zones] of Object.entries(CATALOGUE))for(const surface of SURFACES){
 const {colors,styles,default:pair}=zones[surface];
 for(const [i,options] of [colors,styles].entries()){
  const expected=6;
  assert.equal(options.length,expected);assert.equal(new Set(options.map(o=>o.name)).size,expected);
  assert.ok(options.every(o=>o.description.length>0));assert.ok(options[pair[i]]);
 }
}
assert.deepEqual(KNIVES,['HYPER','VERTEX','EDGE','TRIS','QUAD']);
const previous=PREVIOUS_ORDER.map((_,i)=>({blade:{color:i,style:5-i}}));
const migrated=catalogueChoices(previous);
KNIVES.forEach((id,i)=>assert.deepEqual(migrated[i].blade,previous[PREVIOUS_ORDER.indexOf(id)].blade));
const keyed=Object.fromEntries(KNIVES.map((id,i)=>[id,migrated[i]]));keyed.EDGE.handle={color:8,style:-1};
assert.deepEqual(catalogueChoices(keyed)[2].handle,catalogueChoices()[2].handle);
assert.deepEqual(catalogueChoices(keyed)[3].blade,migrated[3].blade);
console.log('PASS — '+count+' fitted silhouettes, 90% opening diagonals and slow 3° idle on all axes, circular rail, bidirectional slide and keyed catalogue migration');

const defaults=catalogueChoices();
for(const [i,knife] of KNIVES.entries()){
 const configuration=defaults[i],base=configurationPrice(knife,configuration);
 let maximum=base;
 for(const surface of SURFACES){
  for(const [key,options] of [['color',CATALOGUE[knife][surface].colors],['style',CATALOGUE[knife][surface].styles]]){
   const initial=configuration[surface][key];
   assert.equal(options[initial].surcharge,0);
   assert.equal(new Set(options.map(o=>o.surcharge)).size,options.length);
   for(const [n,option] of options.entries()){
    configuration[surface][key]=n;
    assert.equal(configurationPrice(knife,configuration),base+option.surcharge);
   }
   configuration[surface][key]=initial;
   maximum+=Math.max(...options.map(o=>o.surcharge));
  }
 }
 assert.ok(base>=100 && maximum<=999);
}
console.log('PASS — each of the 180 catalogue options updates its own three-digit configuration price');

assert.deepEqual(catalogueChoices({HYPER:{blade:{color:3,style:6}}})[0].blade,{color:3,style:5});
