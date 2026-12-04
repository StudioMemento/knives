import {NoColorSpace, SRGBColorSpace, type Texture, type WebGLRenderer} from 'three';
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js';
import type {TextureBank} from './materials';

type Pack = {file:string; prefix:string; entries:[name:string,offset:number,size:number][]};

// A pack contains independent, mipmapped KTX2 images. Colours and physical maps are
// shared across combinations. Only the tier selected at startup crosses the network.
export function compactCatalogue(renderer:WebGLRenderer){
 const memory=(navigator as Navigator & {deviceMemory?:number}).deviceMemory??8;
 return matchMedia('(pointer:coarse)').matches || memory<=4 ||
  !['WEBGL_compressed_texture_astc','WEBGL_compressed_texture_etc','WEBGL_compressed_texture_s3tc','EXT_texture_compression_bptc'].some(id=>renderer.extensions.has(id));
}

export async function uploadCatalogue(renderer:WebGLRenderer,bank:TextureBank,compact:boolean,signal:AbortSignal,onProgress:(done:number,total:number)=>void){
 const root='/finishes/v78/'+(compact?'compact':'full')+'/';
 const loader=new KTX2Loader().setTranscoderPath('/basis/').setWorkerLimit(compact?2:3).detectSupport(renderer);
 const anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
 async function get(name:string){
  const response=await fetch(root+name,{signal});
  if(!response.ok)throw Error('Missing finish bundle '+name+' ('+response.status+')');
  return response;
 }
 try{
  const packs:Pack[]=await (await get('index.json')).json();
  const total=packs.reduce((n,pack)=>n+pack.entries.length,0);
  let done=0,nextPack=0;
  async function unpack(){
   while(nextPack<packs.length){
    const pack=packs[nextPack++],data=await (await get(pack.file)).arrayBuffer();
    for(const [name,offset,size] of pack.entries){
     signal.throwIfAborted();
     const texture=await new Promise<Texture>((resolve,reject)=>loader.parse(data.slice(offset,offset+size),resolve,reject));
     if(signal.aborted){texture.dispose();signal.throwIfAborted();}
     texture.name=pack.prefix+name;texture.colorSpace=name.endsWith('BaseColor.webp')?SRGBColorSpace:NoColorSpace;
     texture.anisotropy=anisotropy;
     bank.add(texture);renderer.initTexture(texture);onProgress(++done,total);
    }
   }
  }
  const work=await Promise.allSettled(Array.from({length:compact?2:3},unpack));
  for(const item of work)if(item.status==='rejected')throw item.reason;
 }finally{loader.dispose();}
}
