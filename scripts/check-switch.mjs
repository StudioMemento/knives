// Optional local integration test, using a real EGL context and a DOM shim.
import {JSDOM} from 'jsdom';
import {createWebGL2Context} from 'webgl-node';
import {readFileSync as read} from 'node:fs';
import {unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
const compact=process.env.MOB==='1',W=compact?248:424,H=compact?482:238;
const {gl}=createWebGL2Context(Math.ceil(W*1.1),Math.ceil(H*1.1),{alpha:true,antialias:false});
let errors=0;
const counters={bufferData:0,createProgram:0,createShader:0,createTexture:0,texStorage2D:0};
for(const key of Object.keys(counters)){
 const raw=gl[key].bind(gl);gl[key]=(...args)=>{counters[key]++;return raw(...args);};
}
const logError=console.error;
console.error=(...args)=>{logError(...args);errors++};
const dom=new JSDOM('<div id="root"></div>',{url:'https://test.local/',pretendToBeVisual:true});
const w=dom.window;
Object.assign(globalThis,{window:w,document:w.document,Element:w.Element,Node:w.Node,self:w,devicePixelRatio:1,Image:w.Image,localStorage:w.localStorage,
 ProgressEvent:w.ProgressEvent,ResizeObserver:class{observe(){}disconnect(){}},
 matchMedia:query=>({matches:(!process.env.MOTION&&query.includes('reduced-motion'))||query.includes('coarse')&&compact,addEventListener(){},removeEventListener(){}}),
 requestAnimationFrame:cb=>setTimeout(()=>cb(performance.now()),12),cancelAnimationFrame:clearTimeout});
Object.defineProperty(globalThis,'navigator',{value:{deviceMemory:8,userAgent:'Node smoke',hardwareConcurrency:4},configurable:true});
Object.assign(w,{matchMedia,requestAnimationFrame,cancelAnimationFrame});
Object.assign(document,{fonts:{load:async()=>[]}});
w.HTMLImageElement.prototype.decode=async()=>{};
w.HTMLCanvasElement.prototype.getContext=function(t){return t==='webgl2'?gl:null;};
Object.defineProperties(w.HTMLElement.prototype,{clientWidth:{get(){return W}},clientHeight:{get(){return H}}});
w.HTMLElement.prototype.getBoundingClientRect=function(){return {width:W,height:H,left:0,top:this.matches('.control-dock')?H*.79:this.matches('.knife-nav')?H*.73:this.matches('.ring-anchor')?H*.68:0};};
const R=globalThis.Request;
globalThis.Request=class extends R{constructor(url,opts){super(new URL(url,'https://test.local/'),opts)}};
let requests=0,transferred=0;globalThis.fetch=async p=>{
 const path=new URL(p.url??p,'https://test.local/').pathname;
 const data=read('public'+path);requests++;transferred+=data.length;return new Response(data,{status:200,headers:{'Content-Length':String(data.length)}});
};
const outFile=join(tmpdir(),'knives-smoke-'+process.pid+'.cjs');
await build({stdin:{resolveDir:process.cwd(),contents:'import {createRoot} from "react-dom/client";import Experience from "./app/Experience";const root=createRoot(document.getElementById("root"));root.render(<Experience/>);globalThis.unmount=()=>root.unmount();',loader:'tsx'},bundle:true,format:'cjs',platform:'node',jsx:'automatic',outfile:outFile,define:{'import.meta.url':'"https://test.local/lib.mjs"','process.env.NODE_ENV':'"production"'}});
try{await import(pathToFileURL(outFile).href);}finally{unlinkSync(outFile);}
const get=s=>document.querySelector(s),stage=()=>get('canvas.stage')?.dataset,click=s=>{const el=get(s);assert(el,s);el.click();};
async function wait(fn,timeout=50000){
 const start=performance.now();
 while(!fn()){
  if(performance.now()-start>timeout||errors||get('.still-gallery'))throw Error('Failed '+fn+' '+JSON.stringify(stage())+' '+get('.loading-value')?.textContent);
  await delay(50);
 }
 const ge=gl.getError();if(ge)throw Error('WebGL error '+ge);
}
await wait(()=>get('main')?.dataset.uiPending==='false');
console.log('First interactive',transferred,JSON.stringify(stage()));
assert.equal(stage().ao,'1.000');
const bootCounts={...counters};console.log('After boot',bootCounts);
const programs=stage().programs,bootBytes=transferred,bootRequests=requests;
assert.equal(stage().resident,'5');assert.equal(bootRequests,13);assert.ok(bootBytes<(compact?6500000:8000000));
const step=async(dir,id,count=1)=>{
 for(let i=0;i<count;i++)click('.knife-step.'+dir);
 await wait(()=>stage().model===id && get('main').dataset.model===id);
 assert.equal(stage().products,'1');
 console.log('rapid',dir,count,id,stage().programs,requests);
};
if(process.env.MOTION){
 await step('next','EDGE',2);
 await step('next','QUAD',2);
 await step('previous','VERTEX',3);
 await step('previous','HYPER');
 console.log('After switches',counters);
 assert.equal(requests,bootRequests);assert.equal(counters.createProgram,bootCounts.createProgram);
 assert.deepEqual(counters,bootCounts);
 console.log('PASS animated');globalThis.unmount();process.exit(0);
}
await step('previous','QUAD');await step('previous','TRIS');await step('previous','EDGE');await step('previous','VERTEX');await step('previous','HYPER');
await step('next','TRIS',3);await step('previous','HYPER',3);
console.log('After switches',counters);assert.equal(counters.createProgram,bootCounts.createProgram);assert.deepEqual(counters,bootCounts);
click('[aria-label="Go to Inspect"]');
for(const preset of ['rimlight','dome','spotlight','pointlight','penumbra','studio']){
 click('[data-light-preset='+preset+']');await wait(()=>stage().light===preset);
}
click('[data-control=exploded]');await wait(()=>stage().ao==='0.000');
console.log('AO off',stage().exploded);
click('[data-control=exploded]');await wait(()=>stage().ao==='1.000');
for(const name of ['VERTEX','EDGE','TRIS','QUAD','HYPER']){
 click('.knife-step.next');await wait(()=>stage().model===name && get('main').dataset.model===name);
 assert.equal(stage().products,'1');
 console.log('Selected',name,stage().meshLevel,stage().mergedDrawSavings,stage().programs,requests);
 for(const size of (process.env.ALL?[0,2,4,5,1,3]:[5,3])){
  for(const s of ['blade','handle','metals']){
    const label=s[0].toUpperCase()+s.slice(1);
    click('[aria-label="Go to '+label+'"]');await wait(()=>get('main').dataset.section===s);
    click('[aria-label="'+s+' style"] button:nth-child('+(size+1)+')');
  }
  await wait(()=>stage().blade.includes('S0'+(size+1))&&stage().handle.includes('S0'+(size+1))&&stage().metals.includes('S0'+(size+1)));
 }
}
console.log('After finish changes',counters);assert.equal(counters.createProgram,bootCounts.createProgram);assert.deepEqual(counters,bootCounts);console.log('SWAP CHECK',bootBytes,transferred,bootRequests,requests,programs,stage().programs);
assert.equal(bootBytes,transferred);assert.equal(requests,bootRequests);
console.log('PASS',stage().renderProfile,errors,'errors',gl.getError(),'GL');globalThis.unmount();process.exit(errors?1:0);
