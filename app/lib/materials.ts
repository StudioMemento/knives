import * as THREE from 'three';
import {PROFILES} from './relief.ts';
import type {LightPreset} from './light-presets';
import {surfaceHeader} from './surface-detail.ts';
import catalogue from './catalogue-data.json' with {type:'json'};
import overrides from './pbr-overrides.json' with {type:'json'};
import directions from './pbr-directions.json' with {type:'json'};
import type {Finish,Surface,KNIVES} from './state';

type Knife=typeof KNIVES[number];
export type TextureLevel='lo'|'web';
type Override={optics?:boolean;direction?:boolean};
const overridePairs:Record<string,Override>=overrides;
const numberId=(value:number)=>String(value+1).padStart(2,'0');

const metalTints:Record<Knife,string[]>={HYPER:['#e8eef5','#f5f5f8','#e6e9ec','#fff8ee','#e1e4e6','#e9ecf4'],
    QUAD:['#fff8ea','#fffcf8','#ffd5a7','#ffdb93','#f1f3ff','#fff1d2'],EDGE:['#f0f3ff','#f2f4f4','#e0e6ea','#dddfe2','#f1eeee','#f7fcff'],
    VERTEX:['#e6e9ff','#fff8ff','#e1f3ef','#eff0ff','#edfaff','#ececf6'],TRIS:['#f3f5f6','#fff6e8','#e6e9ec','#ffe8cb','#faffff','#e8f4fa']};
const white=new THREE.Color(1,1,1);
// Measured median of green ORM texels, excluding the empty atlas margins.
const roughnessMedian={
 HYPER:{blade:[72,42,141,114,78,87],handle:[135,48,84,126,120,72],metals:[69,42,81,51,78,63]},
 VERTEX:{blade:[48,75,120,80,75,100],handle:[69,114,57,87,120,87],metals:[60,36,66,78,45,78]},
 EDGE:{blade:[78,117,117,144,81,99],handle:[111,150,84,123,87,42],metals:[48,60,75,75,66,39]},
 TRIS:{blade:[90,93,87,84,129,78],handle:[90,84,87,99,84,129],metals:[36,54,51,48,36,57]},
 QUAD:{blade:[72,93,36,72,105,123],handle:[96,108,84,135,66,45],metals:[57,30,66,51,78,54]},
};

// The collection owns the maps. A selection only rebinds textures already on the GPU.
export class TextureBank {
 private readonly shared?:TextureBank;
 constructor(shared?:TextureBank){this.shared=shared;}
 private readonly maps=new Map<string,THREE.Texture>();
 add(texture:THREE.Texture){this.maps.set(texture.name,texture);}
 get(url:string):THREE.Texture{
  const texture=this.maps.get(url)??this.shared?.get(url);
  if(!texture)throw Error('The finish catalogue is incomplete: '+url);
  return texture;
 }
 dispose(){for(const texture of this.maps.values())texture.dispose();this.maps.clear();}

}

export function materialPaths(knife:Knife,role:Surface,finish:Finish,level:TextureLevel,flat?:Override){
 const color='C'+numberId(finish.color),style='S'+numberId(finish.style);
 const root='/pbr/'+knife.toLowerCase()+'/'+role;
 const override=flat??overridePairs[[knife,role,color,style].join('/')];
 const folder=override?root+'/overrides/'+color+'_'+style+'/'+level:root+'/'+level;
 const stem=override?'':color+'_';
 const physical=override?'':style+'_';
 const native=root+'/'+level+'/';
 const optics=override?.optics?folder+'/Optics.webp':knife==='VERTEX'?native+color+'_Optics.webp':knife==='TRIS'&&role!=='blade'?native+'Optics.webp':null;
 const directionPreset=directions[knife][role][finish.style];
 const direction=override?.direction?folder+'/Anisotropy.webp':directionPreset?native+'Direction_'+directionPreset[0]+'.webp':null;
 const anisotropy=directionPreset?Number(directionPreset[1]):override?.direction?1:0;
 const curvature=native+'Curvature.webp';
 const timber=!override&&role==='handle'&&(knife==='TRIS'||knife==='QUAD')?native+color+'_GrainNormal.webp':null;
 return {direction,anisotropy,curvature,timber,base:folder+'/'+stem+'BaseColor.webp',normal:folder+'/'+physical+'NormalGL.webp',orm:folder+'/'+physical+'ORM.webp',optics,override};
}

export class MaterialBinding {
 readonly material:THREE.MeshPhysicalMaterial;
 readonly renderMaterials:THREE.MeshPhysicalMaterial[];
 private readonly hardware:THREE.MeshPhysicalMaterial|null;
 private readonly webPresets:ReturnType<MaterialBinding['resolve']>[]=[];
 private readonly studioOnly:boolean;
 private lift={value:0};
 private scattering={value:0};
 private useFilmSubstrate={value:1};

 private readonly detail={
  surfaceSignal:{value:null as THREE.Texture|null},
  surfaceResponse:{value:new THREE.Vector4()},surfaceLayer:{value:new THREE.Vector4()},
  occlusionWeight:{value:1},lightShape:{value:0},viewAnchor:{value:new THREE.Vector3()},stageGel:{value:new THREE.Color()},
  plateAxis:{value:new THREE.Vector3()},finishCurvature:{value:null as THREE.Texture|null},timberNormal:{value:null as THREE.Texture|null},
  finishTint:{value:new THREE.Color(1,1,1)},
  grainMix:{value:0},volumeStyle:{value:0},curvatureStrength:{value:1},faceGrain:{value:0},
 };
 private readonly knife:Knife;
 private readonly role:Surface;
 private readonly textures:TextureBank;
 constructor(knife:Knife,role:Surface,textures:TextureBank,studioOnly=false){
  this.studioOnly=studioOnly;
  this.knife=knife;this.role=role;this.textures=textures;
  this.material=new THREE.MeshPhysicalMaterial({
   name:knife+'_'+role.toUpperCase(),color:0xffffff,roughness:1,metalness:1,
   envMapIntensity:1.16,side:THREE.DoubleSide,transparent:false,premultipliedAlpha:true,depthWrite:true,forceSinglePass:true,
  });
  this.material.normalScale.setScalar(role==='blade'?.53:role==='metals'?.78:.86);
  this.material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,this.detail);
   shader.vertexShader='attribute vec3 stock; varying vec3 vStock; uniform vec3 plateAxis;\n'+shader.vertexShader.replace('#include <beginnormal_vertex>',`
    #include <beginnormal_vertex>
    float alignment=dot(normalize(objectNormal),plateAxis);
    // Keep broad panels on the same reflection plane across split vertices. The raised edges retain their normals.
    objectNormal=normalize(mix(objectNormal,sign(alignment)*plateAxis,.97*smoothstep(.954,.988,abs(alignment))));
   `).replace('#include <begin_vertex>','#include <begin_vertex>\n vStock=stock;');
   shader.fragmentShader=surfaceHeader+shader.fragmentShader;
   shader.fragmentShader='uniform float faceGrain;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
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
   shader.uniforms.pbrLift=this.lift;
   shader.uniforms.pbrScatter=this.scattering;
   shader.uniforms.pbrFilmSubstrate=this.useFilmSubstrate;
   shader.uniforms.resinTint={value:this.material.attenuationColor};
   shader.fragmentShader='uniform vec3 resinTint;\nuniform float pbrLift;\nuniform float pbrScatter;\nuniform float pbrFilmSubstrate;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
    #include <roughnessmap_fragment>
    #ifdef USE_ROUGHNESSMAP
     vec3 curvature=texture2D(finishCurvature,vRoughnessMapUv).rgb*curvatureStrength;
     #ifdef USE_TRANSMISSIONMAP
      vec4 volumeData=texture2D(transmissionMap,vTransmissionMapUv);
     #elif defined(USE_CLEARCOATMAP)
      vec4 volumeData=texture2D(clearcoatMap,vClearcoatMapUv);
     #endif
     #ifdef USE_IRIDESCENCEMAP
      vec4 filmData=texture2D(iridescenceMap,vIridescenceMapUv);
     #endif
     float footprint=max(length(dFdx(vStock)),length(dFdy(vStock)));
     float edgeFilter=smoothstep(.028,.35,footprint)*max(curvature.r,curvature.b);
     // A common substrate coordinate crosses UV seams and follows each animated part.
     vec2 surfaceUV=(vStock.xy+vStock.z*vec2(.174,.463))*surfaceResponse.x;
     float heightField=texture2D(surfaceSignal,surfaceUV).r-.5;
     float coverage=1.-smoothstep(.028,.12,max(length(dFdx(surfaceUV)),length(dFdy(surfaceUV))));
     float detailField=heightField*coverage*(1.-.74*curvature.b);
     float substrate=surfaceResponse.y+clamp(texelRoughness.g-surfaceLayer.y,-.32,.32)*.85;
     float materialMix=surfaceLayer.w;
     #ifdef USE_CLEARCOATMAP
      materialMix*=1.-.78*volumeData.r;
     #endif
     roughnessFactor=mix(roughnessFactor,substrate-detailField*surfaceResponse.z,materialMix);
     roughnessFactor=clamp(roughnessFactor+.024*curvature.g,.087+.105*curvature.r+.05*edgeFilter,.94);
     diffuseColor.rgb*=finishTint;
     vec3 chip=sRGBTransferOETF(vec4(diffuseColor.rgb,1.0)).rgb;
     vec3 conductor=sRGBTransferEOTF(vec4(0.185+0.78*sqrt(max(chip,vec3(0.0))),1.0)).rgb;
     diffuseColor.rgb=mix(diffuseColor.rgb,conductor,pbrLift)*texelRoughness.a;
     #ifdef USE_IRIDESCENCEMAP
      float oxideMask=filmData.r;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.37,0.385,0.40)*texelRoughness.a,oxideMask*pbrFilmSubstrate);
      filmData.g=clamp(filmData.g+max(0.,surfaceLayer.z)*detailField,.008,.992);
     #endif
     diffuseColor.rgb*=clamp(1.+detailField*surfaceResponse.w*1.65,.42,1.52);
     diffuseColor.rgb=min(diffuseColor.rgb,vec3(.98));
    #endif`);
   // All surface presets pack metallic with roughness, and each optical family shares one texture.
   // Reuse the samples to keep the physical shader inside mobile sampler budgets.
   const metallic=THREE.ShaderChunk.metalnessmap_fragment.replace('texture2D( metalnessMap, vMetalnessMapUv )','texelRoughness');
   const physical=THREE.ShaderChunk.lights_physical_fragment
    .replace('vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;',
     // Keep the length of the filtered direction. In a mip with disagreeing
     // directions, normalizing the near-zero vector would restore a sharp glint.
     'vec2 anisotropyV = anisotropyMat * (2.0 * anisotropyPolar.rg - 1.0) * anisotropyPolar.b;')
    .replace('material.roughness += geometryRoughness;',`
     #ifdef USE_NORMALMAP_TANGENTSPACE
      vec3 dxNormal=dFdx(mapN),dyNormal=dFdy(mapN);
      float variance=min(.12,.42*(dot(dxNormal,dxNormal)+dot(dyNormal,dyNormal)));
      material.roughness=sqrt(material.roughness*material.roughness+variance);
     #endif
     // Broaden the specular lobe where a bevel or a grazing face is subpixel.
     material.roughness=max(material.roughness,.092+.235*bevelFootprint+.052*grazingAngle);
     material.roughness+=geometryRoughness;`)
    .replace('material.anisotropy = saturate( material.anisotropy );',
     'material.anisotropy=saturate(material.anisotropy*(1.-.72*bevelFootprint));')
    .replace('material.anisotropy = length( anisotropyV );',`
     // Face-applied brushing and weave stop at the cut sides of the stock. UV
     // charts on those narrow walls can alternate orientation on each triangle.
     if(faceGrain>.5){
      vec3 stockNormal=cross(dFdx(vStock),dFdy(vStock));
      float face=stockNormal.z*stockNormal.z/max(dot(stockNormal,stockNormal),1.e-18);
      anisotropyV*=smoothstep(.06,.68,face);
     }
     material.anisotropy = length( anisotropyV );`)
    .replace('texture2D( clearcoatMap, vClearcoatMapUv ).x','volumeData.r')
    .replace('texture2D( iridescenceMap, vIridescenceMapUv ).r','filmData.r')
    .replace('texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g','filmData.g');
   const transmission=THREE.ShaderChunk.transmission_fragment
    .replace('texture2D( transmissionMap, vTransmissionMapUv ).r','volumeData.r')
    .replace('texture2D( thicknessMap, vThicknessMapUv ).g','volumeData.g');
   shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',physical);
   const environment=THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
    'bentNormal = normalize( cross( bentNormal, bitangent ) );',`
     // Looking along the grain leaves its projection undefined. Return smoothly
     // to the surface normal there instead of amplifying a near-zero direction.
     vec3 projected=cross(bentNormal,bitangent);
     float projection=dot(projected,projected);
     bentNormal=mix(normal,projected*inversesqrt(max(projection,1.e-7)),smoothstep(.0001,.018,projection));`);
   shader.fragmentShader=shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',environment);
   shader.fragmentShader=shader.fragmentShader.replace('#include <metalnessmap_fragment>',metallic+`
    #ifdef USE_ROUGHNESSMAP
     if(surfaceLayer.z<0.)metalnessFactor=max(metalnessFactor,-surfaceLayer.z);
    #endif`);
   shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',`
    #include <normal_fragment_begin>
    float normalTurn=max(length(dFdx(nonPerturbedNormal)),length(dFdy(nonPerturbedNormal)));
    float grazingAngle=1.-saturate(dot(nonPerturbedNormal,normalize(vViewPosition)));
    float bevelFootprint=max(smoothstep(.018,.23,normalTurn),grazingAngle*grazingAngle);
   `);
   const normalChunk=THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;',`
    if(grainMix>.001){
     vec3 wood=texture2D(timberNormal,vNormalMapUv).xyz*2.-1.;
     mapN=normalize(vec3(mapN.xy/max(.25,mapN.z)+wood.xy/max(.25,wood.z)*grainMix,1.));
    }
    mapN.xy *= normalScale*mix(1.,.35,bevelFootprint);`);
   shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',normalChunk+`
    #ifdef USE_NORMALMAP_TANGENTSPACE
     // A single, prefiltered physical mask modulates height, reflectance and gloss.
     // Reduce unresolved slopes, especially at narrow glancing angles.
     vec2 slope=vec2(dFdx(heightField),dFdy(heightField))*surfaceLayer.x*coverage;
     slope*=mix(1.,.18,max(bevelFootprint,curvature.b));
     #ifdef USE_CLEARCOATMAP
      slope*=1.-.92*volumeData.r;
     #endif
     normal=microNormal(-vViewPosition,normal,slope);
    #endif`);
   shader.fragmentShader=shader.fragmentShader.replace('#include <aomap_fragment>',`
    #include <aomap_fragment>
    #ifdef USE_ROUGHNESSMAP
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
      #ifdef USE_IRIDESCENCEMAP
       brightness*=.42;
      #endif
      reflectedLight.indirectSpecular+=tint*brightness*max(0.,reflection.z)*material.specularColorBlended;
     }
     float cavity=1.-occlusionWeight*min(.90,1.38*(1.-texelRoughness.r));
     reflectedLight.indirectDiffuse*=cavity;
     reflectedLight.indirectSpecular*=computeSpecularOcclusion(saturate(dot(geometryNormal,geometryViewDir)),cavity,material.roughness);
    #endif`);
   shader.fragmentShader=shader.fragmentShader.replace('#include <transmission_fragment>',`
    #ifdef USE_CLEARCOATMAP
     vec3 optical=volumeData.rgb;
     // A shallow, view-dependent inclusion underneath TRIS' clear surface.
     vec2 incident=normalize(vViewPosition).xy;
     float cloudDepth=texture2D(surfaceSignal,surfaceUV+.028*incident).r;
     totalDiffuse*=mix(1.,.72+.57*cloudDepth,optical.r);
     totalDiffuse+=optical.r*resinTint*vec3(.030,.042,.052)*cloudDepth;
     float rim=pow(1.0-clamp(dot(normal,normalize(vViewPosition)),0.0,1.0),2.0);
     totalDiffuse+=pbrScatter*optical.b*(0.25+0.75*rim)*(reflectedLight.indirectDiffuse+0.3*reflectedLight.directDiffuse);
    #endif
    ${transmission}
    #if defined(USE_CLEARCOATMAP) && defined(ENVMAP_TYPE_CUBE_UV) && !defined(USE_TRANSMISSIONMAP)
     // Sample the captured studio through the tinted insert. The rest of the model draws once.
     vec3 through=refract(-normalize(vViewPosition),normal,1./1.50);
     through=transformDirectionByInverseViewMatrix(through,viewMatrix);
     vec3 interiorLight=textureCubeUV(envMap,envMapRotation*through,clamp(.24+roughnessFactor*.55,0.,1.)).rgb*envMapIntensity;
     float inclusion=stockNoise(vStock*vec3(.10,.30,.34)+vec3(volumeStyle*6.3,1.,2.));
     totalDiffuse=mix(totalDiffuse,interiorLight*resinTint*(.48+.18*inclusion),optical.r*(.50+.14*optical.g));
    #endif
    #if defined(USE_TRANSMISSIONMAP) && defined(USE_CLEARCOATMAP)
     // Refraction sees the opaque liners. The second sample is displaced along the refracted view
     // through the stock, giving inclusions parallax and depth as the product rotates.
     vec3 px=dFdx(vStock),py=dFdy(vStock);
     vec3 nx=dFdx(-vViewPosition),ny=dFdy(-vViewPosition);
     vec3 viewDir=normalize(vViewPosition);
     vec3 ray=normalize(px*dot(viewDir,normalize(nx))+py*dot(viewDir,normalize(ny))+vec3(.0001));
     vec3 interior=vStock-ray*(.32+optical.g*2.3);
     float vein=stockNoise(interior*vec3(.10,.30,.34)+vec3(volumeStyle*6.3,1.,2.));
     float filament=1.-smoothstep(.014,.11,abs(vein-.50));
     float cloud=volumeStyle<1.5?vein*.22:volumeStyle<2.5?(.28+.62*vein):volumeStyle<4.5?filament:vein*.42;
     material.transmissionAlpha=mix(1.,material.transmissionAlpha,.18);
     vec3 illumination=reflectedLight.indirectDiffuse+.31*reflectedLight.directDiffuse;
     totalDiffuse+=optical.r*pbrScatter*(.20+cloud)*illumination*(.49+.51*rim);
    #endif`);
  };
  this.material.customProgramCacheKey=()=> studioOnly?'memento-studio-84':'memento-pbr-84';
  this.hardware=knife==='TRIS'&&role==='metals'?this.material.clone():null;
  this.renderMaterials=this.hardware?[this.material,this.hardware]:[this.material];
 }
 setStage(id:LightPreset,anchor:THREE.Vector3,gel:THREE.Color,ao:number){
  this.detail.occlusionWeight.value=ao;
  this.detail.lightShape.value=id==='spotlight'?1:id==='penumbra'?2:id==='rimlight'?3:id==='studio'?4:0;
  this.detail.viewAnchor.value.copy(anchor);
  this.detail.stageGel.value.copy(gel);
 }
 setPlateAxis(rest:THREE.Matrix4){
  // The axis is expressed in each surface's local normal frame, so it follows the animated part.
  this.detail.plateAxis.value.set(0,0,1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(rest).transpose()).normalize();
 }
 forPart(name:string){
  return this.hardware&&!name.toLowerCase().includes('__clip_back__')?this.hardware:this.material;
 }
 private syncHardware(){
  if(!this.hardware)return;
  // Opaque fittings participate in the refraction prepass behind the resin insert.
  const source=this.material,hardware=this.hardware;
  const flagsChanged=!!hardware.map!==!!source.map||!!hardware.anisotropyMap!==!!source.anisotropyMap;
  hardware.onBeforeCompile=source.onBeforeCompile;hardware.customProgramCacheKey=source.customProgramCacheKey;
  hardware.map=source.map;hardware.normalMap=source.normalMap;
  hardware.roughnessMap=source.roughnessMap;hardware.metalnessMap=source.metalnessMap;
  hardware.anisotropy=source.anisotropy;hardware.anisotropyMap=source.anisotropyMap;
  if(flagsChanged)hardware.needsUpdate=true;
 }
 private resolve(finish:Finish,level:TextureLevel){
  const paths=materialPaths(this.knife,this.role,finish,level);
  const optional=(url:string|null)=>url?this.textures.get(url):null;
  return {paths,base:this.textures.get(paths.base),normal:this.textures.get(paths.normal),orm:this.textures.get(paths.orm),
   optics:optional(paths.optics),direction:optional(paths.direction),curvature:this.textures.get(paths.curvature),timber:optional(paths.timber)};
 }
 prepare(){
  for(let color=0;color<6;color++)for(let style=0;style<6;style++){
   this.webPresets[color*6+style]=this.resolve({color,style},'web');
  }
 }
 select(finish:Finish,level:TextureLevel){
   const {knife,role}=this,m=this.material;
   const prepared=level==='web'?this.webPresets[finish.color*6+finish.style]:undefined;
   const {paths,base,normal,orm,optics,direction,curvature,timber}=prepared??this.resolve(finish,level);
   const s=finish.style;
   const pattern=directions[knife][role][s]?.[0];
   this.detail.faceGrain.value=!paths.override?.direction&&(pattern==='Axial'||pattern==='Twill')?1:0;
   const film=knife==='VERTEX'&&!(role==='handle'&&s===5);
   const resin=knife==='TRIS'&&role!=='blade';
   const polishedResin=resin&&(role==='handle'?[1,2,4,5].includes(s):[0,2].includes(s));
   this.detail.finishCurvature.value=curvature;this.detail.timberNormal.value=timber??normal;
   const [label,period,roughness,variation,contrast,height,top=0,topBlur=.18]=PROFILES[knife][role][s];
   const coat=paths.override?0:top;
   const etched=label==='wave'||label==='drop'||label==='ladder'||label==='feather';
   const brushed=label==='brush'||label==='cross'||label==='coarse';
   const satin=knife==='HYPER'&&role==='blade'&&s!==1;
   const filmShift=film?(etched?.153:label==='crystal'?.128:label==='tumble'?.032:.005):0;
   const median=roughnessMedian[knife][role][s]/255;
   this.detail.surfaceSignal.value=this.textures.get('detail/'+label);
   this.detail.surfaceResponse.value.set(1/period,roughness,variation,contrast);
   this.detail.surfaceLayer.value.set(paths.override?0:height,median,paths.override?0:satin?-.96:filmShift,paths.override?0:1);
   m.normalScale.setScalar(paths.override?1:etched?.79:brushed?.86:label==='polish'?.33:label==='twill'?.38:1.04);
   this.detail.grainMix.value=timber?([.88,1.05,.72,1.38,.67,.52][s]):0;

   this.detail.curvatureStrength.value=paths.override?0:1;this.detail.volumeStyle.value=s;
   this.detail.finishTint.value.set(role==='metals'&&!paths.override?metalTints[knife][s]:'#ffffff');
   const previousFlags=[!!m.map,m.clearcoat>0,!!m.iridescenceMap,!!m.clearcoatMap,!!m.transmissionMap,!!m.anisotropyMap].join();
   m.anisotropy=label==='twill'?.19:paths.anisotropy;m.anisotropyMap=direction;
   m.map=base;m.normalMap=normal;m.roughnessMap=orm;m.metalnessMap=orm;m.aoMap=null;
   m.iridescence=film ? ([.91,.73,.60,.82,.76,.69][s]) : 0;m.iridescenceIOR=1.84;m.iridescenceThicknessRange=[70,490];
   m.iridescenceMap=film?optics:null;m.iridescenceThicknessMap=film?optics:null;
   m.clearcoat=resin ? (coat||.64) : coat;m.clearcoatMap=resin?optics:null;m.clearcoatRoughness=coat?topBlur:polishedResin ? .18 : .32;
   m.transmission=resin&&!this.studioOnly?[.62,.86,.54,.66,.78,.70][s]:0;m.transmissionMap=resin&&!this.studioOnly?optics:null;
   m.thickness=.012;m.thicknessMap=resin&&!this.studioOnly?optics:null;m.ior=1.50;m.attenuationDistance=.13;
   const palette=catalogue[knife][role].colors[finish.color].hex;
   m.attenuationColor.set(resin?palette[Math.min(1,palette.length-1)]:'#ffffff').lerp(white,.47);
   this.scattering.value=resin?[.28,.15,.68,.33,.40,.22][s]:0;
   this.useFilmSubstrate.value=paths.override?0:1;
   this.lift.value=!paths.override&&knife==='HYPER'&&(satin||(role==='handle'&&[2,3,4].includes(s)))?(satin&&s!==5?.73:1):0;
   const flags=[!!m.map,m.clearcoat>0,!!m.iridescenceMap,!!m.clearcoatMap,!!m.transmissionMap,!!m.anisotropyMap].join();
   if(flags!==previousFlags)m.needsUpdate=true;
   m.userData.preset=paths.base+'|'+paths.orm;this.syncHardware();
 }
 dispose(){this.webPresets.length=0;this.material.dispose();this.hardware?.dispose();}
}
