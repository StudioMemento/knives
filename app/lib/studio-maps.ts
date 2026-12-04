import {CubeUVReflectionMapping,DataTexture,HalfFloatType,LinearFilter,LinearSRGBColorSpace,RGBAFormat,type WebGLRenderer} from 'three';
import {LIGHT_ORDER,type LightPreset} from './light-presets';

// The six HDR light rigs are captured once with the same PMREM filter used to light the showroom.
// Lossless half floats keep highlights and roughness levels identical to the captured environment.
export async function loadStudioMaps(renderer:WebGLRenderer,compact:boolean,signal:AbortSignal){
 const size=compact?128:256,width=3*size,height=4*size,count=width*height;
 const maps=new Map<LightPreset,DataTexture>();
 async function load(id:LightPreset){
  const res=await fetch('/studio/'+(compact?'v79':'v78')+'/'+size+'/'+id+'.bin',{signal});
  if(!res.ok||!res.body)throw Error('Missing studio map '+id);
  let packed:Uint8Array;
  if(typeof DecompressionStream==='function'){
   packed=new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }else{
   const {gunzipSync}=await import('three/addons/libs/fflate.module.js');
   packed=gunzipSync(new Uint8Array(await res.arrayBuffer()));
  }
  signal.throwIfAborted();if(packed.length!==count*6)throw Error('Incomplete studio map '+id);
  const rgba=new Uint16Array(count*4);
  for(let i=0,o=0;i<count;i++,o+=4){
   rgba[o]=packed[i]|(packed[count+i]<<8);rgba[o+1]=packed[count*2+i]|(packed[count*3+i]<<8);
   rgba[o+2]=packed[count*4+i]|(packed[count*5+i]<<8);rgba[o+3]=0x3c00;
  }
  const texture=new DataTexture(rgba,width,height,RGBAFormat,HalfFloatType);
  texture.name='Studio '+id;texture.mapping=CubeUVReflectionMapping;texture.colorSpace=LinearSRGBColorSpace;
  texture.minFilter=texture.magFilter=LinearFilter;texture.needsUpdate=true;maps.set(id,texture);renderer.initTexture(texture);
 }
 try{
  // Two at a time bounds peak decompression memory on a phone.
  for(let i=0;i<LIGHT_ORDER.length;i+=2){
   const pair=await Promise.allSettled(LIGHT_ORDER.slice(i,i+2).map(load));
   for(const item of pair)if(item.status==='rejected')throw item.reason;
  }
  return maps;
 }catch(error){for(const texture of maps.values())texture.dispose();throw error;}
}
