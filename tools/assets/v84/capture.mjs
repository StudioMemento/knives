import {mkdirSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {WebGLRenderer} from 'three';
import {createWebGL2Context} from 'webgl-node';
import {createStudioEnvironments} from '../../../app/lib/lighting.ts';
import {LIGHT_ORDER} from '../../../app/lib/light-presets.ts';
const {gl}=createWebGL2Context(32,32);
const renderer=new WebGLRenderer({context:gl,canvas:gl.canvas,alpha:true});
for(const size of [128,256]){
 const env=createStudioEnvironments(renderer,size);
 const dir='public/studio/v84/'+size;mkdirSync(dir,{recursive:true});
 for(const id of LIGHT_ORDER){
  const t=env.target(id),n=t.width*t.height,buf=new Uint16Array(n*4),planes=Buffer.alloc(n*6);
  renderer.readRenderTargetPixels(t,0,0,t.width,t.height,buf);
  if(gl.getError()!==0||!buf.some(q=>q>15360))throw Error('Failed to capture '+id);
  for(let i=0;i<n;i++)for(let c=0;c<3;c++){
   const k=buf[4*i+c];if(k>=31744)throw Error('Invalid radiance '+id);
   planes[2*c*n+i]=k;planes[(2*c+1)*n+i]=k>>8;
  }
  const bytes=gzipSync(planes,{level:9});console.log(size,id,bytes.length);writeFileSync(dir+'/'+id+'.bin',bytes);
 }
 env.dispose();
}
