// Fields are continuous in rest space. No UV artwork, printable layers, signed
// distance logos, projected graphics or baked highlights enter the colour path.
export const surfaceHeader=`
varying vec3 vStock;
varying float vSlope,vGroup;
uniform sampler2D profileMap,grainMap,bodyMap;
uniform vec3 inkA,inkB,inkC,viewAnchor,stageGel;
uniform vec4 accents,response, optical, substrate, finishMode;
uniform float lightShape;
vec3 microNormal(vec3 surf,vec3 n,vec2 slope) {
 vec3 dx=dFdx(surf),dy=dFdy(surf),sx=dFdx(vStock),sy=dFdy(vStock);
 float scale=sqrt((dot(dx,dx)+dot(dy,dy))/max(dot(sx,sx)+dot(sy,sy),1.e-12));
 vec3 r1=cross(dy,n),r2=cross(n,dx);
 float det=dot(dx,r1);
 vec3 grad=scale*(slope.x*r1+slope.y*r2);
 return normalize(n-clamp(grad*sign(det)/max(abs(det),1.e-10),vec3(-.14),vec3(.14)));
}
`;

export const finishFragment=`
 #include <normal_fragment_begin>
 vec2 local=vStock.xy+vStock.z*vec2(.17,.43);
 vec2 coord=local*response.x;
 float pixelWidth=max(length(dFdx(coord)),length(dFdy(coord)));
 float fade=1.-smoothstep(.017,.115,pixelWidth);
 float baseH=texture2D(profileMap,coord).r-.5;
 float micro=texture2D(grainMap,local*vec2(.035,.081)).r-.5;
 float turn=max(length(dFdx(nonPerturbedNormal)),length(dFdy(nonPerturbedNormal)));
 float grazing=1.-saturate(dot(nonPerturbedNormal,normalize(vViewPosition)));
 float bevel=max(smoothstep(.02,.28,turn),grazing*grazing);
 float gate=fade*(1.-.85*bevel);
 float grain=(baseH+micro*.21)*gate;
 float edgeTone=smoothstep(.105,.47,vSlope);
 float body=texture2D(bodyMap,local*vec2(.0064,.0147)+vec2(.107,.683)).r;
 vec3 tint=mix(inkA,inkB,edgeTone);
 tint=mix(tint,inkC,smoothstep(.67,.96,vSlope));
 float glossVariation=grain*response.z;
 float lift=grain*response.w;
 float resin=0.;
 if(finishMode.x>0.5){
  // Continuous quarter-sawn cut. The anisotropic pores carry height, the
  // longer field changes only the substrate, never the projected silhouette.
  vec2 grainUV=vec2(local.x*.0061,local.y*.0408);
  float taper=texture2D(bodyMap,grainUV*vec2(.42,.52)).r-.5;
  grainUV.y+=.105*taper+.042*(body-.5);
  float fibres=texture2D(grainMap,grainUV).r-.5;
  float band=grainUV.y*9.5+body*1.14+taper*2.35;
  float veins=sin(6.2831853*band);
  float grainWeight=clamp(.47+.73*fibres+.46*taper+.12*veins+.32*(body-.5),0.,1.);
  tint=mix(inkA,finishMode.y>.5?inkA*.48:inkB,grainWeight);
  tint*=.95+.42*fibres+.15*veins+.14*taper;
  lift*=.62;
  if(finishMode.y>.5){
   float edge=local.y*.012+1.48*(body-.5)+.82*taper+.54*(texture2D(bodyMap,local*vec2(.014,.019)).r-.5);
   resin=smoothstep(-.032,.04,edge);
   float cloud=texture2D(bodyMap,local*vec2(.015,.028)+normalize(vViewPosition).xy*.032).r;
   tint=mix(tint,mix(inkB,inkC,.7*cloud*cloud)*(.65+.74*cloud),resin);
   glossVariation=mix(glossVariation,(body-.5)*.045,resin);
   lift*=1.-.82*resin;
  }
 }else if(finishMode.z>.5){
  // The modulation is intrinsic to the layers of the selected alloy.
  tint=mix(inkA,inkB,clamp(.42+grain*1.15,0.,1.));
  lift*=.85;
 }else if(finishMode.w>.5){
  tint=mix(inkA,inkB,.22+.38*body);
  lift*=1.55;
 }
 if(optical.w>.5){
  float ox=clamp(.32+body*.32+grain*.42,0.,1.);
  tint=mix(tint,mix(inkA,inkB,ox),.46);
 }
 if(vGroup>.5&&accents.x>=0.){
  float channel=vGroup<1.5?accents.x:vGroup<2.5?accents.y:vGroup<3.5?accents.z:accents.w;
  vec3 tone=channel<.5?inkA:channel<1.5?inkB:inkC;
  tint=mix(tint,tone,.92);
 }
 diffuseColor.rgb=clamp(tint*(1.+lift),vec3(.003),vec3(.94));
 roughnessFactor=clamp(mix(response.y,substrate.z,resin)+glossVariation,.1,.91);
 float amp=response.w>0.?optical.x:0.;
 vec2 slope=vec2(dFdx(baseH),dFdy(baseH))*amp*gate*(1.-.86*resin);
 normal=microNormal(-vViewPosition,normal,slope);
 #ifdef USE_ANISOTROPY
  // Keep the basis orthonormal even where an end face turns away from the long axis.
  vec3 axisT=tbn[0]-normal*dot(tbn[0],normal);
  float axisSq=dot(axisT,axisT);
  vec3 fallback=abs(normal.x)>.8?vec3(0.,1.,0.):vec3(1.,0.,0.);
  axisT=axisSq>.00001?axisT*inversesqrt(axisSq):normalize(cross(fallback,normal));
  tbn=mat3(axisT,normalize(cross(normal,axisT)),normal);
 #endif
`;
