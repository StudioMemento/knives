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
const opticalDepth=`
float viewZ(float depth){return .05*80./max(.0001,80.-depth*(80.-.05));}
float defocus(float z,float focus){return smoothstep(.13,.62,abs(1.-focus/max(.05,z)));}
`;
const curtain=`
uniform vec3 handoff; // sweep boundary, visible half, travel direction
float coverageAt(vec2 uv){
 if(handoff.y==0.)return 1.;
 float u=handoff.z>0.?uv.x:1.-uv.x;
 return smoothstep(-.075,.075,(u-handoff.x)*handoff.y);
}`;
const fragment=`
varying vec2 uvScreen;
uniform sampler2D beauty, geometry, sceneDepth, ground, groundDepth, blurred, fogMap,softGround;
uniform mat4 lens, inverseLens, cameraWorld;
uniform vec2 pixel,fogPixel;
uniform vec3 fogTint,ringCenter;
uniform float ringRadius,ringPower,focusDepth,stageFocus;
${curtain}
uniform float aoRadius,aoAmount,aoBias,ssrAmount,sharpness;
${opticalDepth}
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

void main() {
 vec4 src=texture2D(beauty,uvScreen);
 float productOpacity=coverageAt(uvScreen);
 vec4 props=texture2D(geometry,uvScreen);
 float d=texture2D(sceneDepth,uvScreen).r;
 if(d>.99998&&src.a>.003&&src.a<.999){
  d=min(min(texture2D(sceneDepth,uvScreen+vec2(pixel.x,0.)).r,texture2D(sceneDepth,uvScreen-vec2(pixel.x,0.)).r),
        min(texture2D(sceneDepth,uvScreen+vec2(0.,pixel.y)).r,texture2D(sceneDepth,uvScreen-vec2(0.,pixel.y)).r));
 }
 float floorD=texture2D(groundDepth,uvScreen).r;
 float z=viewZ(d),floorZ=viewZ(floorD);
 vec3 rgb=src.rgb/max(src.a,.002);
 float coc=defocus(z,focusDepth);
 if(src.a>.96&&d<.999985&&coc<.55){
  vec3 p=positionAt(uvScreen,d),n=unpackN(props.rg);
  vec3 sum=vec3(0.);float weights=0.;
  for(int k=0;k<4;k++){
   vec2 axis=k==0?vec2(1,0):k==1?vec2(-1,0):k==2?vec2(0,1):vec2(0,-1);
   vec2 uv=uvScreen+axis*pixel;vec4 neighbor=texture2D(beauty,uv);
   float range=abs(positionAt(uv,texture2D(sceneDepth,uv).r).z-p.z);
   float w=neighbor.a*(1.-smoothstep(.006,.045,range));sum+=neighbor.rgb*w;weights+=w;
  }
  vec3 high=rgb-sum/max(weights,.0001);
  if(weights>.01)rgb+=sharpness*clamp(high,-.13*(rgb+.03),.13*(rgb+.03));
  float ao=occlusion(p,n);
  float reflectionWeight=ssrAmount*(.06+.44*props.a)*(1.-smoothstep(.15,.55,props.b));
  if(reflectionWeight>.015){
   vec4 hit=reflection(p,n,props.b);
   rgb=mix(rgb,hit.rgb,hit.a*reflectionWeight);
  }
  rgb*=ao;
 }
 vec4 plane=texture2D(ground,uvScreen);
 if(stageFocus>.001)plane=mix(plane,texture2D(softGround,uvScreen),stageFocus);
 vec4 soft=texture2D(blurred,uvScreen);
 vec4 sharp=vec4(rgb,1.)*src.a*(1.-coc);
 vec4 filtered=sharp+(1.-sharp.a)*soft;
 // Defocus filters the image of the surface. Its solid interior still occludes the typography.
 float coverage=mix(filtered.a,max(src.a,filtered.a),smoothstep(.72,.99,src.a));
 vec3 surface=filtered.a>.0001?filtered.rgb/filtered.a:rgb;
 vec4 product=vec4(surface*coverage,coverage)*productOpacity;
 vec4 fog=readFog(floorZ);
 vec4 background=fog+(1.-fog.a)*plane;
 vec4 result=product+(1.-product.a)*background;
 gl_FragColor=vec4(max(result.rgb,vec3(0.)),clamp(result.a,0.,1.));
}
`;
// Resolve the complete linear, premultiplied image, including the floor and its defocus.
// A perceptual luma and alpha term also catch dark edges over the DOM typography.
const resolveFragment=`
varying vec2 uvScreen;uniform sampler2D image;uniform vec2 pixel;
float contrast(vec4 c){float y=dot(c.rgb,vec3(.2126,.7152,.0722));return sqrt(y/(1.+y))+.38*c.a;}
void main(){
 vec2 uv=uvScreen;
 vec4 center=texture2D(image,uv);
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
 gl_FragColor=vec4(max(result.rgb/max(result.a,.0001),vec3(0.)),clamp(result.a,0.,1.));
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
 gl_FragColor.rgb=(gl_FragColor.rgb+dither/255.)*gl_FragColor.a;
}`;

export function createProductPost(renderer:THREE.WebGLRenderer){
 const gl=renderer.getContext() as WebGL2RenderingContext;
 let lastSource='',lastFog='';
 const lastView=new THREE.Matrix4(),lastLens=new THREE.Matrix4();
 const hdr=renderer.extensions.has('EXT_color_buffer_float');
 const type=hdr?THREE.HalfFloatType:THREE.UnsignedByteType;
 const formats=[gl.RGBA8,gl.DEPTH_COMPONENT24,...(hdr?[gl.RGBA16F]:[])];
 const samples=formats.map(f=>Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,f,gl.SAMPLES) as Int32Array));
 const supported=[4,2].filter(n=>samples.every(list=>list.includes(n)));
 const frame=(depth:boolean,count=1)=>new THREE.WebGLRenderTarget(1,1,{count,type,depthBuffer:depth,
  stencilBuffer:false,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter});
 const buffer=frame(true,2),stage=frame(true),soft=frame(false),ping=frame(false),fogBuffer=frame(false),composite=frame(false),softGround=frame(false);
 fogBuffer.texture.minFilter=THREE.NearestFilter;fogBuffer.texture.magFilter=THREE.NearestFilter;
 buffer.textures[1].type=THREE.UnsignedByteType;
 buffer.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
 stage.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
 const uniforms={softGround:{value:softGround.texture},stageFocus:{value:0},beauty:{value:buffer.textures[0]},geometry:{value:buffer.textures[1]},sceneDepth:{value:buffer.depthTexture},
  fogMap:{value:fogBuffer.texture},fogPixel:{value:new THREE.Vector2()},ground:{value:stage.texture},groundDepth:{value:stage.depthTexture},blurred:{value:soft.texture},
  lens:{value:new THREE.Matrix4()},inverseLens:{value:new THREE.Matrix4()},cameraWorld:{value:new THREE.Matrix4()},
  pixel:{value:new THREE.Vector2()},handoff:{value:new THREE.Vector3()},focusDepth:{value:5},
  fogTint:{value:new THREE.Color()},ringCenter:{value:new THREE.Vector3(0,RAIL.floorY,RAIL.centerZ)},ringRadius:{value:RAIL.radius},
  ringPower:{value:1},aoRadius:{value:.10},aoAmount:{value:.36},aoBias:{value:.032},ssrAmount:{value:.50},sharpness:{value:.015}};
 const mat=new THREE.ShaderMaterial({uniforms,fragmentShader:fragment,vertexShader:vertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending});
 const resolve=new THREE.ShaderMaterial({uniforms:{image:{value:composite.texture},pixel:uniforms.pixel},fragmentShader:resolveFragment,vertexShader:vertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending});
 const fogPass=new THREE.ShaderMaterial({uniforms,vertexShader:vertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,
  fragmentShader:`varying vec2 uvScreen;uniform sampler2D beauty,sceneDepth,groundDepth;
   uniform mat4 inverseLens,cameraWorld;uniform vec3 fogTint,ringCenter;uniform float ringRadius,ringPower;
   ${curtain}
   ${opticalDepth}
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
 vec3 scatter=vec3(0.);float transmittance=1.;
 for(int i=0;i<28;i++){
  vec3 p=origin+ray*(start+(float(i)+.5)*stepLength);
  float radial=length(p.xz), shell=radial-ringRadius;
  float enclosure=exp(-.022*radial*radial);
  float wisp=.72+.18*sin(p.x*1.12+p.z*.73)
                   +.10*sin(p.z*2.15-p.x*.76+p.y*2.4);
  float medium=enclosure*exp(-p.y*1.95)*wisp;
  float strip=exp(-1.6*shell*shell-1.6*p.y*p.y);
  float absorb=1.-exp(-stepLength*medium*(.025+.095*strip));
  vec3 light=vec3(.029,.034,.044)+fogTint*ringPower*(.052+.41*strip);
  scatter+=transmittance*absorb*light;transmittance*=1.-absorb;
 }
 return vec4(scatter,1.-transmittance);
}

   void main(){
    float groundZ=viewZ(texture2D(groundDepth,uvScreen).r);
    gl_FragColor=atmosphere(groundZ);
   }`});
 const split=new THREE.ShaderMaterial({uniforms:{...uniforms,foot:{value:new THREE.Vector2()}},vertexShader:vertex,
  fragmentShader:`varying vec2 uvScreen;uniform sampler2D beauty,sceneDepth,groundDepth;uniform vec2 foot;uniform float focusDepth;
   ${opticalDepth}
   void main(){vec4 total=vec4(0.);
    for(int y=0;y<2;y++)for(int x=0;x<2;x++){
     vec2 uv=uvScreen+(vec2(x,y)-.5)*foot;vec4 c=texture2D(beauty,uv);
     float z=viewZ(texture2D(sceneDepth,uv).r),floorZ=viewZ(texture2D(groundDepth,uv).r);
     float w=defocus(z,focusDepth);
     total+=c*w;
    }
    gl_FragColor=total*.25;}`,depthTest:false,depthWrite:false,blending:THREE.NoBlending});
 const blur=new THREE.ShaderMaterial({uniforms:{inputMap:{value:soft.texture},stride:{value:new THREE.Vector2()}},vertexShader:vertex,
  fragmentShader:`varying vec2 uvScreen;uniform sampler2D inputMap;uniform vec2 stride;
   void main(){gl_FragColor=.227027*texture2D(inputMap,uvScreen)+.316216*(texture2D(inputMap,uvScreen+stride*1.384615)+texture2D(inputMap,uvScreen-stride*1.384615))+.070270*(texture2D(inputMap,uvScreen+stride*3.230769)+texture2D(inputMap,uvScreen-stride*3.230769));}`,
  depthTest:false,depthWrite:false,blending:THREE.NoBlending});
 const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),mat);quad.frustumCulled=false;
 const scene2d=new THREE.Scene();scene2d.add(quad);const camera2d=new THREE.Camera();
 function draw(material:THREE.ShaderMaterial,target:THREE.WebGLRenderTarget|null){
  quad.material=material;renderer.setRenderTarget(target);renderer.render(scene2d,camera2d);
 }
 return {
  resize(w:number,h:number){
   lastSource='';lastFog='';
   // Some drivers advertise 4x only. Use its supported count even on a large viewport.
   buffer.samples=supported[0]??0;stage.samples=buffer.samples;
   buffer.setSize(w,h);stage.setSize(w,h);composite.setSize(w,h);
   const fw=Math.max(1,Math.ceil(w*.40)),fh=Math.max(1,Math.ceil(h*.40));
   fogBuffer.setSize(fw,fh);uniforms.fogPixel.value.set(1/fw,1/fh);
   const sw=Math.max(1,Math.ceil(w/3)),sh=Math.max(1,Math.ceil(h/3));
   soft.setSize(sw,sh);ping.setSize(sw,sh);softGround.setSize(sw,sh);
   split.uniforms.foot.value.set(1/sw,1/sh);uniforms.pixel.value.set(1/w,1/h);
  },
  render(scene:THREE.Scene,camera:THREE.PerspectiveCamera,focus:number,tint:THREE.Color,power:number,products:number,reflections:number,revision:string,edge=0,side=0,direction=0,stageFocus=0){
   const viewChanged=!camera.matrixWorld.equals(lastView)||!camera.projectionMatrix.equals(lastLens);
   const changed=revision!==lastSource||viewChanged;
   if(!changed)return;
   const mask=camera.layers.mask;
   uniforms.lens.value.copy(camera.projectionMatrix);uniforms.inverseLens.value.copy(camera.projectionMatrixInverse);
   uniforms.stageFocus.value=stageFocus;uniforms.handoff.value.set(edge,side,direction);uniforms.cameraWorld.value.copy(camera.matrixWorld);uniforms.focusDepth.value=focus;
   uniforms.fogTint.value.copy(tint);uniforms.ringPower.value=power;
   try{
    renderer.shadowMap.needsUpdate=true;
    camera.layers.set(products);renderer.setRenderTarget(buffer);renderer.clear(true,true,false);renderer.render(scene,camera);
    camera.layers.set(0);camera.layers.enable(reflections);
    renderer.setRenderTarget(stage);renderer.clear(true,true,false);renderer.render(scene,camera);
    draw(split,soft);
    blur.uniforms.inputMap.value=soft.texture;blur.uniforms.stride.value.set(1.6/soft.width,0);draw(blur,ping);
    blur.uniforms.inputMap.value=ping.texture;blur.uniforms.stride.value.set(0,1.6/soft.height);draw(blur,soft);
    if(stageFocus>.001){
     blur.uniforms.inputMap.value=stage.texture;blur.uniforms.stride.value.set(1.05/ping.width,0);draw(blur,ping);
     blur.uniforms.inputMap.value=ping.texture;blur.uniforms.stride.value.set(0,1.05/ping.height);draw(blur,softGround);
    }
    const fogKey=tint.getHex()+'/'+power;
    if(viewChanged||lastFog!==fogKey){draw(fogPass,fogBuffer);lastFog=fogKey;}
    draw(mat,composite);draw(resolve,null);
    lastSource=revision;lastView.copy(camera.matrixWorld);lastLens.copy(camera.projectionMatrix);
   }finally{camera.layers.mask=mask;renderer.setRenderTarget(null);}
  },
  dispose(){
   for(const target of [stage,buffer,soft,ping,fogBuffer,composite,softGround]){target.depthTexture?.dispose();target.dispose();}
   mat.dispose();resolve.dispose();split.dispose();blur.dispose();fogPass.dispose();quad.geometry.dispose();
  },
 };
}
