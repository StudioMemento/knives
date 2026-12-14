// Refine a crest only where two consecutive turns agree. Do not subdivide a
// plane, an endpoint, a junction or an open boundary. Coordinates in GLB units.
import {Vector3} from 'three';
export function refineCurves(data,indices,role,name){
 const out={data,indices,splits:0,maxShift:0};
 if(/__ball_|__joint_|__bearing_|__thrust_|_surface_/.test(name))return out;
 const p=data.POSITION, ids=new Map(), pts=[], map=[], edges=new Map(), fans=[];
 for(let i=0;i<p.length;i+=3){
  const key=p.subarray(i,i+3).join();
  if(!ids.has(key)){ids.set(key,pts.length);pts.push(new Vector3().fromArray(p,i));fans.push([]);}
  map.push(ids.get(key));
 }
 const hash=(a,b)=>Math.min(a,b)*pts.length+Math.max(a,b);
 const norm=(a,b,c)=>b.clone().sub(a).cross(c.clone().sub(a)).normalize();
 for(let i=0;i<indices.length;i+=3){
  const tri=Array.from(indices.subarray(i,i+3),v=>map[v]),n=norm(...tri.map(v=>pts[v]));
  for(let k=0;k<3;k++){
   let a=tri[k],b=tri[(k+1)%3],h=hash(a,b);
   if(!edges.has(h))edges.set(h,{a,b,h,uses:[]});
   edges.get(h).uses.push({i,n,c:tri[(k+2)%3],a,b});
  }
 }
 for(const e of edges.values()){
  if(e.uses.length!==2)continue;
  const [u,v]=e.uses;if(u.a!==v.b||u.n.dot(v.n)>.96593)continue;
  fans[e.a].push(e);fans[e.b].push(e);
 }
 const angles=(e,a,b)=>{
  const d=pts[a].clone().sub(pts[b]),L=d.length();d.normalize();
  const matches=[];
  for(const f of fans[a]){
   if(e===f)continue;
   const c=f.a===a?f.b:f.a, v=pts[c].clone().sub(pts[a]);
   const len=v.length();v.normalize();
   if(len<.32*L||len>3.1*L||d.dot(v)<.906||d.dot(v)>.99992)continue;
   if(e.uses.some(u=>!f.uses.some(w=>w.n.dot(u.n)>.865)))continue;
   v.addScaledVector(d,-d.dot(v)).divideScalar((len+L)*.5);
   matches.push(v);
  }
  return matches.length===1?matches[0]:null;
 };
 const cuts=new Map(),taken=new Set();
 const minShift=role==='metals'?.000006:.000010;
 for(const e of edges.values()){
  const {a,b,h,uses}=e;
  if(!fans[a].includes(e)||uses.some(u=>taken.has(u.i)))continue;
  const L=pts[a].distanceTo(pts[b]);if(L<.00014||L>.012)continue;
  const left=angles(e,a,b),right=angles(e,b,a);
  if(!left||!right||left.dot(right)<.72*left.length()*right.length())continue;
  const ratio=left.length()/right.length();if(ratio<.36||ratio>2.8)continue;
  const shift=left.add(right).multiplyScalar(-L*L/16),dist=shift.length();
  if(dist<minShift||dist>.000095)continue;
  const midpoint=pts[a].clone().lerp(pts[b],.5).add(shift);
  if(uses.some(u=>norm(pts[u.a],midpoint,pts[u.c]).dot(u.n)<.99||norm(midpoint,pts[u.b],pts[u.c]).dot(u.n)<.99))continue;
  for(const u of uses)taken.add(u.i);
  cuts.set(h,midpoint);out.maxShift=Math.max(out.maxShift,dist);
 }
 if(!cuts.size)return out;
 const streams=Object.fromEntries(Object.entries(data).map(([k,v])=>[k,Array.from(v)]));
 const ix=[];
 for(let i=0;i<indices.length;i+=3){
  let split=false;
  for(let j=0;j<3;j++){
   const a=indices[i+j],b=indices[i+(j+1)%3],c=indices[i+(j+2)%3],mid=cuts.get(hash(map[a],map[b]));
   if(!mid)continue;
   const m=streams.POSITION.length/3;
   for(const [k,v] of Object.entries(streams)){
    if(k==='POSITION'){v.push(...mid);continue;}
    const size=k==='TANGENT'?4:k==='NORMAL'?3:2;
    for(let d=0;d<size;d++)v.push(d===3?v[4*a+3]:(v[size*a+d]+v[size*b+d])*.5);
   }
   ix.push(a,m,c,m,b,c);split=true;break;
  }
  if(!split)ix.push(indices[i],indices[i+1],indices[i+2]);
 }
 out.splits=cuts.size;
 out.data=Object.fromEntries(Object.entries(streams).map(([k,v])=>[k,Float32Array.from(v)]));out.indices=Uint32Array.from(ix);
 return out;
}
