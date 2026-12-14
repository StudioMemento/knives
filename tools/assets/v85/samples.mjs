// Optional offline swatch capture. Render the same material shaders on a
// gently convex sample, then pack the tiles into the HUD's single resource.
import * as T from 'three';
import sharp from 'sharp';
import {createWebGL2Context} from 'webgl-node';
import {readFileSync as read} from 'node:fs';
import {MaterialBinding,TextureBank} from '../../../app/lib/materials.ts';
import {uploadRelief} from '../../../app/lib/relief.ts';
import {loadStudioMaps} from '../../../app/lib/studio-maps.ts';
import {addStockCoordinates} from '../../../app/lib/mesh-detail.ts';
import {LIGHT_PRESETS} from '../../../app/lib/light-presets.ts';
import catalogue from '../../../app/lib/catalogue-data.json' with {type:'json'};

const signal=new AbortController().signal;
globalThis.fetch=async p=>new Response(read('public'+p));
const size=96,width=6*size,height=30*size;
const {gl}=createWebGL2Context(size,size,{alpha:false,antialias:false});
const renderer=new T.WebGLRenderer({context:gl,canvas:gl.canvas,alpha:false,antialias:false});
renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.36;
const bank=new TextureBank(),env=await loadStudioMaps(renderer,true,signal);
await uploadRelief(renderer,bank,signal);
const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,10);
camera.position.z=4;
scene.environment=env.get('studio');scene.environmentRotation.y=LIGHT_PRESETS.studio.environment.yaw;
scene.environmentIntensity=LIGHT_PRESETS.studio.environment.intensity*1.28;
scene.add(new T.HemisphereLight(0xfffaf5,0xaac7e8,1.10));
const mesh=new T.PlaneGeometry(2.04,2.04,64,64),p=mesh.attributes.position;
for(let i=0;i<p.count;i++){
 const y=p.getY(i)+.29*p.getX(i);
 p.setZ(i,.16-.24*y*y-.024*p.getX(i)**2);
}
mesh.computeVertexNormals();
addStockCoordinates(mesh,new T.Matrix4().makeScale(.008,.008,.008));
const sample=new T.Mesh(mesh);scene.add(sample);
const out=Buffer.alloc(width*height*4),rgba=Buffer.alloc(size*size*4);
for(const [id,roles] of Object.entries(catalogue))for(const [role,options] of Object.entries(roles)){
 const binding=new MaterialBinding(id,role,bank,true);sample.material=binding.material;
 binding.setStage('studio',new T.Vector3(),new T.Color(0xffffff));
 for(let type=0;type<2;type++)for(let i=0;i<6;i++){
  const color=type?options.default[0]:i,style=type?i:0;
  binding.select({color,style});
  renderer.render(scene,camera);
  gl.readPixels(0,0,size,size,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
  if(gl.getError()!==0)throw Error('Sample failed for '+id);
  for(let y=0;y<size;y++){
   const j=4*size*(size-1-y);
   rgba.copy(out,4*((size*(options.swatchRow+type)+y)*width+i*size),j,j+4*size);
  }
 }
 binding.dispose();
}
await sharp(out,{raw:{width,height,channels:4}}).removeAlpha().webp({quality:92,effort:5}).toFile('public/ui/catalogue-v85.webp');
