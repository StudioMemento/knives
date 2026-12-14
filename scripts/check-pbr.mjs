import assert from 'node:assert/strict';
import fs from 'node:fs';
import {RELIEF} from '../app/lib/relief.ts';
import {Texture,ShaderLib,Vector3,Color} from 'three';
import {CATALOGUE,SURFACES} from '../app/lib/catalogue.ts';
import {MaterialBinding,TextureBank} from '../app/lib/materials.ts';
import {parseGlb} from '../tools/assets/v48/glb.mjs';

const manifest=JSON.parse(fs.readFileSync('public/models/v85/manifest.json'));
const bank=new TextureBank();
for(const name of RELIEF){const t=new Texture();t.name='detail/'+name;bank.add(t);}
const atlas=fs.readFileSync('public/ui/catalogue-v85.webp');
assert.equal(atlas.toString('ascii',8,12),'WEBP');
const stats=new Set(),rows=new Set();
for(const compact of [false,true]){
 let combinations=0;
 for(const meta of manifest.models){
  const mesh=fs.readFileSync('public'+meta.url);assert.equal(mesh.length,meta.outputBytes);
  const gltf=parseGlb(mesh).json;
  assert.ok(gltf.meshes.every(m=>m.primitives.every(p=>Object.keys(p.attributes).sort().join(',')==='NORMAL,POSITION')));
  assert.equal(gltf.images?.length??0,0);
  assert.equal(gltf.textures?.length??0,0);
  for(const role of SURFACES){
   const g=CATALOGUE[meta.id][role],binding=new MaterialBinding(meta.id,role,bank,compact);
   const m=binding.material;
   const signature=()=>[m.customProgramCacheKey(),m.iridescence>0,m.anisotropy>0,m.clearcoat>0,m.transmission>0,m.version].join('/');
   const initial=signature();
   const shader={...ShaderLib.physical,uniforms:{}};
   m.onBeforeCompile(shader);
   for(const token of ['microNormal','vec2 coord=','geometryRoughness','anisotropyV*=','float peak='])assert.ok(shader.fragmentShader.includes(token),token);
   rows.add(g.swatchRow);rows.add(g.swatchRow+1);
   const u=shader.uniforms;
   const styles=new Set(),hues=new Set();
   for(let color=0;color<g.colors.length;color++)for(let style=0;style<g.styles.length;style++){
    binding.select({color,style});
    binding.setStage('studio',new Vector3(),new Color());
    combinations++;
    assert.equal(signature(),initial);
    assert.ok(!m.map&&!m.normalMap&&!m.roughnessMap&&!m.aoMap&&!m.alphaMap&&!m.emissiveMap);
    for(const k of ['grainMap','profileMap','bodyMap']){
     const map=u[k].value;
     assert.equal(bank.get(map.name),map);
     stats.add(map.name);
    }
    assert.ok([m.metalness,m.roughness,m.clearcoat,m.transmission,m.iridescence,m.anisotropy].every(n=>Number.isFinite(n)&&n>=0&&n<=1));
    for(const k of ['inkA','inkB','inkC','response','optical','substrate','finishMode'])assert.ok(u[k].value.toArray().every(Number.isFinite));
    styles.add([u.profileMap.value.name,...u.response.value.toArray()].join('/'));
    hues.add([u.inkA,u.inkB,u.inkC].map(t=>t.value.getHexString()).join('/'));
   }
   assert.equal(styles.size,6);assert.ok(hues.size>=6);
   binding.dispose();
  }
 }
 assert.equal(combinations,540);
 console.log('PASS',compact?'compact':'full',combinations,'colour and finish selections, stable program keys');
}
assert.equal(stats.size,RELIEF.length);assert.equal(rows.size,30);
bank.dispose();
