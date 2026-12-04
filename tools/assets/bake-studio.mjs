// Optional production step for edits to a softbox or HDR studio preset.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir,writeFile,rename,rm,mkdtemp} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {LIGHT_ORDER} from '../../app/lib/light-presets.ts';

const root=fileURLToPath(new URL('../../',import.meta.url));
const destination=join(root,'public/studio');
await mkdir(destination,{recursive:true});
const temp=await mkdtemp(join(destination,'.capture-'));
const files=[];
const entry=`
 import {WebGLRenderer} from 'three';
 import {createStudioEnvironments} from './app/lib/lighting.ts';
 import {LIGHT_ORDER} from './app/lib/light-presets.ts';
 window.capture=async()=>{
  const renderer=new WebGLRenderer({antialias:false});renderer.setSize(16,16);
  try{
   for(const size of [128,256]){
    const studio=createStudioEnvironments(renderer,size);
    try{
     for(const id of LIGHT_ORDER){
      const target=studio.target(id),pixels=new Uint16Array(target.width*target.height*4);
      renderer.readRenderTargetPixels(target,0,0,target.width,target.height,pixels);
      const result=await fetch('/'+size+'/'+id,{method:'POST',body:pixels.buffer});
      if(!result.ok)throw Error('Incomplete environment '+id);
     }
    }finally{studio.dispose();}
   }
  }finally{renderer.dispose();}
 };`;
const bundle=await build({stdin:{contents:entry,resolveDir:root,loader:'ts'},bundle:true,format:'iife',platform:'browser',write:false});
const server=createServer(async(req,res)=>{
 try{
  if(req.method==='GET'){
   if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].contents);}
   else res.end('<script src="/bundle.js"></script>');
   return;
  }
  const [,sizeText,id]=req.url.split('/'),size=Number(sizeText);
  if(req.method!=='POST'||![128,256].includes(size)||!LIGHT_ORDER.includes(id)){res.writeHead(404).end();return;}
  const buffers=[];for await(const chunk of req)buffers.push(chunk);
  const rgba=Buffer.concat(buffers),count=3*size*4*size;
  if(rgba.length!==count*8)throw Error('Incomplete HDR atlas');
  const packed=Buffer.allocUnsafe(count*6);
  for(let i=0;i<count;i++)for(let channel=0;channel<6;channel++)packed[channel*count+i]=rgba[i*8+channel];
  const subpath=join(size===128?'v79':'v78',sizeText);
  const file=join(subpath,id+'.bin');await mkdir(join(temp,subpath),{recursive:true});
  await writeFile(join(temp,file),gzipSync(packed,{level:7}));files.push(file);res.end('OK');
 }catch(error){console.error(error);res.writeHead(500).end();}
});
let browser;
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--enable-unsafe-swiftshader']});
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(()=>window.capture());
 if(new Set(files).size!==2*LIGHT_ORDER.length)throw Error('Incomplete capture');
 for(const subpath of ['v79/128','v78/256'])await mkdir(join(destination,subpath),{recursive:true});
 for(const file of files)await rename(join(temp,file),join(destination,file));
}finally{
 await browser?.close();server.close();await rm(temp,{recursive:true,force:true});
}
