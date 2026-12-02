'use client';
import {useEffect,useRef,type MutableRefObject} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {createExplosion,sampleExplosion,compactExplosion,type ExplodedPart} from './lib/explosion';
import {stageFrame,chapterFrame,livingPose,presentation,productArea,CAMERA_DISTANCE,DISPLAY,type Frame,type ScreenRect} from './lib/presentation';
import {stageMount,cameraShot,stageCamera,ringFit,fitCameraDistance,STATION_SCALE,stationHeroRotation} from './lib/orbit-stage';
import {ModelFiles} from './lib/model-files';
import {AssembledHardware} from './lib/assembled-hardware';
import {addStockCoordinates,disposeImport,MeshDetail} from './lib/mesh-detail';
import {inspectionParts,partCenter,type InspectionPart} from './lib/inspection';
import {RAIL,HERO_PERIOD} from './lib/choreography';
import {MotionValue} from './lib/motion';
import {createLightStage,STAGE_COLORS,createStudioEnvironments} from './lib/lighting';
import {LIGHT_PRESETS,type LightPreset} from './lib/light-presets';
import {centerLens} from './lib/optics';
import {createSilhouetteMeter} from './lib/optical-center';
import {createProductPost} from './lib/product-post';
import {contactMaterial} from './lib/reflection';
import {bindGestures} from './lib/gestures';
import {MaterialBinding,TextureBank,type TextureLevel} from './lib/materials';
import {SURFACES} from './lib/catalogue';
const REFLECTION_LAYER=1;
import {KNIVES,mod,clamp,smooth,sectionAt,hasManualRotation,resetView,type DemoState,type ModelMeta,type Surface} from './lib/state';

type Props={
 state:MutableRefObject<DemoState>;onProgress:(percent:number)=>void;onFrame:(id:number,ready:number)=>void;
 onError:(message:string)=>void;onInteract:()=>void;onChapter:(target:number)=>void;
};
type Rig={
 meta:ModelMeta;group:THREE.Group;content:THREE.Group;scene:THREE.Group;mixer:THREE.AnimationMixer;open:THREE.AnimationAction;
 parts:ExplodedPart[];meshes:THREE.Mesh[];mirrors:{source:THREE.Mesh;image:THREE.Mesh}[];materials:Record<Surface,MaterialBinding>;surfaceKeys:Record<Surface,string>;retryAfter:Record<Surface,number>;
 fold:number;explosion:number;compact:number;shots:Frame[];details:Record<'clip'|'screw',InspectionPart>;
 measure:ReturnType<typeof createSilhouetteMeter>;lod:MeshDetail;hardware:AssembledHardware;
};
const v=(a:number[])=>new THREE.Vector3(a[0],a[1],a[2]);
const FRONT=3;
type SavedPose=Pick<DemoState,'closed'|'exploded'|'customFold'|'customExplode'>;

export default function Stage({state,...callbacks}:Props){
 const canvas=useRef<HTMLCanvasElement>(null),surface=useRef<HTMLDivElement>(null);
 const props=useRef(callbacks);props.current=callbacks;
 useEffect(()=>{
  if(!canvas.current||!surface.current)return;
  const input=surface.current,s=state.current;s.ready=[];const element=canvas.current;element.dataset.boot='mounted';
  let dead=false,raf=0,renderer:THREE.WebGLRenderer;
  try{renderer=new THREE.WebGLRenderer({canvas:element,antialias:true,alpha:true,powerPreference:'high-performance'});}catch{props.current.onError('WebGL is unavailable. Open the showroom in a browser with graphics acceleration enabled.');return;}
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
  renderer.info.autoReset=false;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.setClearColor('#000000',0);renderer.autoClear=false;
  const scene=new THREE.Scene();const camera=new THREE.PerspectiveCamera(34,1,.05,80);camera.position.set(0,0,CAMERA_DISTANCE);
  const reflectionProjection={value:1},contact=contactMaterial(reflectionProjection);
  const post=createProductPost(renderer);
  const textures=new TextureBank(Math.min(8,renderer.capabilities.getMaxAnisotropy()));
  const productGroup=new THREE.Group(),reflectionGroup=new THREE.Group();
  scene.add(productGroup,reflectionGroup);
  let current:Rig|undefined,standby:Rig|undefined,preparing=false;
  const poses:SavedPose[]=KNIVES.map(()=>({closed:0,exploded:0,customFold:[0,1,1],customExplode:[0,0,0]}));
  const lightStage=createLightStage(FRONT),environments=createStudioEnvironments(renderer);
  scene.add(lightStage.group);
  let appliedPreset:LightPreset|null=null,environmentPower=1,sceneRevision=0;
  function applyStudio(id:LightPreset){
   if(id===appliedPreset)return;
   const setup=LIGHT_PRESETS[id];
   scene.environment=environments.texture(id);
   scene.environmentRotation.y=setup.environment.yaw;
   environmentPower=setup.environment.intensity;
   lightStage.setPreset(id);
   appliedPreset=id;
  }
  applyStudio(s.lightPreset);
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),files=new ModelFiles();
  const sceneMount=stageMount();
  let metas:ModelMeta[]=[],firstFrame=false,backgroundStarted=false;
  function release(rig:Rig){
   rig.group.removeFromParent();
   for(const {image} of rig.mirrors)image.removeFromParent();
   rig.mixer.stopAllAction();rig.mixer.uncacheRoot(rig.scene);rig.hardware.dispose();rig.lod.dispose();
   for(const material of Object.values(rig.materials))material.dispose();
  }
  function display(rig:Rig){
   if(current)release(current);
   current=rig;productGroup.add(rig.group);
   for(const {image} of rig.mirrors)reflectionGroup.add(image);
   frameShots(rig);
   sceneRevision++;
  }
  const getRole=(mesh:THREE.Mesh):Surface=>{const mat=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;const name=String(mesh.userData.materialRole||mat.name||mesh.name).toLowerCase();return name.includes('blade')?'blade':name.includes('handle')?'handle':'metals';};
  async function load(index:number,initial=false):Promise<Rig|undefined>{
   const meta=metas.find(m=>m.id===KNIVES[index]);if(!meta)throw Error('Missing model manifest for '+KNIVES[index]);
   const bytes=await files.read(meta,initial?(loaded,total)=>{if(!dead&&total)props.current.onProgress(6+45*Math.min(1,loaded/total));}:undefined);
   if(dead)return;
   const gltf=await loader.parseAsync(bytes,'');if(dead){disposeImport(gltf.scene,true);return;}
   const openClip=gltf.animations.find(c=>c.name===meta.motion.openCloseClip);
   const explodeClip=gltf.animations.find(c=>c.name===meta.motion.explodeClip);
   if(!openClip||!explodeClip){disposeImport(gltf.scene,true);throw Error('Missing animations for '+meta.id);}
   if(initial)props.current.onProgress(65);
   const group=new THREE.Group(),scaleGroup=new THREE.Group(),content=new THREE.Group();group.add(scaleGroup);scaleGroup.add(content);content.add(gltf.scene);scaleGroup.scale.setScalar(DISPLAY/meta.bounds.size[0]);content.position.copy(v(meta.focusPoints.assembled)).negate();
   group.position.copy(sceneMount.position);group.quaternion.copy(sceneMount.rotation);group.scale.setScalar(STATION_SCALE);
   group.name=meta.id;
   const knife=KNIVES[index];
   const materials={blade:new MaterialBinding(knife,'blade',textures),handle:new MaterialBinding(knife,'handle',textures),metals:new MaterialBinding(knife,'metals',textures)};
   const level:TextureLevel='lo';
   const surfaceKeys={blade:'',handle:'',metals:''};
   let loadedSurfaces=0;
   try{
    await Promise.all(SURFACES.map(async role=>{
     const finish={...s.configs[index][role]};surfaceKeys[role]=[finish.color,finish.style,level].join('/');
     await materials[role].select(finish,level);
     if(initial&&!dead)props.current.onProgress(65+24*++loadedSurfaces/SURFACES.length);
    }));
   }catch(error){disposeImport(gltf.scene,true);for(const binding of Object.values(materials))binding.dispose();throw error;}
   if(dead){disposeImport(gltf.scene,true);for(const binding of Object.values(materials))binding.dispose();return;}
   disposeImport(gltf.scene,false);
   const meshes:THREE.Mesh[]=[],mirrors:Rig['mirrors']=[];
   gltf.scene.traverse(object=>{
    if(!(object instanceof THREE.Mesh))return;
    const role=getRole(object);
    object.castShadow=true;object.receiveShadow=true;object.material=materials[role].forPart(object.name);object.frustumCulled=true;object.userData.surface=role;
    object.layers.set(FRONT);meshes.push(object);
    if(role!=='metals'){
     const image=new THREE.Mesh(object.geometry,contact);
     image.matrixAutoUpdate=false;image.frustumCulled=false;image.layers.set(REFLECTION_LAYER);
     mirrors.push({source:object,image});
    }
   });
   const mixer=new THREE.AnimationMixer(gltf.scene);
   const open=mixer.clipAction(openClip),parts=createExplosion(gltf.scene,explodeClip,meta.motion.explodePeakTime);for(const action of [open]){action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;action.play();action.paused=true;action.setEffectiveWeight(1);}
   group.updateMatrixWorld(true);
   const toLocal=gltf.scene.matrixWorld.clone().invert();
   const lod=new MeshDetail(meta.detail,url=>loader.loadAsync(url));
   const mirrorByMesh=new Map(mirrors.map(({source,image})=>[source,image]));
   for(const mesh of meshes){
    const bindMatrix=new THREE.Matrix4().multiplyMatrices(toLocal,mesh.matrixWorld);
    addStockCoordinates(mesh.geometry,bindMatrix);
    lod.register(mesh,bindMatrix,mirrorByMesh.get(mesh));
   }
   const rig:Rig={meta,group,content,scene:gltf.scene,mixer,open,parts,meshes,mirrors,materials,surfaceKeys,retryAfter:{blade:0,handle:0,metals:0},lod,hardware:new AssembledHardware(gltf.scene,meshes),measure:createSilhouetteMeter(meta.id,meshes),
    fold:0,explosion:0,compact:compactExplosion(parts,DISPLAY*STATION_SCALE),shots:[],details:inspectionParts(gltf.scene,meshes,meta.focusPoints.handle[2])};
   if(initial)props.current.onProgress(94);
   return rig;
  }
  async function prepareNext(index:number){
   preparing=true;
   try {
    const next=await load(index);
    if(!next)return;
    if(dead||s.knifeDestination===null||mod(s.knifeDestination)!==index)release(next);
    else standby=next;
   }catch(error){
    if(!dead&&s.knifeDestination!==null&&mod(s.knifeDestination)===index){
     s.knifeDestination=null;
     props.current.onError('This model could not be loaded. Select it again to retry.');
     console.warn(error);
    }
   }finally{preparing=false;}
  }
  // Download one compressed neighbour at a time after the first product is usable.
  // Choosing a model always takes priority over scheduling another background file.
  const manifestAbort=new AbortController();
  const idle=()=>new Promise<void>(resolve=>{
   if('requestIdleCallback' in window)window.requestIdleCallback(()=>resolve(),{timeout:1200});
   else setTimeout(resolve,80);
  });
  async function prefetch(){
   const link=(navigator as Navigator&{connection?:{saveData?:boolean;effectiveType?:string}}).connection;
   if(link?.saveData||['slow-2g','2g'].includes(link?.effectiveType??''))return;
   const attempted=new Set([s.selected]);
   while(!dead&&attempted.size<KNIVES.length){
    await idle();
    if(dead)return;
    const offsets=[0,1,-1,2,-2];
    const index=offsets.map(step=>mod((s.knifeDestination??s.selected)+step)).find(i=>!attempted.has(i));
    if(index===undefined)return;
    attempted.add(index);
    const meta=metas.find(m=>m.id===KNIVES[index]);
    if(meta)try{await files.read(meta);}catch{/* Foreground selection retries a failed prefetch. */}
   }
  }
  (async()=>{try{
   const response=await fetch('/models/v75/manifest.json',{signal:manifestAbort.signal});
   if(!response.ok)throw Error('Could not read the model manifest');
   metas=(await response.json()).models;
   if(dead)return;
   props.current.onProgress(6);
   const rig=await load(s.selected,true);
   if(dead||!rig)return;
   display(rig);s.ready.push(s.selected);
  }catch(error){if(!dead){console.error(error);props.current.onError('The 3D collection could not be loaded. Please try again.');}}})();
  let width=0,height=0,portrait=false,viewHeight=5.81,viewWidth=10.3;
  const host=element.parentElement!;
  const rimAnchor=host.querySelector<HTMLElement>('.ring-anchor')!;
  const dock=host.querySelector<HTMLElement>('.control-dock')!;
  const actions=host.querySelector<HTMLElement>('.knife-nav')!;
  let lastRingTint=-1,subjectTargetY=0,ringBottom=.82;
  let shotRect:ScreenRect=productArea(1);
  function frameShots(rig:Rig){
   const hero=stageFrame(rig.meta,viewWidth,viewHeight,portrait,shotRect,stationHeroRotation(viewWidth/viewHeight));
   rig.shots=[hero,...[1,2,3,4].map(i=>chapterFrame(i,rig.meta,hero,viewWidth,viewHeight,portrait,shotRect)),hero];
  }
  const resize=()=>{
   const w=Math.max(1,element.clientWidth),h=Math.max(1,element.clientHeight);
   const viewport=element.getBoundingClientRect();
   const changed=w!==width||h!==height;
   if(changed){
    width=w;height=h;portrait=h>w;
    const pixels=portrait?1900000:4200000;
    renderer.setPixelRatio(Math.min(Math.max(1,devicePixelRatio),portrait?2.25:2,Math.sqrt(pixels/(w*h))));
    renderer.setSize(w,h,false);
    const drawing=renderer.getDrawingBufferSize(new THREE.Vector2());post.resize(drawing.x,drawing.y);
    renderer.transmissionResolutionScale=portrait?.55:.72;
    camera.aspect=w/h;camera.updateProjectionMatrix();
    viewHeight=2*Math.tan(camera.fov*Math.PI/360)*CAMERA_DISTANCE;viewWidth=viewHeight*w/h;
   }
   const [left,top,right,bottom]=productArea(w/h);
   const dockTop=(dock.getBoundingClientRect().top-viewport.top)/h;
   ringBottom=Math.min(.83,(actions.getBoundingClientRect().top-viewport.top)/h-.022);
   const safeBottom=Math.min(bottom,dockTop-(portrait?.018:.025));
   const safeTop=Math.min(top,Math.max(.09,safeBottom-.56));
   const half=Math.max(.08,(safeBottom-safeTop)/2);
   subjectTargetY=1-safeTop-safeBottom;
   const next:ScreenRect=[left,.5-half,right,.5+half];
   const baseline=rimAnchor.getBoundingClientRect().top-viewport.top;
   host.style.setProperty('--floor-top',(baseline-.16*h)+'px');
   if(!changed&&next.every((v,i)=>Math.abs(v-shotRect[i])<.00001))return;
   shotRect=next;if(current)frameShots(current);
  };
  resize();
  const observer=new ResizeObserver(resize);
  for(const observed of [element,rimAnchor,dock])observer.observe(observed);

  const raycaster=new THREE.Raycaster(),ndc=new THREE.Vector2();
  raycaster.layers.enableAll();
  function hitAt(x:number,y:number,allowPlane=false){
   const rig=current;if(!rig)return null;
   const rect=element.getBoundingClientRect();
   ndc.set((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2);
   raycaster.setFromCamera(ndc,camera);
   const [hit]=raycaster.intersectObjects(rig.meshes,false);
   if(hit)return rig.scene.worldToLocal(hit.point.clone());
   if(!allowPlane)return null;
   const point=raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),rig.group.position),new THREE.Vector3());
   if(!point)return null;
   const local=rig.scene.worldToLocal(point);
   return local.clamp(v(rig.meta.bounds.min),v(rig.meta.bounds.max));
  }
  const unbind=bindGestures(input,s,{
   hitsProduct:(x,y)=>!!hitAt(x,y),
   focus:(x,y,allowPlane)=>{const p=hitAt(x,y,allowPlane);if(p){s.focus=p.toArray() as [number,number,number];props.current.onInteract();}},
   chapter:target=>props.current.onChapter(target),renderUI:()=>props.current.onInteract(),
  });
  const lost=(e:Event)=>{e.preventDefault();cancelAnimationFrame(raf);props.current.onError('The graphics session was interrupted. Reload to restore the showroom.');};
  element.addEventListener('webglcontextlost',lost);
  const pointer=new THREE.Vector2(),cursorX=new MotionValue(),cursorY=new MotionValue();
  const movePointer=(event:PointerEvent)=>{
   if(event.pointerType==='mouse')pointer.set(event.clientX/width*2-1,1-event.clientY/height*2);
  };
  const clearPointer=()=>pointer.set(0,0);
  input.addEventListener('pointermove',movePointer,{passive:true});input.addEventListener('pointerleave',clearPointer);
  const scroll=new MotionValue(),zoom=new MotionValue(1);
  const fold=new MotionValue(),explosion=new MotionValue();
  const customFold=s.customFold.map(x=>new MotionValue(x)),customExplode=s.customExplode.map(x=>new MotionValue(x));
  const viewRotation=new THREE.Quaternion(),identity=new THREE.Quaternion();
  const views={side:[0,0],top:[Math.PI/2,0],edge:[0,Math.PI/2],perspective:[.38,-.52]};
  const mirrorMatrix=new THREE.Matrix4().makeTranslation(0,2*RAIL.floorY,0).multiply(new THREE.Matrix4().makeScale(1,-1,1));
  let last=performance.now(),time=0,lastActivity=-1,frames=0,frameWindow=0,hold=0,visibility=1,lifeTime=0;
  let idleRotation=new THREE.Quaternion();
  const onVisibilityChange=()=>{last=performance.now();};document.addEventListener('visibilitychange',onVisibilityChange);
  const subjects=['product','blade','handle','handle','product','product'] as const;
  const center=new THREE.Vector2(),nextCenter=new THREE.Vector2(),focusPoint=new THREE.Vector3();
  function animate(now:number){
   if(dead)return;
   raf=requestAnimationFrame(animate);
   const elapsed=Math.max(0,(now-last)/1000);last=now;
   if(document.hidden||!current)return;
   const dt=Math.min(.18,elapsed);time+=elapsed;
   if(lastActivity!==s.activity){lastActivity=s.activity;hold=0;}
   if(s.reduced)scroll.reset(s.target);
   s.progress=scroll.step(s.target,dt,8);
   const u=mod(s.progress),chapter=Math.floor(u),blend=smooth(u-chapter);
   const heroWeight=1-smooth(Math.min(u,5-u)),inspectWeight=1-smooth(Math.min(1,Math.abs(u-4)));
   const auto=host.dataset.uiPending==='false'&&sectionAt(s.target)===0&&heroWeight>.999&&!s.reduced&&!s.paused&&!s.interacting&&s.closed===0&&s.exploded===0&&s.zoom===1&&!hasManualRotation(s);
   if(!auto)hold=0;
   else if(s.knifeDestination===null&&visibility===1){
    hold+=elapsed;
    if(hold>=HERO_PERIOD){s.knifeDestination=s.orbit+1;hold=0;}
   }
   const slot=s.knifeDestination??s.orbit,desired=mod(slot);
   if(standby&&standby.meta.id!==KNIVES[desired]){release(standby);standby=undefined;}
   if(desired===s.selected){s.orbit=slot;s.knifeDestination=null;}
   else if(!standby&&!preparing){props.current.onError('');void prepareNext(desired);}
   // Hold the outgoing product at full brightness while the incoming one is loading.
   // Commit at the bottom of the fade, removing all outgoing drawables first.
   const rate=s.reduced?1:dt/.22;
   visibility=clamp(visibility+(standby?-rate:rate));
   if(standby&&visibility===0){
    poses[s.selected]={closed:s.closed,exploded:s.exploded,customFold:s.customFold,customExplode:s.customExplode};
    display(standby);standby=undefined;
    s.selected=desired;s.orbit=slot;s.knifeDestination=null;hold=0;
    if(!s.ready.includes(desired))s.ready.push(desired);
    Object.assign(s,poses[desired]);resetView(s);
    fold.reset(s.closed);explosion.reset(s.exploded);viewRotation.identity();zoom.reset(1);
    customFold.forEach((m,i)=>m.reset(s.customFold[i]));customExplode.forEach((m,i)=>m.reset(s.customExplode[i]));
    if(s.reduced)visibility=1;
   }
   const active=current;
   const magnification=s.reduced?s.zoom:zoom.step(s.zoom,dt,16);
   const macro=s.view==='clip'||s.view==='screw'?s.view:null;
   const viewOffset=new THREE.Quaternion();
   if(macro){
    const part=active.details[macro];
    viewOffset.copy(presentation(macro==='clip'?.13:.04,part.positiveZ?Math.PI-.09:.09,portrait?.74:.10))
     .multiply(active.shots[4].rotation.clone().invert());
   }else{
    const angles=views[s.view as keyof typeof views]??views.side;
    viewOffset.setFromEuler(new THREE.Euler(angles[0],angles[1],0,'YXZ'));
   }
   const orbit=identity.clone().slerp(viewOffset,inspectWeight).premultiply(s.rotation);
   viewRotation.slerp(orbit,s.reduced?1:1-Math.exp(-dt*10));
   const foldValue=fold.step(s.closed,dt,10),explodeValue=explosion.step(s.exploded,dt,9);
   customFold.forEach((v,i)=>v.step(s.customFold[i],dt,10));customExplode.forEach((v,i)=>v.step(s.customExplode[i],dt,9));
   const wantsDetail=sectionAt(s.target)!==0||heroWeight<.98||s.zoom>1.05||foldValue>.01||explodeValue>.01||s.focus!==null;
   const value=(n:number,custom:MotionValue[],normal:number)=>n>=1&&n<=3?custom[n-1].value:normal;
   const rig=active,previousLod=rig.lod.active,previousDraws=rig.hardware.drawSavings;
   const priorFold=rig.fold,priorExplosion=rig.explosion;
   rig.lod.update(wantsDetail,now);
   for(const role of SURFACES){
    const finish=s.configs[s.selected][role],key=[finish.color,finish.style,'web'].join('/');
    if(key===rig.surfaceKeys[role]&&(rig.retryAfter[role]===0||now<rig.retryAfter[role]))continue;
    rig.surfaceKeys[role]=key;rig.retryAfter[role]=0;
    void rig.materials[role].select({...finish},'web').then(()=>{if(!dead&&current===rig)sceneRevision++;}).catch(error=>{
     if(!dead&&current===rig&&rig.surfaceKeys[role]===key){console.warn(error);rig.retryAfter[role]=performance.now()+8000;}
    });
   }
   rig.fold=THREE.MathUtils.lerp(value(chapter,customFold,foldValue),value(chapter+1,customFold,foldValue),blend);
   rig.explosion=rig.compact*THREE.MathUtils.lerp(value(chapter,customExplode,explodeValue),value(chapter+1,customExplode,explodeValue),blend);
   rig.hardware.update(rig.fold<.000001&&rig.explosion<.000001,rig.lod.active);
   if(previousLod!==rig.lod.active||previousDraws!==rig.hardware.drawSavings||
    Math.abs(priorFold-rig.fold)>1e-8||Math.abs(priorExplosion-rig.explosion)>1e-8)sceneRevision++;
   rig.open.time=clamp(rig.fold)*rig.meta.motion.closedTime;rig.mixer.update(0);sampleExplosion(rig.parts,rig.explosion);
   if(!s.paused&&!s.reduced&&!s.interacting&&!hasManualRotation(s)&&heroWeight>0&&rig.fold<.001&&rig.explosion<.001){
    lifeTime+=dt;
    idleRotation=livingPose(lifeTime,cursorX.step(pointer.x,dt,5),cursorY.step(pointer.y,dt,5),false).rotation;
   }
   const pose=identity.clone().slerp(idleRotation,s.reduced?0:heroWeight).multiply(sceneMount.rotation);
   if(1-Math.abs(rig.group.quaternion.dot(pose))>1.e-13){rig.group.quaternion.copy(pose);sceneRevision++;}
   rig.group.updateMatrixWorld(true);
   for(const {source,image} of rig.mirrors){
    image.matrix.multiplyMatrices(mirrorMatrix,source.matrixWorld);image.matrixWorldNeedsUpdate=true;
   }
   const a=rig.shots[chapter],b=rig.shots[chapter+1];
   const frame:Frame={position:a.position.clone().lerp(b.position,blend),rotation:a.rotation.clone().slerp(b.rotation,blend),
    focus:a.focus.clone().lerp(b.focus,blend),scale:THREE.MathUtils.lerp(a.scale,b.scale,blend),closed:0};
   let zoomFactor=magnification;
   if(inspectWeight>0){
    if(s.focus||macro)frame.position.multiplyScalar(1-inspectWeight);
    if(s.focus)frame.focus.lerp(v(s.focus),inspectWeight);
    else if(macro)frame.focus.lerp(partCenter(rig.scene,rig.details[macro]),inspectWeight);
    if(macro){
     const extent=rig.details[macro].span*DISPLAY*frame.scale/rig.meta.bounds.size[0];
     const close=clamp(Math.min(viewWidth*.60,viewHeight*.48)*(macro==='screw'?.24:1)/extent,1,12);
     zoomFactor*=THREE.MathUtils.lerp(1,close,inspectWeight);
    }
   }
   const screenY=subjectTargetY+heroWeight*(portrait?.10:.17);
   const shot=cameraShot(rig.meta,frame,frame.focus,frame.rotation.clone().premultiply(viewRotation),zoomFactor);
   const focus=stageCamera(camera,shot,screenY);
   const measure=(k:number,out:THREE.Vector2)=>{
    if((s.focus||macro)&&k===4){focusPoint.copy(focus).project(camera);return out.set(focusPoint.x,focusPoint.y);}
    return active.measure(camera,subjects[k],out);
   };
   if(heroWeight<.99999){
    measure(chapter,center);
    if(blend>.0001&&subjects[chapter]!==subjects[chapter+1])center.lerp(measure(chapter+1,nextCenter),blend);
    center.y-=screenY;center.multiplyScalar(1-heroWeight);centerLens(camera,center);
   }
   let retreat=0;
   if(!s.focus&&!macro){
    const viewingAngle=2*Math.acos(Math.min(1,Math.abs(s.rotation.w)));
    const orbitWeight=smooth(viewingAngle/.40);
    const fitWeight=(1-smooth((magnification-1)/.32))*Math.max(orbitWeight,inspectWeight);
    if(fitWeight>0)retreat=fitCameraDistance(camera,active.meshes,shotRect,screenY)*fitWeight;
    const ringWeight=heroWeight*(1-orbitWeight)*(1-smooth((magnification-1)/.54));
    if(ringWeight>0)retreat=Math.max(retreat,ringWeight*ringFit(camera,ringBottom));
   }
   if(retreat>.00001){
    camera.translateZ(retreat);camera.position.y=Math.max(RAIL.floorY+.07,camera.position.y);camera.updateMatrixWorld();
   }
   const distance=focus.distanceTo(camera.position);
   reflectionProjection.value=height*camera.projectionMatrix.elements[5];
   try{
    applyStudio(s.lightPreset);
    const tint=lightStage.update(s.selected,dt,focus,1-heroWeight);
    contact.opacity=.28*smooth(visibility);
    if(tint!==lastRingTint){
     host.dataset.ringBase=STAGE_COLORS[KNIVES[s.selected]];
     host.style.setProperty('--ring-light','#'+tint.toString(16).padStart(6,'0')); lastRingTint=tint;
    }
    scene.environmentIntensity=environmentPower;
    renderer.info.reset();
    post.render(scene,camera,distance,lightStage.color,lightStage.power,s.reduced?0:time,FRONT,REFLECTION_LAYER,
     [sceneRevision,s.selected,s.lightPreset,tint,visibility].join('/'),smooth(visibility));
   }catch(e){props.current.onError('The scene could not be rendered. Reload to restore the showroom.');cancelAnimationFrame(raf);console.error(e);return;}
   if(!firstFrame){firstFrame=true;props.current.onProgress(100);}
   props.current.onFrame(s.selected,s.ready.length);
   if(!backgroundStarted&&host.dataset.uiPending==='false'){backgroundStarted=true;void prefetch();}
   frames++;frameWindow+=elapsed;
   if(frameWindow>1){
    element.dataset.fps=String(Math.round(frames/frameWindow));frames=0;frameWindow=0;
   }
   element.dataset.mergedDrawSavings=String(active?.hardware.drawSavings??0);
   element.dataset.meshLevel=active?.lod.active?'detail':'stage';
   element.dataset.closed=active?.fold.toFixed(3)??'0';element.dataset.exploded=active?.explosion.toFixed(3)??'0';
   if(active)for(const role of SURFACES){
    const value=active.materials[role].material.userData.preset;
    if(element.dataset[role]!==value)element.dataset[role]=value;
   }
   element.dataset.zoom=magnification.toFixed(3);element.dataset.orbit=String(s.orbit);element.dataset.warmed=String(firstFrame);
   element.dataset.products=String(productGroup.children.length);element.dataset.model=active.meta.id;
   input.dataset.dragging=String(s.interacting);
  }
  raf=requestAnimationFrame(animate);
  return ()=>{
   dead=true;cancelAnimationFrame(raf);observer.disconnect();unbind();document.removeEventListener('visibilitychange',onVisibilityChange);
   element.removeEventListener('webglcontextlost',lost);
   input.removeEventListener('pointermove',movePointer);input.removeEventListener('pointerleave',clearPointer);
   manifestAbort.abort();files.clear();if(current)release(current);if(standby)release(standby);
   textures.dispose();environments.dispose();post.dispose();lightStage.dispose();contact.dispose();renderer.dispose();
  };
 },[state]);
 return <>
  <canvas className="stage" ref={canvas} aria-hidden="true"/>
  <div className="stage-input" ref={surface} tabIndex={0} role="group" aria-label="3D model. Drag or use the arrow keys to rotate. Scroll or pinch to zoom."/>
 </>;
}
