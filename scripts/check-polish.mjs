import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {assemblyAO,createProductPost} from '../app/lib/product-post.ts';
import {RELIEF,PROFILES} from '../app/lib/relief.ts';
import {createState,KNIVES} from '../app/lib/state.ts';
import {LIGHT_ORDER} from '../app/lib/light-presets.ts';
import {SURFACES} from '../app/lib/catalogue.ts';

assert.equal(createState().lightPreset,'studio');
assert.equal(assemblyAO(0),1);
assert.equal(assemblyAO(.07),.5);
for(let t=0;t<=1000;t++){
 const v=assemblyAO(t/1000);
 assert.ok(v>=0&&v<=1&&v<=assemblyAO((t-1)/1000));
 if(t>=140)assert.equal(v,0);
}
for(const compact of [false,true])for(const [a,b,want] of [[[4,2],[4,2],4],[[4,2],[2],2],[[4],[2],0],[[],[],0]]){
 const gl={DEPTH_COMPONENT24:1,RGBA16F:2,RGBA8:3,getInternalformatParameter:(_,f)=>f===1?a:b};
 const p=createProductPost({getContext:()=>gl,extensions:{has:()=>!compact}},compact);
 assert.equal(p.samples,want);
 p.resize(640,480);assert.equal(p.scale,compact?1.12:1.26);
 p.resize(3840,2160);assert.equal(p.scale,1);
 p.resize(320,480,.70);assert.equal(p.scale,1);
 p.dispose();
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const fields=gunzipSync(read('public/finishes/v84/relief.bin'));
let offset=0;
const unique=new Set();
for(const [i,name] of RELIEF.entries()){
 const size=i<10?256:512, bytes=fields.subarray(offset,offset+size*size);offset+=size*size;
 unique.add(digest(bytes));assert.ok(bytes.some(v=>v<80)&&bytes.some(v=>v>175),name+' has no height range');
}
assert.equal(offset,fields.length);assert.equal(unique.size,RELIEF.length);
for(const id of KNIVES){
 const still=read('public/still/v84/'+id.toLowerCase()+'.webp');
 assert.equal(still.toString('ascii',8,12),'WEBP');
 for(const role of SURFACES){
  const row=PROFILES[id][role];
  assert.equal(row.length,6);
  assert.equal(new Set(row.map(spec=>JSON.stringify(spec))).size,6);
  for(const [name,scale,r,v,a,h,coat=0] of row){
   assert.ok(RELIEF.includes(name)&&scale>0&&r>0&&r<1&&v>0&&a>0&&h>0&&coat>=0&&coat<=1);
  }
 }
}
for(const size of [128,256]){
 const hashes=new Set(LIGHT_ORDER.map(id=>digest(gunzipSync(read('public/studio/v84/'+size+'/'+id+'.bin')))));
 assert.equal(hashes.size,6);
}
console.log('PASS — contact falloff, antialiasing tiers, 90 surface profiles, 15 height fields, 12 light maps and still fallback');
