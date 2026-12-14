import {createServer} from 'node:http';
import {realpathSync,statSync,createReadStream} from 'node:fs';
import {extname,join,sep} from 'node:path';
const root=realpathSync('out'),port=Number(process.env.PORT||3000);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.wasm':'application/wasm','.glb':'model/gltf-binary','.txt':'text/plain; charset=utf-8'};
const server=createServer((request,response)=>{
 if(!['GET','HEAD'].includes(request.method))return response.writeHead(405).end();
 try{
  const path=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
  const target=realpathSync(join(root,path,path.endsWith('/')?'index.html':''));
  if(!target.startsWith(root+sep))throw Error();
  const file=statSync(target);
  if(!file.isFile())throw Error();
  response.writeHead(200,{'Content-Type':mime[extname(target)]||'application/octet-stream','Content-Length':file.size,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
  if(request.method==='HEAD')return response.end();
  const stream=createReadStream(target);stream.on('error',()=>response.destroy());stream.pipe(response);
 }catch{response.writeHead(404).end();}
});
server.listen(port,'127.0.0.1',()=>console.log('Memento Knives • http://127.0.0.1:'+port));
