import * as THREE from 'three';
import {RectAreaLightUniformsLib} from 'three/addons/lights/RectAreaLightUniformsLib.js';
import catalogue from './catalogue-data.json' with {type:'json'};
import {RAIL} from './choreography.ts';
import {KNIVES} from './state.ts';
import {LIGHT_PRESETS,type LightPreset,type StudioEnvironment} from './light-presets.ts';

type Knife=typeof KNIVES[number];
export const STAGE_COLORS=Object.fromEntries(KNIVES.map(id=>[id,catalogue[id].handle.colors[0].hex[0]])) as Record<Knife,string>;
const emissionWhite=new THREE.Color(1,1,1);
function luminous(ink:THREE.Color){
 return ink.multiplyScalar(.94/Math.max(.01,ink.r,ink.g,ink.b)).lerp(emissionWhite,.065);
}
export const FLOOR_FADE_END=10;

// The compact atlas integrates the key, rim and fill as broad HDR sources at capture time.
// Solid angle sets radiance so a small softbox can still leave a bright edge on polished metal.
function capturedLamps(id:LightPreset){
 const preset=LIGHT_PRESETS[id],up=new THREE.Vector3(0,1,0);
 const panels:StudioEnvironment['cards'][number][]=[];
 const add=(position:readonly number[],color:string,irradiance:number,width:number,height:number)=>{
  if(irradiance<=0)return;
  const at=new THREE.Vector3().fromArray(position).normalize().applyAxisAngle(up,-preset.environment.yaw).multiplyScalar(5);
  panels.push({position:[at.x,at.y,at.z],size:[width*5,height*5],color,output:irradiance/(width*height)});
 };
 const distanceSq=(p:readonly number[])=>p.reduce((sum,c)=>sum+c*c,0);
 const key=preset.key,aperture=.17+.25*key.softness;
 add(key.position,key.color,1.3*key.power/distanceSq(key.position),aperture,aperture*.82);
 if('point' in preset)add(preset.point.position,preset.point.color,1.3*preset.point.intensity/distanceSq(preset.point.position),.19,.19);
 add(preset.rim.direction,preset.rim.color,.95*preset.rim.intensity,.24,.64);
 return panels;
}

// A rig is photographed only on its first selection. All five products share its filtered environment.
export function createStudioEnvironments(renderer:THREE.WebGLRenderer,size=256) {
 const generator = new THREE.PMREMGenerator(renderer);
 const cache = new Map<LightPreset,THREE.WebGLRenderTarget>();
 function texture(id:LightPreset) {
  const cached = cache.get(id);
  if(cached)return cached.texture;
  const setup:StudioEnvironment = LIGHT_PRESETS[id].environment;
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(setup.background).lerp(new THREE.Color(.015,.016,.018),id==='studio'?.42:.08);
  const compact=size===128;
  if(compact){
   const fill=LIGHT_PRESETS[id].fill;
   studio.background.add(new THREE.Color(fill.sky).multiplyScalar(fill.intensity*.18));
  }
  const plane = new THREE.PlaneGeometry();
  const materials:THREE.Material[] = [];
  let dome:THREE.SphereGeometry|undefined;
  try {
   if(setup.dome){
    dome=new THREE.SphereGeometry(20,32,20);
    const positions=dome.getAttribute('position'), colors=new Float32Array(positions.count*3);
    const sky=new THREE.Color(setup.dome.sky), ground=new THREE.Color(setup.dome.ground);
    const horizon=new THREE.Color(setup.dome.horizon), color=new THREE.Color();
    for(let i=0;i<positions.count;i++){
     const elevation=positions.getY(i)/20;
     color.copy(horizon).lerp(elevation>0?sky:ground,Math.abs(elevation)).toArray(colors,i*3);
    }
    dome.setAttribute('color',new THREE.BufferAttribute(colors,3));
    const surface=new THREE.MeshBasicMaterial({vertexColors:true,depthTest:false,depthWrite:false,side:THREE.BackSide});
    materials.push(surface);studio.add(new THREE.Mesh(dome,surface));
   }
   for(const box of (compact?[...setup.cards,...capturedLamps(id)]:setup.cards)) {
    // At capture time, spread very hot cards over a larger solid angle. The
    // integrated light stays the same while tiny bevels see a softer reflection.
    const spread=Math.sqrt(Math.max(1,box.output/5.5));
    const material=new THREE.ShaderMaterial({
     uniforms:{radiance:{value:new THREE.Color(box.color).multiplyScalar(box.output/(spread*spread))}},
     vertexShader:'varying vec2 panelUV;void main(){panelUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
     fragmentShader:`varying vec2 panelUV;uniform vec3 radiance;void main(){
      vec2 edge=min(panelUV,1.-panelUV);
      float silk=smoothstep(0.,.16,edge.x)*smoothstep(0.,.18,edge.y);
      silk*=.19+.81*smoothstep(.03,.89,panelUV.y);
      gl_FragColor=vec4(radiance,silk);
     }`,transparent:true,depthTest:false,depthWrite:false,side:THREE.DoubleSide,
    });
    materials.push(material);
    const card = new THREE.Mesh(plane,material);
    card.position.fromArray(box.position);
    card.scale.set(box.size[0]*spread,box.size[1]*spread,1);
    card.lookAt(0,0,0);
    card.rotateZ(box.roll ?? 0);
    studio.add(card);
   }
   const maxSigma=18*Math.PI/(6*size);
   const target=generator.fromScene(studio,Math.min(setup.blur,maxSigma),.1,60,{size});
   cache.set(id,target);
   return target.texture;
  } finally {
   plane.dispose();
   dome?.dispose();
   materials.forEach(material=>material.dispose());
  }
 }
 return {texture,target(id:LightPreset){texture(id);return cache.get(id)!;},dispose(){for(const target of cache.values())target.dispose();generator.dispose();}};
}

/** A recessed emitter, its graphite receiver and low mist share the cached stage pass. */
export function createLightStage(frontLayer=3,studioOnly=false){
 const group=new THREE.Group(),r=RAIL.radius;
 group.position.set(0,RAIL.floorY,RAIL.centerZ);
 const ringTint=new THREE.Color(STAGE_COLORS.HYPER);
 const power={value:1};
 const gel=new THREE.Color();
 const tints={studio:'#dae6fa',penumbra:'#768ab5',rimlight:'#81ddff',spotlight:'#ffdb9a',pointlight:'#ff8051',dome:'#fff5e3'};
 let gelMix=0;
 // A small, stationary single-channel tile provides filtered grain at every zoom.
 const tileSize=128,grainData=new Uint8Array(tileSize*tileSize);
 let seed=2753;
 for(let i=0;i<grainData.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  grainData[i]=seed>>>24;
 }
 const grain=new THREE.DataTexture(grainData,tileSize,tileSize,THREE.RedFormat);
 grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
 grain.generateMipmaps=true;grain.minFilter=THREE.LinearMipmapLinearFilter;grain.magFilter=THREE.LinearFilter;
 grain.anisotropy=4;grain.needsUpdate=true;
 // The ground is the only surface in its cleared RGBA8 cache. Write the final
 // premultiplied colour and alpha together, before either has been rounded.
 const floor=new THREE.ShaderMaterial({blending:THREE.NoBlending,depthWrite:false,depthTest:false,
  uniforms:{ink:{value:ringTint},ringRadius:{value:r},power,displayRatio:{value:1},grain:{value:grain},viewport:{value:new THREE.Vector4()}},
  vertexShader:`varying vec2 ground;
   varying vec3 toEye;
   void main(){
    ground=position.xz;
    toEye=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`varying vec2 ground;
   varying vec3 toEye;
   uniform vec3 ink;
   uniform float ringRadius,power,displayRatio;
   uniform sampler2D grain;
   uniform vec4 viewport;

   // The continuous display codes underneath the transparent stage. This is
   // the same radial field as tools/assets/bake-backdrop.py, with Y pointing up.
   vec3 backdropCodes(vec2 uv){
    float r=length((uv-vec2(.5,.25))/vec2(.83,.66));
    float outer=clamp((r-.72)/.28,0.,1.);
    float red=26.-10.*clamp(r/.38,0.,1.)-8.*clamp((r-.38)/.34,0.,1.)-4.*outer;
    return (vec3(red)+vec3(0.,1.-outer,2.-outer))*.991+127.5*.009;
   }

   // Project a soft layer of mist onto the ground along the camera ray. Integrating its
   // thickness into the radial footprint spreads the rear light at grazing angles.
   float mistLayer(vec2 ray,float height,float thickness,float spread){
    vec2 samplePoint=ground+ray*height;
    float r=length(samplePoint);
    float slope=dot(samplePoint,ray)/max(r,.001);
    float variance=spread*spread+thickness*thickness*slope*slope;
    float offset=r-ringRadius;
    return spread*inversesqrt(variance)*exp(-.5*offset*offset/variance);
   }
   void main(){
    float radius=length(ground),d=radius-ringRadius;
    float distanceToSlot=abs(d);
    float foot=max(length(vec2(dFdx(d),dFdy(d))),.0005);
    // Keep at least one display pixel of coverage on the far side of the ellipse.
    float halfWidth=max(.016/foot,.58*displayRatio);
    float stripe=1.-smoothstep(max(0.,halfWidth-.59),halfWidth+.59,distanceToSlot/foot);
    float diffuserWidth=sqrt(.052*.052+.36*foot*foot);
    float diffuser=.052/diffuserWidth*exp(-.5*d*d/(diffuserWidth*diffuserWidth));
    vec2 ray=toEye.xz/max(toEye.y,.01);
    float facing=dot(ground/max(radius,.001),ray/max(length(ray),.001));

    // Both sides of the flush diffuser receive light from the same aperture.
    float enclosure=exp(-radius*radius/112.);
    vec2 wash=(ground-vec2(-2.8,.8))*vec2(.38,.23);
    vec3 graphite=vec3(.012,.015,.019)*(.64+.36*enclosure)
                +vec3(.014,.015,.017)*exp(-dot(wash,wash));
    float aggregate=texture2D(grain,ground*vec2(.48,.76)).r-.5;
    float tooth=texture2D(grain,ground*vec2(2.6,3.76)+.39).r-.5;
    float bounce=.16*exp(-7.2*distanceToSlot)+.043*exp(-1.85*d*d);
    vec3 surface=(graphite+ink*power*bounce)*(1.+.26*aggregate+.16*tooth)+ink*power*.29*diffuser;
    float baseAlpha=.62*enclosure*mix(.48,1.,smoothstep(.0,.68,power));
    vec3 floorColor=sRGBTransferOETF(vec4(surface,1.)).rgb;
    vec3 ringColor=sRGBTransferOETF(vec4(mix(ink,vec3(1.),.58)*(.45+.53*sqrt(power)),1.)).rgb;

    // Light spreads away from the aperture as it rises. Both layers stay in stage
    // coordinates and are composited behind the product, including during a close-up.
    float mist=.32*mistLayer(ray,.095,.095,.15)+.25*mistLayer(ray,.30,.18,.32);
    float density=texture2D(grain,(ground+ray*.22)*vec2(.009,.013)+.61).r;
    float mistAlpha=mist*(.80+.42*density)*(.82-.18*facing)*sqrt(power);
    vec3 airColor=sRGBTransferOETF(vec4(mix(ink,vec3(.84,.87,.91),.22)*.45,1.)).rgb;
    vec3 color=mix(floorColor*baseAlpha,airColor,mistAlpha);
    float opacity=mix(baseAlpha,1.,mistAlpha);
    color=mix(color,ringColor*min(1.,.28+power*1.35),stripe);
    opacity=mix(opacity,1.,stripe);
    // A stationary threshold distributes adjacent display codes across pixels.
    // Sharing it across RGB and alpha keeps neutral fog neutral, even as it fades out.
    vec2 pixel=floor(gl_FragCoord.xy);
    float threshold=fract(52.9829189*fract(dot(pixel,vec2(.06711056,.00583715))));
    float alphaCode=floor(opacity*255.+threshold);
    vec3 base=backdropCodes((gl_FragCoord.xy-viewport.xy)/viewport.zw);
    // The browser also rounds the part of the backdrop visible through the fog.
    // Account for that rounded contribution while the original light is still
    // available. The alpha channel continues to transmit the lettering underneath.
    vec3 low=floor(base);
    float transmit=1.-alphaCode/255.;
    vec3 through=mix(floor(low*transmit+.5),floor((low+1.)*transmit+.5),fract(base));
    vec3 target=color*255.+(1.-opacity)*base;
    vec3 codes=clamp(floor(target-through+threshold),vec3(0.),vec3(alphaCode));
    gl_FragColor=vec4(codes,alphaCode)/255.;
   }`});
 // A single continuous surface prevents depth fighting between the lip and emitter.
 const surface=new THREE.PlaneGeometry(96,96).rotateX(-Math.PI/2);
 const ground=new THREE.Mesh(surface,floor);
 ground.onBeforeRender=renderer=>{
  floor.uniforms.displayRatio.value=Math.min(renderer.getPixelRatio(),2);
  renderer.getCurrentViewport(floor.uniforms.viewport.value);
 };
 ground.renderOrder=1;group.add(ground);
 const live=studioOnly?null:createStudioLights(group,frontLayer,r);
 const lightColor=new THREE.Color(STAGE_COLORS.HYPER),target=new THREE.Color();
 function setPreset(id:LightPreset){power.value=LIGHT_PRESETS[id].ringLight;gel.set(tints[id]);
  gelMix=id==='studio'?.36:id==='rimlight'?.92:.79;
  live?.setPreset(id);}
 setPreset('studio');
 return {group,setPreset,color:ringTint,get power(){return power.value;},shadowReady:()=>live?.shadowReady()??false,
  update(index:number,dt:number,hero?:THREE.Vector3){
   live?.aim(hero);
   luminous(target.set(STAGE_COLORS[KNIVES[index]]));lightColor.lerp(target,1-Math.exp(-4*dt));
   ringTint.copy(lightColor).lerp(gel,gelMix);live?.tint(ringTint);return ringTint.getHex();
  },dispose(){ground.geometry.dispose();floor.dispose();grain.dispose();live?.dispose();}};
}

// Desktop lights follow the framing point. Compact devices use the six resident studio environments.
function createStudioLights(group:THREE.Group,frontLayer:number,r:number){
 const lamps:Array<THREE.PointLight>=[];
 for(let i=0;i<4;i++){
  const a=2*Math.PI*i/4,light=new THREE.PointLight(STAGE_COLORS.HYPER,3.6,10,2);
  light.position.set(Math.sin(a)*r,-.008,Math.cos(a)*r);light.layers.enableAll();group.add(light);lamps.push(light);
 }
 // The key tracks the product pivot. Rim direction is relative to its target.
 RectAreaLightUniformsLib.init();
 const keyCard=new THREE.RectAreaLight('#fff8eb',1.8,4.2,1.20),edgeCard=new THREE.RectAreaLight('#d5e0f0',1.6,.72,4.5);
 keyCard.layers.set(frontLayer);edgeCard.layers.set(frontLayer);group.add(keyCard,edgeCard);
 const spot=new THREE.SpotLight();
 spot.castShadow=true;spot.shadow.mapSize.set(1024,1024);
 spot.shadow.camera.near=.55;spot.shadow.camera.far=19;spot.shadow.focus=1;
 spot.shadow.bias=-.00015;spot.shadow.normalBias=.004;spot.shadow.radius=2.2;
 spot.shadow.camera.layers.set(frontLayer);
 spot.distance=16;spot.decay=2;spot.layers.enableAll();
 const point=new THREE.PointLight(0xffffff,0,20,2);
 point.name='Point key';point.layers.enableAll();
 const fill=new THREE.HemisphereLight();fill.position.set(0,1,0).sub(group.position);fill.layers.enableAll();
 const rim=new THREE.DirectionalLight();rim.layers.set(frontLayer);
 group.add(spot,spot.target,point,fill,rim,rim.target);
 const aim=new THREE.Vector3(),worldAim=new THREE.Vector3();
 const mounts=new Map<THREE.Object3D,THREE.Vector3>();
 function setPreset(id:LightPreset) {
  const preset=LIGHT_PRESETS[id];
  const cards=preset.environment.cards;
  keyCard.position.fromArray(cards[0].position);keyCard.color.set(cards[0].color);keyCard.width=cards[0].size[0];keyCard.height=cards[0].size[1];
  keyCard.intensity=cards[0].output*.27;const edge=cards[cards.length-1];
  edgeCard.position.fromArray(edge.position);edgeCard.color.set(edge.color);edgeCard.width=edge.size[0];edgeCard.height=edge.size[1];edgeCard.intensity=edge.output*.23;
  spot.position.fromArray(preset.key.position);
  spot.color.set(preset.key.color);spot.intensity=preset.key.power;
  spot.angle=preset.key.angle;spot.penumbra=preset.key.softness;
  point.intensity=0;
  if('point' in preset){
   point.position.fromArray(preset.point.position);
   point.color.set(preset.point.color);point.intensity=preset.point.intensity;
  }
  fill.color.set(preset.fill.sky);fill.groundColor.set(preset.fill.ground);fill.intensity=preset.fill.intensity;
  rim.position.fromArray(preset.rim.direction);
  rim.color.set(preset.rim.color);rim.intensity=preset.rim.intensity;
  for(const light of [spot,point,keyCard,edgeCard,rim])mounts.set(light,light.position.clone());
  for(const lamp of lamps)lamp.intensity=3.6*preset.ringLight;
 }
 const previousAim=new THREE.Vector3(Infinity,Infinity,Infinity);
 return {setPreset(id:LightPreset){setPreset(id);previousAim.x=Infinity;},shadowReady:()=>Boolean(spot.shadow.map),
  aim(hero?:THREE.Vector3){
  aim.set(hero?.x??0,hero?.y??.35,hero?.z??0).sub(group.position);if(previousAim.equals(aim))return;
  previousAim.copy(aim);spot.target.position.copy(aim);
  if(hero){
   // Aim the softboxes at the active framing point on the central platform.
   for(const [light,offset] of mounts)light.position.copy(offset).add(aim);
   rim.target.position.copy(aim);group.updateMatrixWorld(true);
  }
  worldAim.copy(aim).add(group.position);keyCard.lookAt(worldAim);edgeCard.lookAt(worldAim);
 },tint(colour:THREE.Color){for(const lamp of lamps)lamp.color.copy(colour);},dispose(){
  lamps.forEach(l=>l.dispose());point.dispose();spot.dispose();rim.dispose();fill.dispose();keyCard.dispose();edgeCard.dispose();
 }};
}
