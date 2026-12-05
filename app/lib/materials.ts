import * as THREE from 'three';
import {microFinishes,surfaceHeader} from './surface-detail.ts';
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

// The collection owns the maps. A selection only rebinds textures already on the GPU.
export class TextureBank {
 private readonly maps=new Map<string,THREE.Texture>();
 add(texture:THREE.Texture){this.maps.set(texture.name,texture);}
 get(url:string){
  const texture=this.maps.get(url);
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
  plateAxis:{value:new THREE.Vector3()},finishCurvature:{value:null as THREE.Texture|null},timberNormal:{value:null as THREE.Texture|null},
  finishTint:{value:new THREE.Color(1,1,1)},microKind:{value:0},microStrength:{value:0},microSeed:{value:0},
  etchRelief:{value:0},grainMix:{value:0},volumeStyle:{value:0},curvatureStrength:{value:1},faceGrain:{value:0},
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
   const etchedFinish=studioOnly?`
    #ifdef USE_ROUGHNESSMAP
     if(etchRelief>.5){
      float lowLight=1.-smoothstep(.15,.55,dot(outgoingLight,vec3(.2126,.7152,.0722)));
      float relief=clamp(.85+2.25*(texelRoughness.g-.31),.60,1.16);
      outgoingLight*=mix(1.,relief,lowLight);
     }
    #endif`:'';
   shader.fragmentShader='uniform float etchRelief,faceGrain;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    ${etchedFinish}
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
     roughnessFactor=clamp(roughnessFactor+.025*curvature.g,.14+.14*curvature.r+.05*edgeFilter,.95);
     diffuseColor.rgb*=finishTint;
     vec3 chip=sRGBTransferOETF(vec4(diffuseColor.rgb,1.0)).rgb;
     vec3 conductor=sRGBTransferEOTF(vec4(0.185+0.78*sqrt(max(chip,vec3(0.0))),1.0)).rgb;
     diffuseColor.rgb=mix(diffuseColor.rgb,conductor,pbrLift)*texelRoughness.a;
     #ifdef USE_IRIDESCENCEMAP
      float oxideMask=filmData.r;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.37,0.385,0.40)*texelRoughness.a,oxideMask*pbrFilmSubstrate);
     #endif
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
     material.roughness=max(material.roughness,.14+.26*bevelFootprint+.06*grazingAngle);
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
   shader.fragmentShader=shader.fragmentShader.replace('#include <metalnessmap_fragment>',metallic);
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
   shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',normalChunk+(studioOnly?'':`
    #ifdef USE_NORMALMAP_TANGENTSPACE
     float polish=curvature.b;
     vec2 slope=microSlope(vStock,polish);
     #ifdef USE_TRANSMISSIONMAP
      float resinSurface=volumeData.r;
      slope=mix(slope,filteredSlope(vStock*(8.4+volumeStyle))* (.00075+.0002*volumeStyle),resinSurface);
     #endif
     normal=microNormal(-vViewPosition,normal,slope);
    #endif`));
   shader.fragmentShader=shader.fragmentShader.replace('#include <aomap_fragment>',`
    #include <aomap_fragment>
    #ifdef USE_ROUGHNESSMAP
     float cavity=mix(1.,texelRoughness.r,.75);
     reflectedLight.indirectDiffuse*=cavity;
     reflectedLight.indirectSpecular*=computeSpecularOcclusion(saturate(dot(geometryNormal,geometryViewDir)),cavity,material.roughness);
    #endif`);
   shader.fragmentShader=shader.fragmentShader.replace('#include <transmission_fragment>',`
    #ifdef USE_CLEARCOATMAP
     vec3 optical=volumeData.rgb;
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
  this.material.customProgramCacheKey=()=> studioOnly?'memento-studio-82':'memento-pbr-82';
  this.hardware=knife==='TRIS'&&role==='metals'?this.material.clone():null;
  this.renderMaterials=this.hardware?[this.material,this.hardware]:[this.material];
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
   this.detail.microKind.value=microFinishes[knife][role][s];this.detail.microSeed.value=(role==='handle'?13:5)+s*7.9;
   this.detail.microStrength.value=paths.override?0:(role==='handle'?.010:role==='metals'?.006:.005)*(this.detail.microKind.value===4?.42:1);
   this.detail.grainMix.value=timber?([.88,1.05,.72,1.38,.67,.52][s]):0;
   this.detail.etchRelief.value=knife==='TRIS'&&role==='blade'&&s<2&&!paths.override?1:0;
   this.detail.curvatureStrength.value=paths.override?0:1;this.detail.volumeStyle.value=s;
   this.detail.finishTint.value.set(role==='metals'&&!paths.override?metalTints[knife][s]:'#ffffff');
   const previousFlags=[!!m.map,!!m.iridescenceMap,!!m.clearcoatMap,!!m.transmissionMap,!!m.anisotropyMap].join();
   m.anisotropy=paths.anisotropy;m.anisotropyMap=direction;
   m.map=base;m.normalMap=normal;m.roughnessMap=orm;m.metalnessMap=orm;m.aoMap=null;
   m.iridescence=film ? .87 : 0;m.iridescenceIOR=1.84;m.iridescenceThicknessRange=[70,490];
   m.iridescenceMap=film?optics:null;m.iridescenceThicknessMap=film?optics:null;
   m.clearcoat=resin ? .64 : 0;m.clearcoatMap=resin?optics:null;m.clearcoatRoughness=polishedResin ? .18 : .32;
   m.transmission=resin&&!this.studioOnly?[.62,.86,.54,.66,.78,.70][s]:0;m.transmissionMap=resin&&!this.studioOnly?optics:null;
   m.thickness=.012;m.thicknessMap=resin&&!this.studioOnly?optics:null;m.ior=1.50;m.attenuationDistance=.13;
   const palette=catalogue[knife][role].colors[finish.color].hex;
   m.attenuationColor.set(resin?palette[Math.min(1,palette.length-1)]:'#ffffff').lerp(white,.47);
   this.scattering.value=resin?[.28,.15,.68,.33,.40,.22][s]:0;
   this.useFilmSubstrate.value=paths.override?0:1;
   this.lift.value=!paths.override&&knife==='HYPER'&&((role==='blade'&&s===5)||(role==='handle'&&[2,3,4].includes(s)))?1:0;
   const flags=[!!m.map,!!m.iridescenceMap,!!m.clearcoatMap,!!m.transmissionMap,!!m.anisotropyMap].join();
   if(flags!==previousFlags)m.needsUpdate=true;
   m.userData.preset=paths.base+'|'+paths.orm;this.syncHardware();
 }
 dispose(){this.webPresets.length=0;this.material.dispose();this.hardware?.dispose();}
}
