import * as THREE from 'three';
import {PROFILES} from './relief.ts';
import type {LightPreset} from './light-presets';
import {surfaceHeader,finishFragment} from './surface-detail.ts';
import catalogue from './catalogue-data.json' with {type:'json'};
import directions from './pbr-directions.json' with {type:'json'};
import type {Finish,Surface,KNIVES} from './state';
type Knife=typeof KNIVES[number];
const white=new THREE.Color(1,1,1);
// Palette channel per category, in the order used by mesh-detail. The
// underlying part faces keep the same material under every light.
const accents:Record<Knife,number[][]>={
 HYPER: [[0,0,0,0],[1,0,0,0],[1,1,0,0],[0,1,0,0],[0,0,1,0],[2,1,0,0]],
 VERTEX:[[1,1,0,0],[1,0,2,0],[1,1,0,0],[1,0,0,0],[1,2,0,0],[0,1,0,0]],
 QUAD:  [[0,0,0,0],[0,1,2,1],[0,1,0,1],[0,0,1,0],[1,1,2,2],[0,1,1,1]],
 EDGE:  [[0,0,0,0],[1,1,0,0],[0,1,0,0],[1,1,0,1],[0,0,0,1],[2,1,0,1]],
 TRIS:  [[1,1,2,1],[1,1,2,1],[1,1,0,1],[1,0,0,1],[2,2,2,2],[1,0,0,0]]
};
export class TextureBank {
 private readonly maps=new Map<string,THREE.Texture>();
 add(t:THREE.Texture){this.maps.set(t.name,t);}
 get(key:string){const map=this.maps.get(key);if(!map)throw Error('Missing material field '+key);return map;}
 dispose(){for(const t of this.maps.values())t.dispose();this.maps.clear();}
}

// Program flags are immutable throughout the session. Rebinding a colour,
// texture or finish only updates uniforms on a program prepared at startup.
export class MaterialBinding {
 readonly material:THREE.MeshPhysicalMaterial;
 private readonly hardware:THREE.MeshPhysicalMaterial|null;
 private readonly detail={
  profileMap:{value:null as THREE.Texture|null},grainMap:{value:null as THREE.Texture|null},bodyMap:{value:null as THREE.Texture|null},
  accents:{value:new THREE.Vector4()},response:{value:new THREE.Vector4()},optical:{value:new THREE.Vector4()},substrate:{value:new THREE.Vector4()},finishMode:{value:new THREE.Vector4()},
  inkA:{value:new THREE.Color()},inkB:{value:new THREE.Color()},inkC:{value:new THREE.Color()},
  viewAnchor:{value:new THREE.Vector3()},stageGel:{value:new THREE.Color()},lightShape:{value:0}
 };
 private knife:Knife;
 private role:Surface;
 private textures:TextureBank;
 constructor(knife:Knife,role:Surface,textures:TextureBank,compact=false){
  this.knife=knife;this.role=role;this.textures=textures;
  const film=knife==='VERTEX',resin=knife==='TRIS'&&role==='handle';
  this.material=new THREE.MeshPhysicalMaterial({
   name:knife+'_'+role.toUpperCase(),roughness:.36,metalness:1,
   side:THREE.DoubleSide,transparent:false,premultipliedAlpha:true,depthWrite:true,forceSinglePass:true,
   clearcoat:.001,anisotropy:.001,iridescence:film?.66:0,iridescenceIOR:1.75,iridescenceThicknessRange:[120,465],
   transmission:resin&&!compact?.64:0,thickness:.015,ior:1.495,attenuationDistance:.08,envMapIntensity:1.12,
  });
  const shaderKey='knives85-'+(film?'film':resin?'resin':'solid');
  this.material.customProgramCacheKey=()=>shaderKey;
  this.material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,this.detail);
   shader.vertexShader='attribute vec3 stock;attribute float slopeFace,finishGroup;varying vec3 vStock;varying float vSlope,vGroup;\n'+
    shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vStock=stock;vSlope=slopeFace;vGroup=finishGroup;');
   shader.fragmentShader=surfaceHeader+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    // Project the three shaped sources from the stage into view space. Product
    // motion travels through the beam. A reflection cannot be painted into base colour.
    vec3 falloffPoint=-vViewPosition-viewAnchor;
    if(lightShape==1.){
     float pool=length((falloffPoint.xy-vec2(-.18,.06))*vec2(.79,1.56));
     outgoingLight*=.135+1.12*(1.-smoothstep(.20,1.30,pool));
    }else if(lightShape==2.){
     float feather=dot(falloffPoint.xy,vec2(.82,-.57));
     outgoingLight*=.58+.74*smoothstep(-1.35,.86,feather);
    }else if(lightShape==3.){
     vec3 V=normalize(vViewPosition);
     float rimF=pow(1.-saturate(dot(V,nonPerturbedNormal)),2.0);
     float below=saturate(dot(nonPerturbedNormal,normalize(vec3(-.14,-1.,-.08))));
     float ringReturn=pow(saturate(dot(reflect(-V,normal),normalize(vec3(.12,-.91,.41)))),mix(68.,5.,roughnessFactor));
     outgoingLight+=stageGel*((.18+.76*below)*rimF+.35*below*below+.62*ringReturn)*(1.-.56*roughnessFactor);
    }
    // Roll off high radiance before the multisample resolve. A tiny polished facet
    // must not dominate the neighbouring coverage samples in the same pixel.
    float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
    if(peak>.72){
     float excess=peak-.72;
     outgoingLight*=(.72+excess/(1.+excess/1.35))/peak;
    }
    #include <opaque_fragment>`);

   shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',finishFragment);
   const pbr=THREE.ShaderChunk.lights_physical_fragment
    .replace('material.roughness += geometryRoughness;',`
     material.roughness=max(material.roughness,.098+.18*bevel+.054*grazing);
     material.roughness+=geometryRoughness;`)
    .replace('material.anisotropy = length( anisotropyV );',`
     anisotropyV*=1.-.91*max(bevel,smoothstep(.71,.95,vSlope));
     material.anisotropy=length(anisotropyV);`)
    .replace('material.iridescenceThickness = iridescenceThicknessMaximum;',`
     material.iridescenceThickness=clamp(optical.y+optical.z*(body-.5)+19.*grain,80.,490.);`)
    .replace('material.clearcoat = clearcoat;', 'material.clearcoat=mix(clearcoat,substrate.w,resin);');
   shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',pbr);
   const environment=THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
    'bentNormal = normalize( cross( bentNormal, bitangent ) );',`
     // Looking along the grain leaves its projection undefined. Return smoothly
     // to the surface normal there instead of amplifying a near-zero direction.
     vec3 projected=cross(bentNormal,bitangent);
     float projection=dot(projected,projected);
     bentNormal=mix(normal,projected*inversesqrt(max(projection,1.e-7)),smoothstep(.0001,.018,projection));`);
   shader.fragmentShader=shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',environment);

   shader.fragmentShader=shader.fragmentShader.replace('#include <aomap_fragment>',`
     // Two camera-side strip reflections supplement the fixed environment. Their
     // angular blur follows the material lobe. No screen-space light is painted.
     if(lightShape==4.||lightShape==2.){
      vec3 reflection=reflect(-geometryViewDir,normal);
      float rough=material.roughness;
      bool low=lightShape==2.;
      vec2 axis=low?vec2(-.68,.73):vec2(.31,.951);
      float defocus=rough*rough*.68;
      // A black flag beside the main softbox gives a polished surface a dark
      // reflection to travel through. Its edge defocuses with the specular lobe.
      if(!low){
       float edge=dot(reflection.xy,vec2(.5,.866))+.058;
       float spread=.092+.68*rough*rough;
       float flag=1.-smoothstep(.0,spread,abs(edge));
       reflectedLight.indirectSpecular*=1.-.825*flag;
      }
      float strip=abs(dot(reflection.xy,axis)+(low?.086:.235));
      float width=(low?.062:.081)+defocus;
      float beam=exp(-strip*strip/(width*width))*.085/width;
      float bounce=1.-smoothstep(.0,.48+defocus,abs(reflection.y+.22));
      float brightness=(low?.48:.67)*beam+(low?.078:.158)*bounce;
      vec3 tint=low?vec3(.56,.71,.96):vec3(.80,.89,1.);
      #ifdef USE_IRIDESCENCE
       brightness*=.42;
      #endif
      reflectedLight.indirectSpecular+=tint*brightness*max(0.,reflection.z)*material.specularColorBlended;
     }
   `);
   const through=THREE.ShaderChunk.transmission_fragment.replace('material.transmission = transmission;','material.transmission = transmission*resin;');
   shader.fragmentShader=shader.fragmentShader.replace('#include <transmission_fragment>',through+`
    if(resin>.001){
     float rim=pow(1.-saturate(dot(normal,normalize(vViewPosition))),2.);
     totalDiffuse+=resin*substrate.x*(.16+.58*rim)*(reflectedLight.indirectDiffuse+.22*reflectedLight.directDiffuse);
     #if defined(ENVMAP_TYPE_CUBE_UV) && !defined(USE_TRANSMISSION)
      vec3 ray=inverseTransformDirection(refract(-geometryViewDir,normal,.68),viewMatrix);
      vec3 blur=textureCubeUV(envMap,envMapRotation*ray,.32+.44*roughnessFactor).rgb;
      totalDiffuse+=resin*blur*diffuseColor.rgb*(.18+.28*rim);
     #endif
    }`);
  };
  this.hardware=knife==='TRIS'&&role==='metals'?new THREE.MeshPhysicalMaterial():null;
  if(this.hardware){
   // Dedicated metallic fittings keep a neutral reflection next to the translucent accent.
   this.hardware.copy(this.material);this.hardware.onBeforeCompile=this.material.onBeforeCompile;
   this.hardware.customProgramCacheKey=()=>shaderKey;
  }
 }
 setStage(id:LightPreset,anchor:THREE.Vector3,gel:THREE.Color){
  this.detail.lightShape.value=id==='spotlight'?1:id==='penumbra'?2:id==='rimlight'?3:id==='studio'?4:0;
  this.detail.viewAnchor.value.copy(anchor);this.detail.stageGel.value.copy(gel);
 }
 forPart(name:string){
  return this.hardware&&!name.toLowerCase().includes('__clip_back__')?this.hardware:this.material;
 }
 select(finish:Finish){
  const {knife,role,material:m,detail:u}=this,i=finish.style;
  const [field,period,r,v,a,h,coat=0,coatBlur=.18]=PROFILES[knife][role][i];
  const colours=catalogue[knife][role].colors[finish.color].hex;
  const wood=(knife==='QUAD'||knife==='TRIS')&&role==='handle';
  const resin=wood&&knife==='TRIS',carbon=field==='twill'&&role==='handle',film=knife==='VERTEX'&&!carbon;
  const etched=['wave','drop','ladder','feather'].includes(field);
  const dark=knife==='HYPER'&&role==='handle'&&i<2;
  const grain=wood?'pores':field==='brush'||field==='satin'?'polish':'brush';
  const metal=wood||carbon?0:dark?.42:film?.91:.985;
  const ink=(out:THREE.Color,hex:string)=>{
   out.set(hex);
   if(metal>.8){
    const floor=knife==='HYPER'?.114:knife==='VERTEX'?.079:.035;
    out.lerp(white,floor);
   }
   if(carbon)out.multiplyScalar(.57);
   return out;
  };
  const accent=colours[1]??colours[0];
  ink(u.inkA.value,colours[0]);ink(u.inkB.value,accent);ink(u.inkC.value,colours[2]??accent);
  if(wood&&colours.length===1)u.inkB.value.multiplyScalar(.42);
  if(carbon)u.inkB.value.lerp(u.inkA.value,.69);
  if(etched&&role==='blade')u.inkA.value.multiplyScalar(knife==='HYPER'?.67:.84);
  u.profileMap.value=this.textures.get('detail/'+field);
  u.grainMap.value=this.textures.get('detail/'+grain);
  u.bodyMap.value=this.textures.get('detail/vein');
  u.accents.value.fromArray(role==='metals'?accents[knife][finish.color]:[-1,-1,-1,-1]);
  u.response.value.set(1/period,r,v,a);
  u.optical.value.set(h,[332,294,365,409,272,348][finish.color],i===2||etched?116:44,film?1:0);
  u.substrate.value.set([.32,.2,.79,.43,.48,.19][i],0,[.18,.12,.19,.28,.16,.28][i],resin?.83:coat);
  u.finishMode.value.set(Number(wood),Number(resin),Number(etched),Number(carbon));
  m.metalness=metal;m.roughness=r;
  m.anisotropy=carbon?.18:Math.max(.001,Number(directions[knife][role][i]?.[1]??(field==='brush'?.36:.001)));
  m.iridescence=knife==='VERTEX'?(film?[.72,.59,.56,.64,.65,.54][i]:.0001):0;
  m.clearcoat=Math.max(.0001,coat);m.clearcoatRoughness=coatBlur;m.attenuationColor.copy(u.inkB.value).lerp(white,.4);
  m.userData.preset=knife+'/'+role+'/C0'+(finish.color+1)+'/S0'+(finish.style+1);
  if(this.hardware){
   this.hardware.roughness=m.roughness;this.hardware.metalness=.96;
   this.hardware.anisotropy=m.anisotropy;this.hardware.clearcoat=.015;
   m.metalness=i===3?.85:.19;
  }
 }
 dispose(){this.material.dispose();this.hardware?.dispose();}
}
