import type {WebGLRenderer} from 'three';
type Device=Navigator & {deviceMemory?:number;connection?:{saveData?:boolean;effectiveType?:string}};

export function compactCatalogue(renderer:WebGLRenderer){
 const device=navigator as Device;
 return matchMedia('(pointer:coarse)').matches || (device.deviceMemory??8)<=4 || device.connection?.saveData===true ||
  renderer.capabilities.maxTextureSize<4096;
}
export function constrainedLink(){
 const link=(navigator as Device).connection;
 return !!link?.saveData || /2g/.test(link?.effectiveType??'');
}
