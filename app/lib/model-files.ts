import {FileLoader,LoadingManager} from 'three';
import type {ModelMeta} from './state';

// Keep only the compressed downloads for other models. Geometry, mipmaps and
// draw calls belong to the product on stage.
export class ModelFiles {
 private readonly manager=new LoadingManager();
 private readonly bytes=new Map<string,Promise<ArrayBuffer>>();
 read(meta:ModelMeta,onBytes?:(loaded:number,total:number)=>void){
  const existing=this.bytes.get(meta.url);
  if(existing)return existing;
  const loader=new FileLoader(this.manager).setResponseType('arraybuffer');
  const job=loader.loadAsync(meta.url,event=>onBytes?.(event.loaded,event.total||meta.outputBytes))
   .then(data=>data as ArrayBuffer);
  this.bytes.set(meta.url,job);
  void job.catch(()=>{if(this.bytes.get(meta.url)===job)this.bytes.delete(meta.url);});
  return job;
 }
 clear(){this.manager.abort();this.bytes.clear();}
}
