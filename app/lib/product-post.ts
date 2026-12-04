import * as THREE from 'three';
import {RAIL} from './choreography.ts';

// Both attachments are written by the physical material, including its final tangent-space normal.
export const gBufferHeader=`
layout(location=1) out highp vec4 surfaceData;
vec2 packSurfaceNormal(vec3 n) {
 n/=abs(n.x)+abs(n.y)+abs(n.z);
 vec2 p=n.z>=0.?n.xy:(1.-abs(n.yx))*mix(vec2(-1.),vec2(1.),step(vec2(0.),n.xy));
 return p*.5+.5;
}`;

const vertex='varying vec2 uvScreen;void main(){uvScreen=uv;gl_Position=vec4(position.xy,0.,1.);}';
const linearDepth=`
float viewZ(float depth){return .05*80./max(.0001,80.-depth*(80.-.05));}
`;
const curtain=`
uniform vec3 handoff; // sweep boundary, visible half, travel direction
float coverageAt(vec2 uv){
 if(handoff.y==0.)return 1.;
 float u=handoff.z>0.?uv.x:1.-uv.x;
 return smoothstep(-.075,.075,(u-handoff.x)*handoff.y);
}`;
const desktopFragment=`
varying vec2 uvScreen;
uniform sampler2D beauty, geometry, sceneDepth, background;
uniform mat4 lens, inverseLens;
uniform vec2 pixel;
${curtain}
uniform float aoRadius,aoAmount,aoBias,ssrAmount;
vec3 positionAt(vec2 uv,float depth) {
 vec4 p=inverseLens*vec4(uv*2.-1.,depth*2.-1.,1.);
 return p.xyz/p.w;
}
vec2 projectAt(vec3 p) {
 vec4 h=lens*vec4(p,1.);return .5+.5*h.xy/h.w;
}
vec3 unpackN(vec2 uv) {
 vec2 p=uv*2.-1.;vec3 n=vec3(p,1.-abs(p.x)-abs(p.y));
 n.xy-=mix(vec2(-1.),vec2(1.),step(vec2(0.),n.xy))*max(-n.z,0.);
 return normalize(n);
}
float occlusion(vec3 p,vec3 n) {
 vec2 radius=.5*vec2(lens[0][0],lens[1][1])*aoRadius/max(.05,-p.z);
 float acc=0.;vec2 dir=vec2(.739,.674);
 for(int i=0;i<12;i++){
  dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
  vec2 uv=uvScreen+dir*radius*sqrt((float(i)+.55)/12.);
  float d=texture2D(sceneDepth,uv).r;
  vec3 delta=positionAt(uv,d)-p;
  float dist=length(delta);
  acc+=max(0.,dot(n,delta)/max(.0001,dist)-aoBias)*(1.-smoothstep(.0,aoRadius,dist))*step(d,.999985);
 }
 return clamp(1.-aoAmount*acc*.48,.48,1.);
}
vec4 reflection(vec3 p,vec3 n,float rough) {
 vec3 direction=reflect(normalize(p),n);
 vec3 origin=p+n*.009;float travel=.024,previous=0.;
 for(int i=0;i<23;i++){
  vec3 point=origin+direction*travel;vec2 uv=projectAt(point);
  if(point.z>-.06||min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y))<.002)break;
  float depth=texture2D(sceneDepth,uv).r;
  if(depth<.999985){
   float delta=positionAt(uv,depth).z-point.z;
   if(delta>0.&&delta<.018+travel*.105&&travel>.045){
    float lo=previous,hi=travel;
    for(int j=0;j<3;j++){
     float m=.5*(lo+hi);vec3 q=origin+direction*m;vec2 uq=projectAt(q);
     if(positionAt(uq,texture2D(sceneDepth,uq).r).z>q.z)hi=m;else lo=m;
    }
    uv=projectAt(origin+direction*hi);
    vec3 other=unpackN(texture2D(geometry,uv).rg);
    float valid=smoothstep(.03,.46,-dot(other,direction))*smoothstep(.030,.115,hi);
    float mismatch=abs(positionAt(uv,texture2D(sceneDepth,uv).r).z-(origin+direction*hi).z);
    valid*=1.-smoothstep(.002+hi*.008,.018+hi*.062,mismatch);
    valid*=smoothstep(.72,.99,texture2D(beauty,uv).a);
    valid*=smoothstep(.012,.065,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)))*(1.-smoothstep(.8,2.4,hi));
    vec2 spread=(.4+rough*3.)*pixel;vec4 hit=texture2D(beauty,uv)*.5+
     .25*(texture2D(beauty,uv+spread)+texture2D(beauty,uv-spread));
    return vec4(hit.rgb/max(.03,hit.a),valid*hit.a);
   }
  }
  previous=travel;travel+=.025+travel*.18;if(travel>2.65)break;
 }
 return vec4(0.);
}

void main() {
 vec4 src=texture2D(beauty,uvScreen);
 float d=texture2D(sceneDepth,uvScreen).r;
 vec3 rgb=src.rgb/max(src.a,.002);
 if(src.a>.96&&d<.999985){
  vec4 props=texture2D(geometry,uvScreen);
  vec3 p=positionAt(uvScreen,d),n=unpackN(props.rg);
  float ao=occlusion(p,n);
  float reflectionWeight=ssrAmount*(.06+.44*props.a)*(1.-smoothstep(.15,.55,props.b));
  if(reflectionWeight>.015){
   vec4 hit=reflection(p,n,props.b);
   rgb=mix(rgb,hit.rgb,hit.a*reflectionWeight);
  }
  rgb*=ao;
 }
 vec4 product=vec4(rgb*src.a,src.a)*coverageAt(uvScreen);
 gl_FragColor=product+(1.-product.a)*texture2D(background,uvScreen);
}`;
// Encode only after combining the two linear premultiplied layers.
const displayColor=`
 gl_FragColor=vec4(max(result.rgb/max(result.a,.0001),vec3(0.)),clamp(result.a,0.,1.));
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
 gl_FragColor.rgb=(gl_FragColor.rgb+dither/255.)*gl_FragColor.a;`;
// Premultiplied colour and alpha both contribute to the silhouette over the DOM lettering.
const edgeResolve=`
float contrast(vec4 c){float y=dot(c.rgb,vec3(.2126,.7152,.0722));return sqrt(y/(1.+y))+.38*c.a;}
vec4 resolveEdge(sampler2D image,vec2 uv,vec2 pixel,vec4 center){
 float nw=contrast(texture2D(image,uv+vec2(-1.,1.)*pixel));
 float ne=contrast(texture2D(image,uv+pixel));
 float sw=contrast(texture2D(image,uv-pixel));
 float se=contrast(texture2D(image,uv+vec2(1.,-1.)*pixel));
 float l=contrast(center),lo=min(l,min(min(nw,ne),min(sw,se))),hi=max(l,max(max(nw,ne),max(sw,se)));
 vec4 result=center;
 if(hi-lo>max(.025,hi*.075)){
  vec2 dir=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se));
  float reduce=max((nw+ne+sw+se)*.03125,.0078);
  dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-7.),vec2(7.))*pixel;
  vec4 a=.5*(texture2D(image,uv-dir/6.)+texture2D(image,uv+dir/6.));
  vec4 b=.5*a+.25*(texture2D(image,uv-dir*.5)+texture2D(image,uv+dir*.5));
  float range=contrast(b);result=(range<lo||range>hi)?a:b;
 }
 return result;
}`;
const studioFragment=`
 varying vec2 uvScreen;
 uniform sampler2D beauty,background;uniform vec2 pixel;
 ${edgeResolve}
 ${curtain}
 void main(){
  vec4 product=texture2D(beauty,uvScreen);
  #ifdef DIRECT_TO_DISPLAY
   // Interior samples are already resolved. Limit the extra taps to the actual model outline.
   if(fwidth(product.a)>.005||(product.a>.002&&product.a<.998))product=resolveEdge(beauty,uvScreen,pixel,product);
  #endif
  product*=coverageAt(uvScreen);
  vec4 result=product+(1.-product.a)*texture2D(background,uvScreen);
  #ifdef DIRECT_TO_DISPLAY
   ${displayColor}
  #else
   gl_FragColor=result;
  #endif
 }`;
const resolveFragment=`
varying vec2 uvScreen;uniform sampler2D image;uniform vec2 pixel;
${edgeResolve}
void main(){
 vec4 result=resolveEdge(image,uvScreen,pixel,texture2D(image,uvScreen));
 ${displayColor}
}`;

export function createProductPost(renderer:THREE.WebGLRenderer,studioOnly:boolean){
 const gl=renderer.getContext() as WebGL2RenderingContext;
 const hdr=renderer.extensions.has('EXT_color_buffer_float');
 const type=hdr?THREE.HalfFloatType:THREE.UnsignedByteType;
 const formats=[gl.DEPTH_COMPONENT24,hdr?gl.RGBA16F:gl.RGBA8];
 if(!studioOnly&&hdr)formats.push(gl.RGBA8);
 const counts=formats.map(f=>Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,f,gl.SAMPLES) as Int32Array));
 const samples=[4,2].find(n=>counts.every(list=>list.includes(n)))??0;
 const direct=studioOnly&&samples>0;
 const target=(depth:boolean,count=1)=>new THREE.WebGLRenderTarget(1,1,{count,type,depthBuffer:depth,
  minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter});
 const buffer=target(true,studioOnly?1:2),stage=target(true),fogBuffer=target(false),background=target(false);
 buffer.samples=samples;
 if(!studioOnly){buffer.textures[1].type=THREE.UnsignedByteType;buffer.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);}
 // The compact path never samples product depth. Its depth renderbuffer can be discarded after MSAA.
 buffer.resolveDepthBuffer=!studioOnly;
 stage.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
 const composite=direct?null:target(false);
 fogBuffer.texture.minFilter=THREE.NearestFilter;fogBuffer.texture.magFilter=THREE.NearestFilter;
 const uniforms={beauty:{value:buffer.texture},geometry:{value:buffer.textures[1]??null},sceneDepth:{value:buffer.depthTexture},
  background:{value:background.texture},fogMap:{value:fogBuffer.texture},fogPixel:{value:new THREE.Vector2()},
  ground:{value:stage.texture},groundDepth:{value:stage.depthTexture},lens:{value:new THREE.Matrix4()},inverseLens:{value:new THREE.Matrix4()},
  cameraWorld:{value:new THREE.Matrix4()},pixel:{value:new THREE.Vector2()},handoff:{value:new THREE.Vector3()},
  fogTint:{value:new THREE.Color()},ringCenter:{value:new THREE.Vector3(0,RAIL.floorY,RAIL.centerZ)},ringRadius:{value:RAIL.radius},
  ringPower:{value:1},aoRadius:{value:.10},aoAmount:{value:.36},aoBias:{value:.032},ssrAmount:{value:.50}};
 const screenMaterial=(fragmentShader:string,params:THREE.ShaderMaterialParameters={})=>new THREE.ShaderMaterial({
  uniforms,vertexShader:vertex,fragmentShader,depthTest:false,depthWrite:false,blending:THREE.NoBlending,...params});
 const mat=screenMaterial(studioOnly?studioFragment:desktopFragment,{defines:direct?{DIRECT_TO_DISPLAY:1}:{}});
 const resolve=composite?screenMaterial(resolveFragment,{uniforms:{image:{value:composite.texture},pixel:uniforms.pixel}}):null;
 const fogPass=screenMaterial(`varying vec2 uvScreen;uniform sampler2D groundDepth;
   uniform mat4 inverseLens,cameraWorld;uniform vec3 ringCenter;uniform float ringRadius;
   ${linearDepth}
   vec3 positionAt(vec2 uv,float depth){vec4 p=inverseLens*vec4(uv*2.-1.,depth*2.-1.,1.);return p.xyz/p.w;}
// Integrate extinction and in-scattering only along the visible part of each ray.
vec4 atmosphere(float endZ){
 vec3 viewRay=normalize(positionAt(uvScreen,.5));
 vec3 origin=cameraWorld[3].xyz-ringCenter;
 vec3 ray=mat3(cameraWorld)*viewRay;
 float endDistance=min(36.,endZ/max(.05,-viewRay.z));
 float dy=abs(ray.y)<.0001?(ray.y<0.?-.0001:.0001):ray.y;
 vec2 slab=(vec2(.012,2.)-origin.y)/dy;
 float start=max(0.,min(slab.x,slab.y)), stop=min(endDistance,max(slab.x,slab.y));
 // Clip to the lighted cylinder as well as the height slab before marching.
 float aa=dot(ray.xz,ray.xz),bb=dot(origin.xz,ray.xz);
 float cc=dot(origin.xz,origin.xz)-(ringRadius+4.5)*(ringRadius+4.5);
 float disc=bb*bb-aa*cc;
 if(disc<0.||(aa<.00001&&cc>0.))return vec4(0.);
 if(aa>.00001){float root=sqrt(max(disc,0.));start=max(start,(-bb-root)/aa);stop=min(stop,(-bb+root)/aa);}
 float stepLength=max(0.,stop-start)/28.;
 if(stepLength<.0001)return vec4(0.);
 float scatter=0.,transmittance=1.;
 for(int i=0;i<28;i++){
  vec3 p=origin+ray*(start+(float(i)+.5)*stepLength);
  float radial=length(p.xz), shell=radial-ringRadius;
  float enclosure=exp(-.022*radial*radial);
  float wisp=.72+.18*sin(p.x*1.12+p.z*.73)
                   +.10*sin(p.z*2.15-p.x*.76+p.y*2.4);
  float medium=enclosure*exp(-p.y*1.95)*wisp;
  float strip=exp(-1.6*shell*shell-1.6*p.y*p.y);
  float absorb=1.-exp(-stepLength*medium*(.025+.095*strip));
  scatter+=transmittance*absorb*(.052+.41*strip);transmittance*=1.-absorb;
 }
 return vec4(scatter,0.,0.,1.-transmittance);
}

   void main(){
    float groundZ=viewZ(texture2D(groundDepth,uvScreen).r);
    gl_FragColor=atmosphere(groundZ);
   }`);
 const backgroundPass=screenMaterial(`varying vec2 uvScreen;
  uniform sampler2D ground,groundDepth,fogMap;uniform vec2 fogPixel;uniform vec3 fogTint;uniform float ringPower;
  ${linearDepth}
  vec4 readFog(float z){
 vec2 cell=uvScreen/fogPixel-.5, f=fract(cell), base=(floor(cell)+.5)*fogPixel;
 vec4 result=vec4(0.);float sum=0.;
 for(int y=0;y<2;y++)for(int x=0;x<2;x++){
  vec2 stepUV=vec2(x,y),uv=base+stepUV*fogPixel;
  vec2 w=mix(1.-f,f,stepUV);
  float dz=abs(viewZ(texture2D(groundDepth,uv).r)-z)/max(1.,z);
  float weight=w.x*w.y/(1.+dz*dz*1100.);
  result+=texture2D(fogMap,uv)*weight;sum+=weight;
 }
 return result/max(.00001,sum);
}

  void main(){
   vec4 fog=readFog(viewZ(texture2D(groundDepth,uvScreen).r));
   vec3 scatter=vec3(.029,.034,.044)*fog.a+fogTint*ringPower*fog.r;
   gl_FragColor=vec4(scatter,fog.a)+(1.-fog.a)*texture2D(ground,uvScreen);
  }`);
 const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),mat);quad.frustumCulled=false;
 const scene2d=new THREE.Scene();scene2d.add(quad);const camera2d=new THREE.Camera();
 function draw(material:THREE.ShaderMaterial,target:THREE.WebGLRenderTarget|null){
  quad.material=material;renderer.setRenderTarget(target);renderer.render(scene2d,camera2d);
 }
 const lastView=new THREE.Matrix4(),lastLens=new THREE.Matrix4();
 let lastProduct=-1,lastShadow=-1,lastTint=-1,lastPower=-1;
 return {
  resize(w:number,h:number){
   lastProduct=lastShadow=lastTint=-1;
   buffer.setSize(w,h);stage.setSize(w,h);background.setSize(w,h);composite?.setSize(w,h);
   const fw=Math.max(1,Math.ceil(w*.40)),fh=Math.max(1,Math.ceil(h*.40));
   fogBuffer.setSize(fw,fh);uniforms.fogPixel.value.set(1/fw,1/fh);uniforms.pixel.value.set(1/w,1/h);
  },
  render(scene:THREE.Scene,camera:THREE.PerspectiveCamera,tint:THREE.Color,colourKey:number,power:number,productLayer:number,
   productRevision:number,shadowRevision:number,edge=0,side=0,direction=0){
   const viewChanged=lastProduct<0||!camera.matrixWorld.equals(lastView)||!camera.projectionMatrix.equals(lastLens);
   const stageChanged=viewChanged||colourKey!==lastTint||power!==lastPower;
   const productChanged=viewChanged||productRevision!==lastProduct;
   const wipe=uniforms.handoff.value;
   if(!stageChanged&&!productChanged&&edge===wipe.x&&side===wipe.y&&direction===wipe.z)return;
   wipe.set(edge,side,direction);
   uniforms.lens.value.copy(camera.projectionMatrix);uniforms.inverseLens.value.copy(camera.projectionMatrixInverse);
   uniforms.cameraWorld.value.copy(camera.matrixWorld);uniforms.fogTint.value.copy(tint);uniforms.ringPower.value=power;
   const mask=camera.layers.mask;
   try{
    if(productChanged){
     renderer.shadowMap.needsUpdate=!studioOnly&&(shadowRevision!==lastShadow||lastProduct<0);
     camera.layers.set(productLayer);renderer.setRenderTarget(buffer);renderer.clear(true,true,false);renderer.render(scene,camera);
     lastShadow=shadowRevision;
    }
    if(stageChanged){
     camera.layers.set(0);renderer.setRenderTarget(stage);renderer.clear(true,true,false);renderer.render(scene,camera);
     if(viewChanged)draw(fogPass,fogBuffer);
     draw(backgroundPass,background);
    }
    draw(mat,composite);if(resolve)draw(resolve,null);
    lastProduct=productRevision;lastTint=colourKey;lastPower=power;
    lastView.copy(camera.matrixWorld);lastLens.copy(camera.projectionMatrix);
   }finally{camera.layers.mask=mask;renderer.setRenderTarget(null);}
  },
  dispose(){
   for(const t of [stage,buffer,fogBuffer,background,composite])if(t){t.depthTexture?.dispose();t.dispose();}
   for(const m of [mat,resolve,fogPass,backgroundPass])m?.dispose();quad.geometry.dispose();
  },
 };
}
