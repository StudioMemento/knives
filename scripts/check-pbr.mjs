import assert from 'node:assert/strict';
import fs from 'node:fs';
import {RELIEF} from '../app/lib/relief.ts';
import {Texture} from 'three';
import {CATALOGUE,SURFACES} from '../app/lib/catalogue.ts';
import {MaterialBinding,materialPaths,TextureBank} from '../app/lib/materials.ts';
import {parseGlb} from '../tools/assets/v48/glb.mjs';

const manifest=JSON.parse(fs.readFileSync('public/models/v84/manifest.json'));
const images=new Set();
let combinations=0;
for(const meta of manifest.models){
 const mesh=fs.readFileSync('public'+meta.url);assert.equal(mesh.length,meta.outputBytes);
 const gltf=parseGlb(mesh).json;
 assert.ok(gltf.meshes.every(m=>m.primitives.every(p=>!('TEXCOORD_1' in p.attributes)&&['POSITION','NORMAL','TEXCOORD_0','TANGENT'].every(a=>a in p.attributes))));
 for(const role of SURFACES){
  const g=CATALOGUE[meta.id][role];
  for(let color=0;color<g.colors.length;color++)for(let style=0;style<g.styles.length;style++){
   combinations++;
   for(const level of ['lo','web']){
    const m=materialPaths(meta.id,role,{color,style},level);
    for(const f of [m.base,m.normal,m.orm,m.optics,m.direction,m.curvature,m.timber]){
     if(!f||images.has(f))continue;
     const bytes=fs.readFileSync('tools/source'+f);assert.equal(bytes.toString('ascii',8,12),'WEBP');images.add(f);
    }
   }
  }
  for(const item of [...g.colors,...g.styles])if(item.sample)assert.ok(fs.statSync((item.sample.startsWith('/pbr/')?'tools/source':'public')+item.sample).size>0);
 }
}
assert.equal(combinations,540);
console.log('PASS — '+combinations+' colour/finish pairs, '+images.size+' web maps and five animated UV0 web meshes');

const runtimeMaps=new Set([...images].filter(path=>path.includes('/web/')));
for(const tier of ['compact','full']){
 const root='public/finishes/v78/'+tier+'/',packs=JSON.parse(fs.readFileSync(root+'index.json'));
 const mapped=new Set();
 for(const pack of packs){
  const data=fs.readFileSync(root+pack.file);let end=0;
  for(const [name,offset,size] of pack.entries){
   assert.equal(offset,end);end=offset+size;assert.ok(end<=data.length);
   const entry=data.subarray(offset,end);assert.equal(entry.subarray(0,12).toString('hex'),'ab4b5458203230bb0d0a1a0a');
   const width=entry.readUInt32LE(20),levels=entry.readUInt32LE(40);
   assert.equal(levels,1+Math.floor(Math.log2(width)));assert.ok(tier==='full'||width<=512);
   for(let mip=0;mip<levels;mip++){
    const pos=80+24*mip;assert.ok(entry.readBigUInt64LE(pos)+entry.readBigUInt64LE(pos+8)<=BigInt(size));
   }
   assert.ok(!mapped.has(pack.prefix+name));mapped.add(pack.prefix+name);
  }
  assert.equal(end,data.length);
 }
 assert.deepEqual(mapped,runtimeMaps);console.log('PASS — '+tier+' catalogue covers all '+mapped.size+' resident maps');
}

// A tap may be followed by another before any microtask or draw. Both bindings must be immediately visible.
const bank=new TextureBank(),owned=[];
for(const name of [...runtimeMaps,...RELIEF.map(k=>"detail/"+k)]){const t=new Texture();t.name=name;bank.add(t);owned.push(t);}
let released=0;for(const t of owned)t.addEventListener('dispose',()=>released++);
for(const compact of [false,true])for(const {id} of manifest.models)for(const role of SURFACES){
 const binding=new MaterialBinding(id,role,bank,compact);binding.prepare();
 for(let color=0;color<6;color++)for(let style=0;style<6;style++){
  const finish={color,style},paths=materialPaths(id,role,finish,'web');binding.select(finish,'web');
  assert.equal(binding.material.map,bank.get(paths.base));assert.equal(binding.material.normalMap,bank.get(paths.normal));
  assert.equal(binding.material.metalnessMap,binding.material.roughnessMap);
  if(compact)assert.equal(binding.material.transmission,0);
 }
 if(id==='HYPER'&&role==='blade'){
  binding.select({color:0,style:1},'web');binding.select({color:1,style:5},'web');
  assert.ok(binding.material.map.name.endsWith('C02_BaseColor.webp')&&binding.material.normalMap.name.endsWith('S06_NormalGL.webp'));
  assert.equal(binding.material.anisotropy,.27);
 }
 if(id==='TRIS'&&role==='metals'){
  const fitting=binding.forPart('TRIS__pivot_R__low');assert.equal(fitting.transmission,0);
  assert.notEqual(fitting,binding.forPart('TRIS__clip_back__low'));
 }
 binding.dispose();
}
assert.equal(released,0);bank.dispose();assert.equal(released,owned.length);
console.log('PASS — 540 synchronous presets on each profile, last tap wins, resident textures disposed once');
