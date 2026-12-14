import {NoColorSpace, SRGBColorSpace, type Texture, type WebGLRenderer} from 'three';
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js';
import type {TextureBank} from './materials';

type Pack = {file:string; prefix:string; entries:[name:string,offset:number,size:number][]};
type Device=Navigator & {deviceMemory?:number;connection?:{saveData?:boolean;effectiveType?:string}};

export function compactCatalogue(renderer:WebGLRenderer){
 const device=navigator as Device;
 return matchMedia('(pointer:coarse)').matches || (device.deviceMemory??8)<=4 || device.connection?.saveData===true ||
  !['WEBGL_compressed_texture_astc','WEBGL_compressed_texture_etc','WEBGL_compressed_texture_s3tc','EXT_texture_compression_bptc'].some(id=>renderer.extensions.has(id));
}
export function constrainedLink(){
 const link=(navigator as Device).connection;
 return !!link?.saveData || /2g/.test(link?.effectiveType??'');
}

// One pool for the session, a separate texture lifetime for each product.
// Fetch no other product during the blocking phase. Once on stage every
// selection within a product is immediate, including rapid swatch changes.
export function finishStream(renderer:WebGLRenderer,compact:boolean,signal:AbortSignal){
 const root='/finishes/v78/'+(compact?'compact':'full')+'/';
 const loader=new KTX2Loader().setTranscoderPath('/basis/').setWorkerLimit(compact?2:3).detectSupport(renderer);
 const anisotropy=Math.min(compact?4:8,renderer.capabilities.getMaxAnisotropy());
 async function get(name:string){
  const response=await fetch(root+name,{signal});
  if(!response.ok)throw Error('Missing finish bundle '+name+' ('+response.status+')');
  return response;
 }
 let index:Promise<Pack[]>|undefined;
 async function load(id:string,bank:TextureBank,progress?:(fraction:number)=>void){
  const all:Pack[]=await (index??=get('index.json').then(response=>response.json() as Promise<Pack[]>));
  const packs=all.filter(p=>p.prefix.startsWith('/pbr/'+id.toLowerCase()+'/'));
  if(packs.length!==3)throw Error('Missing finish group '+id);
  const total=packs.reduce((n,pack)=>n+pack.entries.length,0);
  let done=0,nextPack=0;
  async function unpack(){
   while(nextPack<packs.length){
    const pack=packs[nextPack++],data=await (await get(pack.file)).arrayBuffer();
    let sliceTime=performance.now();
    for(const [name,offset,size] of pack.entries){
     signal.throwIfAborted();
     const texture=await new Promise<Texture>((resolve,reject)=>loader.parse(data.slice(offset,offset+size),resolve,reject));
     if(signal.aborted){texture.dispose();signal.throwIfAborted();}
     texture.name=pack.prefix+name;
     texture.colorSpace=name.endsWith('BaseColor.webp')?SRGBColorSpace:NoColorSpace;
     texture.anisotropy=anisotropy;
     bank.add(texture);renderer.initTexture(texture);done++;progress?.(done/total);
     if(!progress&&performance.now()-sliceTime>5){
      await new Promise(resolve=>setTimeout(resolve,12));sliceTime=performance.now();
     }
    }
   }
  }
  const work=await Promise.allSettled(Array.from({length:compact?2:3},unpack));
  for(const item of work)if(item.status==='rejected')throw item.reason;
 }
 return {load,dispose(){loader.dispose();}};
}
