'use client';
import {useEffect,useRef,type MutableRefObject} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {createExplosion,sampleExplosion,compactExplosion,type ExplodedPart} from './lib/explosion';
import {stageFrame,chapterFrame,livingPose,presentation,productArea,CAMERA_DISTANCE,DISPLAY,HERO_DIAGONAL,type Frame,type ScreenRect} from './lib/presentation';
import {frameStage,placeProduct,STATION_SCALE} from './lib/orbit-stage';
import {zoomProjection} from './lib/optics';
import {ModelFiles} from './lib/model-files';
import {ProductBatches} from './lib/assembled-hardware';
import {addStockCoordinates,disposeImport,MeshDetail} from './lib/mesh-detail';
import {inspectionParts,partCenter,type InspectionPart} from './lib/inspection';
import {HERO_PERIOD} from './lib/choreography';
import {MotionValue} from './lib/motion';
import {createLightStage,STAGE_COLORS} from './lib/lighting';
import {LIGHT_PRESETS,type LightPreset} from './lib/light-presets';
import {createProductPost,assemblyAO} from './lib/product-post';
import {bindGestures} from './lib/gestures';
import {MaterialBinding,TextureBank} from './lib/materials';
import {SURFACES} from './lib/catalogue';
import {loadStudioMaps} from './lib/studio-maps';
import {uploadRelief} from './lib/relief';
import {compactCatalogue,constrainedLink,finishStream} from './lib/catalogue-textures';
import {SWITCH_SECONDS,switchPose} from './lib/model-transition';
import {KNIVES,mod,clamp,smooth,sectionAt,hasManualRotation,resetView,type DemoState,type ModelMeta,type Surface} from './lib/state';

type Props={
 state:MutableRefObject<DemoState>;onProgress:(percent:number)=>void;onFrame:(id:number,ready:number)=>void;
 onError:(message:string)=>void;onInteract:()=>void;onChapter:(target:number)=>void;
};
type Rig={
 maps:TextureBank;meta:ModelMeta;group:THREE.Group;content:THREE.Group;scene:THREE.Group;mixer:THREE.AnimationMixer;open:THREE.AnimationAction;
 parts:ExplodedPart[];meshes:THREE.Mesh[];materials:Record<Surface,MaterialBinding>;surfaceKeys:Record<Surface,number>;poseApplied:boolean;
 fold:number;explosion:number;compact:number;shots:Frame[];details:Record<'clip'|'screw',InspectionPart>;
 lod:MeshDetail;hardware:ProductBatches;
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
  try{renderer=new THREE.WebGLRenderer({canvas:element,antialias:false,alpha:true,powerPreference:'high-performance'});}catch{props.current.onError('Still view. Enable WebGL 2 for interactive 3D.');return;}
  const compact=compactCatalogue(renderer);
  renderer.shadowMap.enabled=!compact;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
  renderer.info.autoReset=false;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.setClearColor('#000000',0);renderer.autoClear=false;
  const scene=new THREE.Scene();const camera=new THREE.PerspectiveCamera(34,1,.05,80);camera.position.set(0,0,CAMERA_DISTANCE);
  const post=createProductPost(renderer,compact);
  const shared=new TextureBank();
  const productGroup=new THREE.Group();scene.add(productGroup);
  let current:Rig|undefined;
  const rigs=new Map<number,Rig>();
  const poses:SavedPose[]=KNIVES.map(()=>({closed:0,exploded:0,customFold:[0,1,0],customExplode:[0,0,1]}));
  const lightStage=createLightStage(FRONT,compact);
  let environments=new Map<LightPreset,THREE.DataTexture>();
  scene.add(lightStage.group);
  let appliedPreset:LightPreset|null=null,environmentPower=1,productRevision=0,shadowRevision=0;
  function invalidateGeometry(){productRevision++;shadowRevision++;}
  function applyStudio(id:LightPreset){
   if(id===appliedPreset)return;
   const setup=LIGHT_PRESETS[id];
   scene.environment=environments.get(id)!;
   scene.environmentRotation.y=setup.environment.yaw+Math.atan2(camera.matrixWorld.elements[8],camera.matrixWorld.elements[10]);
   environmentPower=setup.environment.intensity*(compact?1.12:1);
   lightStage.setPreset(id);
   appliedPreset=id;invalidateGeometry();
  }
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),files=new ModelFiles();
  let metas:ModelMeta[]=[],firstFrame=false;
  function release(rig:Rig){
   rig.group.removeFromParent();
   rig.mixer.stopAllAction();rig.mixer.uncacheRoot(rig.scene);rig.hardware.dispose();rig.lod.dispose();
   for(const material of Object.values(rig.materials))material.dispose();rig.maps.dispose();
  }
  function display(rig:Rig){
   current?.group.removeFromParent();
   current=rig;productGroup.add(rig.group);
   if(!rig.shots.length)frameShots(rig);
   invalidateGeometry();
  }
  const getRole=(mesh:THREE.Mesh):Surface=>{const mat=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;const name=String(mesh.userData.materialRole||mat.name||mesh.name).toLowerCase();return name.includes('blade')?'blade':name.includes('handle')?'handle':'metals';};
  async function load(index:number,textures:TextureBank):Promise<Rig|undefined>{
   const meta=metas.find(m=>m.id===KNIVES[index]);if(!meta)throw Error('Missing model manifest for '+KNIVES[index]);
   const bytes=await files.read(meta);
   if(dead)return;
   const gltf=await loader.parseAsync(bytes,'');if(dead){disposeImport(gltf.scene,true);return;}
   const openClip=gltf.animations.find(c=>c.name===meta.motion.openCloseClip);
   const explodeClip=gltf.animations.find(c=>c.name===meta.motion.explodeClip);
   if(!openClip||!explodeClip){disposeImport(gltf.scene,true);throw Error('Missing animations for '+meta.id);}
   const group=new THREE.Group(),scaleGroup=new THREE.Group(),content=new THREE.Group();group.add(scaleGroup);scaleGroup.add(content);content.add(gltf.scene);scaleGroup.scale.setScalar(DISPLAY/meta.bounds.size[0]);content.position.copy(v(meta.focusPoints.assembled)).negate();
   group.scale.setScalar(STATION_SCALE);
   group.name=meta.id;
   const knife=KNIVES[index];
   const materials={blade:new MaterialBinding(knife,'blade',textures,compact),handle:new MaterialBinding(knife,'handle',textures,compact),metals:new MaterialBinding(knife,'metals',textures,compact)};
   const surfaceKeys={blade:-1,handle:-1,metals:-1};
   try{
    for(const role of SURFACES){
     const finish=s.configs[index][role];materials[role].prepare();materials[role].select(finish,'web');
     surfaceKeys[role]=finish.color*6+finish.style;
    }
   }catch(error){disposeImport(gltf.scene,true);for(const binding of Object.values(materials))binding.dispose();throw error;}
   if(dead){disposeImport(gltf.scene,true);for(const binding of Object.values(materials))binding.dispose();return;}
   disposeImport(gltf.scene,false);
   const meshes:THREE.Mesh[]=[];
   gltf.scene.traverse(object=>{
    if(!(object instanceof THREE.Mesh))return;
    const role=getRole(object);
    object.castShadow=!compact;object.receiveShadow=!compact;object.material=materials[role].forPart(object.name);object.frustumCulled=true;object.userData.surface=role;
    object.layers.set(FRONT);meshes.push(object);
   });
   // Broad-phase bounds are populated at warm-up. Large surfaces answer a touch hit first.
   meshes.sort((a,b)=>Number(a.userData.surface==='metals')-Number(b.userData.surface==='metals'));
   const mixer=new THREE.AnimationMixer(gltf.scene);
   const open=mixer.clipAction(openClip),parts=createExplosion(gltf.scene,explodeClip,meta.motion.explodePeakTime);for(const action of [open]){action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;action.play();action.paused=true;action.setEffectiveWeight(1);}
   group.updateMatrixWorld(true);
   const toLocal=gltf.scene.matrixWorld.clone().invert();
   const lod=new MeshDetail(meta.detail,url=>loader.loadAsync(url));
   for(const mesh of meshes){
    const bindMatrix=new THREE.Matrix4().multiplyMatrices(toLocal,mesh.matrixWorld);
    addStockCoordinates(mesh.geometry,bindMatrix);
    if(knife==='VERTEX'&&mesh.userData.surface==='blade')materials.blade.setPlateAxis(bindMatrix);
    lod.register(mesh,bindMatrix);
   }
   const rig:Rig={maps:textures,meta,group,content,scene:gltf.scene,mixer,open,parts,meshes,materials,surfaceKeys,poseApplied:false,lod,hardware:new ProductBatches(gltf.scene,meshes,compact&&knife==='TRIS'),
    fold:0,explosion:0,compact:compactExplosion(parts,DISPLAY*STATION_SCALE),shots:[],details:inspectionParts(gltf.scene,meshes,meta.focusPoints.handle[2])};
   return rig;
  }
  const manifestAbort=new AbortController();
  const signal=manifestAbort.signal;
  const stream=finishStream(renderer,compact,signal);
  const warmCamera=new THREE.PerspectiveCamera(42,1,.05,80);
  warmCamera.position.z=7;warmCamera.layers.set(FRONT);warmCamera.updateMatrixWorld();
  const warmTarget=new THREE.WebGLRenderTarget(32,32);
  async function warmRig(rig:Rig,index:number){
   const check=()=>signal.throwIfAborted();
   await rig.lod.prepare(true);check();
   productGroup.add(rig.group);
   try{
    const draw=()=>{renderer.setRenderTarget(warmTarget);renderer.clear();renderer.render(scene,warmCamera);};
    // Upload both geometry levels and the assembled draw batches, including the individual fittings.
    for(const detail of [false,true]){
     rig.lod.update(detail,performance.now());rig.hardware.update(false,detail);draw();
     await rig.hardware.warm(detail);check();draw();
    }
    const seen=new Set<string>();
    for(let color=0;color<6;color++)for(let style=0;style<6;style++){
     for(const role of SURFACES)rig.materials[role].select({color,style},'web');check();
     const signature=SURFACES.map(role=>{
      const m=rig.materials[role].material;
      return [!!m.anisotropyMap,!!m.iridescenceMap,m.clearcoat>0,!!m.clearcoatMap,!!m.transmissionMap].join(',');
     }).join('/');
     if(seen.has(signature))continue;
     seen.add(signature);
     if(renderer.extensions.has('KHR_parallel_shader_compile'))await renderer.compileAsync(rig.group,warmCamera,scene);
     else renderer.compile(rig.group,warmCamera,scene);
     check();
    }
    for(const role of SURFACES)rig.materials[role].select(s.configs[index][role],'web');check();
    frameShots(rig);draw();
   }finally{rig.group.removeFromParent();if(!dead)renderer.setRenderTarget(null);}
  }
  async function waitForGPU(){
   const gl=renderer.getContext() as WebGL2RenderingContext;
   const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);if(!fence){gl.finish();return;}
   gl.flush();
   try{
    while(!dead){
     const status=gl.clientWaitSync(fence,0,0);
     if(status===gl.WAIT_FAILED)throw Error('GPU preparation interrupted');
     if(status!==gl.TIMEOUT_EXPIRED)break;
     await new Promise(resolve=>setTimeout(resolve,16));
    }
   }finally{gl.deleteSync(fence);}
  }
  // The texture cache has a hard upper bound. Only the current model and
  // its closest neighbours stay resident. Discard evicted GPU and CPU maps.
  const limit=compact?2:3;
  const smallLink=constrainedLink();
  const recent=new Map<number,number>(),retry=new Map<number,number>();
  let loading=-1,preloadAt=Infinity,serial=0;
  function trim(wanted:number){
   while(rigs.size>=limit){
    const eligible=[...rigs.keys()].filter(k=>k!==s.selected&&k!==wanted);
    const victim=eligible.sort((a,b)=>(recent.get(a)??0)-(recent.get(b)??0))[0];
    if(victim===undefined)break;
    release(rigs.get(victim)!);rigs.delete(victim);s.ready=s.ready.filter(i=>i!==victim);
   }
  }
  async function prepareOne(index:number,first=false){
   const maps=new TextureBank(shared);
   const meta=metas.find(m=>m.id===KNIVES[index])!;
   let rig:Rig|undefined,accepted=false;
   try{
    const pending:Promise<unknown>[]=[files.read(meta),stream.load(meta.id,maps,first?t=>props.current.onProgress(4+78*t):undefined)];
    if(first)pending.push(uploadRelief(renderer,shared,signal),loadStudioMaps(renderer,compact,signal).then(pool=>{
     if(dead){for(const t of pool.values())t.dispose();return;}
     environments=pool;applyStudio(s.lightPreset);
    }));
    const settled=await Promise.allSettled(pending);
    for(const r of settled)if(r.status==='rejected')throw r.reason;
    signal.throwIfAborted();rig=await load(index,maps);if(!rig||dead)return;
    if(first){
     props.current.onProgress(84);await warmRig(rig,index);
     signal.throwIfAborted();props.current.onProgress(98);await waitForGPU();
    }else{
     // Never attach a warming product to the visible scene.
     await rig.lod.prepare(true);signal.throwIfAborted();
     rig.lod.update(homeDetail,performance.now());
     await rig.hardware.warm(homeDetail);signal.throwIfAborted();
     frameShots(rig);
     if(renderer.extensions.has('KHR_parallel_shader_compile'))await renderer.compileAsync(rig.group,warmCamera,scene);
    }
    signal.throwIfAborted();
    rigs.set(index,rig);accepted=true;s.ready=[...rigs.keys()];
    recent.set(index,++serial);retry.delete(index);
    if(first)display(rig);
   }finally{
    if(!accepted){if(rig)release(rig);else maps.dispose();}
   }
  }
  function queue(index:number,now:number) {
   if(loading!==-1||rigs.has(index)||now<(retry.get(index)??0))return;
   trim(index);loading=index;
   void prepareOne(index).catch(error=>{
    if(dead)return;
    retry.set(index,performance.now()+4500);
    if(s.knifeDestination!==null&&mod(s.knifeDestination)===index){
     s.knifeDestination=null;hold=0;
     host.dataset.loadError='true';
    }
    console.warn('Product download deferred',KNIVES[index],error);
   }).finally(()=>{loading=-1;preloadAt=performance.now()+750;});
  }
  async function prepareCollection(){
   try{
    const response=await fetch('/models/v84/manifest.json',{signal});
    if(!response.ok)throw Error('Could not read the model manifest');
    metas=(await response.json()).models;signal.throwIfAborted();
    await prepareOne(s.selected,true);
   }catch(error){if(!dead){console.error(error);props.current.onError('Still view. The 3D collection could not be loaded.');}}
  }
  let pixelBudget=1,qualitySamples=0,qualityElapsed=0,resizeCooldown=0;
  let width=0,height=0,portrait=false,homeDetail=true,viewHeight=5.81,viewWidth=10.3;
  const host=element.parentElement!;
  const rimAnchor=host.querySelector<HTMLElement>('.ring-anchor')!;
  const dock=host.querySelector<HTMLElement>('.control-dock')!;
  const actions=host.querySelector<HTMLElement>('.knife-nav')!;
  const reel=host.querySelector<HTMLElement>('.autoplay-reel')!;
  const restingLens=new THREE.Matrix4(),ringOnScreen=new THREE.Vector2();
  let lastRingTint=-1,subjectTargetY=0,layoutRevision=0;
  let shotRect:ScreenRect=productArea(1);
  function frameShots(rig:Rig,newViewport=true){
   const hero=newViewport||!rig.shots.length?stageFrame(rig.meta,viewWidth,viewHeight):rig.shots[0];
   rig.shots=[hero,...[1,2,3,4].map(i=>chapterFrame(i,rig.meta,hero,viewWidth,viewHeight,portrait,shotRect)),hero];
  }
  const resize=()=>{
   const w=Math.max(1,element.clientWidth),h=Math.max(1,element.clientHeight);
   const viewport=element.getBoundingClientRect();
   const changed=w!==width||h!==height;
   if(changed){
    width=w;height=h;portrait=h>w;
    const pixels=(compact?1460000:3240000)*pixelBudget;
    appliedPreset=null;
    renderer.setPixelRatio(Math.min(Math.max(compact?1:1.06,devicePixelRatio)*Math.sqrt(pixelBudget),portrait?2.25:2,Math.sqrt(pixels/(w*h))));
    const ratio=renderer.getPixelRatio(),lengthPx=Math.hypot(w,h)*HERO_DIAGONAL;
    // Pick a level from projected size, independent of the FPS estimator.
    homeDetail=lengthPx*ratio*.365/1024>(compact?.65:.47);
    renderer.setSize(w,h,false);
    const drawing=renderer.getDrawingBufferSize(new THREE.Vector2());post.resize(drawing.x,drawing.y,pixelBudget);
    element.dataset.msaa=String(post.samples);element.dataset.supersample=post.scale.toFixed(2);
    element.dataset.resolution=drawing.x+'x'+drawing.y;
    renderer.transmissionResolutionScale=portrait?.55:.72;
   }
   const [left,top,right,bottom]=productArea(w/h);
   const dockTop=(dock.getBoundingClientRect().top-viewport.top)/h;
   if(changed){
    const actionTop=(actions.getBoundingClientRect().top-viewport.top)/h;
    const heroBottom=Math.min(bottom,actionTop-(portrait?.018:.025));
    const heroTop=Math.min(top,Math.max(.09,heroBottom-.56));
    const stageScreenY=1-heroTop-heroBottom+(portrait?.13:.27);
    ringOnScreen.copy(frameStage(camera,w/h,stageScreenY,Math.min(.83,actionTop-.022)));
    restingLens.copy(camera.projectionMatrix);
    viewHeight=2*CAMERA_DISTANCE/restingLens.elements[5];viewWidth=viewHeight*w/h;
    layoutRevision++;
   }
   const safeBottom=Math.min(bottom,dockTop-(portrait?.018:.025));
   const safeTop=Math.min(top,Math.max(.09,safeBottom-.56));
   const half=Math.max(.08,(safeBottom-safeTop)/2);
   subjectTargetY=1-safeTop-safeBottom;
   const next:ScreenRect=[left,.5-half,right,.5+half];
   const baseline=rimAnchor.getBoundingClientRect().top-viewport.top;
   host.style.setProperty('--floor-top',(baseline-.16*h)+'px');
   if(!changed&&next.every((v,i)=>Math.abs(v-shotRect[i])<.00001))return;
   shotRect=next;for(const rig of rigs.values())frameShots(rig,changed);
  };
  resize();void prepareCollection();
  const observer=new ResizeObserver(resize);
  for(const observed of [element,rimAnchor,dock])observer.observe(observed);

  const raycaster=new THREE.Raycaster(),ndc=new THREE.Vector2();
  raycaster.layers.enableAll();
  const pickHits:THREE.Intersection[]=[];
  function setRay(x:number,y:number){
   const rect=element.getBoundingClientRect();
   ndc.set((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2);raycaster.setFromCamera(ndc,camera);
  }
  function hitsProduct(x:number,y:number){
   if(!current)return false;
   setRay(x,y);
   for(const mesh of current.meshes){
    pickHits.length=0;raycaster.intersectObject(mesh,false,pickHits);
    if(pickHits.length)return true;
   }
   return false;
  }
  function hitAt(x:number,y:number,allowPlane=false){
   const rig=current;if(!rig)return null;
   setRay(x,y);
   const [hit]=raycaster.intersectObjects(rig.meshes,false);
   if(hit)return rig.scene.worldToLocal(hit.point.clone());
   if(!allowPlane)return null;
   const point=raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),rig.group.position),new THREE.Vector3());
   if(!point)return null;
   const local=rig.scene.worldToLocal(point);
   return local.clamp(v(rig.meta.bounds.min),v(rig.meta.bounds.max));
  }
  const unbind=bindGestures(input,s,{
   hitsProduct,
   focus:(x,y,allowPlane)=>{const p=hitAt(x,y,allowPlane);if(p){s.focus=p.toArray() as [number,number,number];props.current.onInteract();}},
   chapter:target=>props.current.onChapter(target),renderUI:()=>props.current.onInteract(),
  });
  const lost=(e:Event)=>{e.preventDefault();cancelAnimationFrame(raf);props.current.onError('Still view. The graphics session was interrupted.');};
  element.addEventListener('webglcontextlost',lost);
  const scroll=new MotionValue(),zoom=new MotionValue(1);
  const fold=new MotionValue(),explosion=new MotionValue();
  const customFold=s.customFold.map(x=>new MotionValue(x)),customExplode=s.customExplode.map(x=>new MotionValue(x));
  const viewRotation=new THREE.Quaternion(),identity=new THREE.Quaternion();
  const views={side:[0,0],top:[Math.PI/2,0],edge:[0,Math.PI/2],perspective:[.38,-.52]};
  let last=performance.now(),frames=0,frameWindow=0,hold=0,lifeTime=0;
  let travel:{slot:number;direction:number;time:number;swapped:boolean}|null=null;
  const inspectFold=new MotionValue(),inspectSpread=new MotionValue();
  const travelRoll=new THREE.Quaternion(),rollAxis=new THREE.Vector3(0,0,1);
  let reelFill=-1;
  function setMetric(key:string,value:string){if(element.dataset[key]!==value)element.dataset[key]=value;}
  element.dataset.renderProfile=compact?'studio':'live';

  const idleRotation=new THREE.Quaternion(),viewOffset=new THREE.Quaternion(),desiredRotation=new THREE.Quaternion();
  const frame:Frame={position:new THREE.Vector3(),focus:new THREE.Vector3(),rotation:new THREE.Quaternion(),scale:1,closed:0};
  const viewAnchor=new THREE.Vector3();
  const previousLightAim=new THREE.Vector3(Infinity,Infinity,Infinity);
  const focus=new THREE.Vector3(),offset=new THREE.Vector3(),lastModelMatrix=new THREE.Matrix4();
  const onVisibilityChange=()=>{last=performance.now();};document.addEventListener('visibilitychange',onVisibilityChange);
  const framedFocus=new THREE.Vector3(),framedScreen=new THREE.Vector2(),targetScreen=new THREE.Vector2();
  let framedDepth=0,framedModel='',framedLayout=-1;
  function animate(now:number){
   if(dead)return;
   raf=requestAnimationFrame(animate);
   const elapsed=Math.max(0,(now-last)/1000);last=now;
   if(document.hidden||!current)return;
   const dt=Math.min(.18,elapsed);
   if(s.reduced)scroll.reset(s.target);
   s.progress=s.interacting?scroll.value:scroll.step(s.target,dt,8);
   const u=mod(s.progress),chapter=Math.floor(u),blend=smooth(u-chapter);
   const heroWeight=1-smooth(Math.min(u,5-u)),inspectWeight=1-smooth(Math.min(1,Math.abs(u-4)));
   const auto=!smallLink&&host.dataset.uiPending==='false'&&sectionAt(s.target)===0&&heroWeight>.999&&!s.reduced&&!s.paused&&!s.interacting&&s.closed===0&&s.exploded===0&&s.zoom===1&&!hasManualRotation(s);
   // The GPU fence can finish a frame before React dismisses the loader.
   // Begin the idle timer only after a fully interactive stage is visible.
   if(auto&&preloadAt===Infinity)preloadAt=now+940;
   if(auto&&!travel&&s.knifeDestination===null){
    hold=Math.min(HERO_PERIOD,hold+elapsed);
    if(hold>=HERO_PERIOD)s.knifeDestination=s.orbit+1;
   }
   const wanted=s.knifeDestination===null?null:mod(s.knifeDestination);
   const waiting=wanted!==null&&!rigs.has(wanted);
   if(!travel){
    if(waiting)queue(wanted!,now);
    else if(auto&&now>preloadAt){
     const ahead=mod(s.selected+1);
     if(!rigs.has(ahead))queue(ahead,now);
    }
   }
   if(host.dataset.fetching!==String(waiting))host.dataset.fetching=String(waiting);
   if(host.dataset.loadError==='true'&&(waiting||now>preloadAt+3000))delete host.dataset.loadError;
   if(!travel&&!waiting&&s.knifeDestination!==null){
    const slot=s.knifeDestination;
    if(mod(slot)===s.selected){s.orbit=slot;s.knifeDestination=null;}
    else travel={slot,direction:Math.sign(slot-s.orbit),time:0,swapped:false};
   }
   let motion:ReturnType<typeof switchPose>|undefined,travelDirection=0;
   if(travel){
    travel.time=s.reduced?SWITCH_SECONDS:Math.min(SWITCH_SECONDS,travel.time+dt);
    const progress=travel.time/SWITCH_SECONDS;
    if(!travel.swapped&&progress>=.5){
     const desired=mod(travel.slot);
     poses[s.selected]={closed:s.closed,exploded:s.exploded,customFold:s.customFold,customExplode:s.customExplode};
     display(rigs.get(desired)!);recent.set(desired,++serial);preloadAt=now+800;s.selected=desired;s.orbit=travel.slot;hold=0;travel.swapped=true;
     if(s.knifeDestination===travel.slot)s.knifeDestination=null;
     Object.assign(s,poses[desired]);resetView(s);s.inspectPose={closed:0,exploded:0};
     if(sectionAt(s.target)===3){s.customFold[2]=0;s.customExplode[2]=1;}
     fold.reset(s.closed);explosion.reset(s.exploded);inspectFold.reset(0);inspectSpread.reset(0);viewRotation.identity();zoom.reset(1);
     customFold.forEach((m,i)=>m.reset(s.customFold[i]));customExplode.forEach((m,i)=>m.reset(s.customExplode[i]));
    }
    if(progress<1){motion=switchPose(progress,travel.direction);travelDirection=travel.direction;}
    else travel=null;
    host.style.setProperty('--product-ink',String(motion?.ink??1));host.style.setProperty('--product-shift',(motion?.shift??0)+'px');
   }
   const fill=Math.round(10000*hold/HERO_PERIOD)/10000;
   if(fill!==reelFill){reel.style.setProperty('--reel-progress',String(fill));reelFill=fill;}
   const active=current;
   if(s.reduced)zoom.reset(s.zoom);
   const magnification=zoom.step(s.zoom,dt,14);
   if(camera.zoom!==magnification){
    camera.zoom=magnification;
    zoomProjection(camera,restingLens,ringOnScreen,magnification);
   }
   const macro=s.view==='clip'||s.view==='screw'?s.view:null;
   viewOffset.identity();
   if(macro){
    const part=active.details[macro];
    viewOffset.copy(presentation(macro==='clip'?.13:.04,part.positiveZ?Math.PI-.09:.09,portrait?.74:.10))
     .multiply(active.shots[4].rotation.clone().invert());
   }else{
    const angles=views[s.view as keyof typeof views]??views.side;
    viewOffset.setFromEuler(new THREE.Euler(angles[0],angles[1],0,'YXZ'));
   }
   desiredRotation.copy(identity).slerp(viewOffset,inspectWeight).premultiply(s.rotation);
   viewRotation.slerp(desiredRotation,s.reduced?1:1-Math.exp(-dt*10));
   const foldValue=fold.step(s.closed,dt,10),explodeValue=explosion.step(s.exploded,dt,9);
   customFold.forEach((v,i)=>v.step(s.customFold[i],dt,10));customExplode.forEach((v,i)=>v.step(s.customExplode[i],dt,9));
   const wantsDetail=sectionAt(s.target)!==0||heroWeight<.98||s.zoom>1.05||foldValue>.01||explodeValue>.01||s.focus!==null||
    homeDetail;
   const inspectClosed=inspectFold.step(s.inspectPose.closed,dt,10),inspectExploded=inspectSpread.step(s.inspectPose.exploded,dt,9);
   const value=(n:number,custom:MotionValue[],normal:number,inspection:number)=>n===4?inspection:n>=1&&n<=3?custom[n-1].value:normal;
   const rig=active,previousLod=rig.lod.active,previousDraws=rig.hardware.drawSavings;
   const priorFold=rig.fold,priorExplosion=rig.explosion;
   rig.lod.update(wantsDetail,now);
   for(const role of SURFACES){
    const finish=s.configs[s.selected][role],key=finish.color*6+finish.style;
    if(key===rig.surfaceKeys[role])continue;
    rig.materials[role].select(finish,'web');rig.surfaceKeys[role]=key;productRevision++;
   }
   rig.fold=THREE.MathUtils.lerp(value(chapter,customFold,foldValue,inspectClosed),value(chapter+1,customFold,foldValue,inspectClosed),blend);
   rig.explosion=rig.compact*THREE.MathUtils.lerp(value(chapter,customExplode,explodeValue,inspectExploded),value(chapter+1,customExplode,explodeValue,inspectExploded),blend);
   rig.hardware.update(rig.fold<.000001&&rig.explosion<.000001,rig.lod.active);
   const poseChanged=!rig.poseApplied||rig.fold!==priorFold||rig.explosion!==priorExplosion;
   if(poseChanged){
    rig.open.time=clamp(rig.fold)*rig.meta.motion.closedTime;rig.mixer.update(0);sampleExplosion(rig.parts,rig.explosion);rig.poseApplied=true;
   }
   if(poseChanged||previousLod!==rig.lod.active||previousDraws!==rig.hardware.drawSavings)invalidateGeometry();
   if(!s.paused&&!s.reduced&&!s.interacting)lifeTime+=dt;
   livingPose(lifeTime,s.reduced,idleRotation);
   const a=rig.shots[chapter],b=rig.shots[chapter+1];
   frame.position.copy(a.position).lerp(b.position,blend);frame.rotation.copy(a.rotation).slerp(b.rotation,blend);
   frame.focus.copy(a.focus).lerp(b.focus,blend);frame.scale=THREE.MathUtils.lerp(a.scale,b.scale,blend);
   let detailMagnification=1;
   if(inspectWeight>0){
    if(s.focus||macro)frame.position.multiplyScalar(1-inspectWeight);
    if(s.focus)frame.focus.lerp(v(s.focus),inspectWeight);
    else if(macro)frame.focus.lerp(partCenter(rig.scene,rig.details[macro]),inspectWeight);
    if(macro){
     const extent=rig.details[macro].span*DISPLAY*frame.scale/rig.meta.bounds.size[0];
     const close=clamp(Math.min(viewWidth*.60,viewHeight*.48)*(macro==='screw'?.24:1)/extent,1,12);
     detailMagnification=THREE.MathUtils.lerp(1,close,inspectWeight);
    }
   }
   // Reserve space for the projected separation only in the two overview shots.
   // Preserve the user's macro target, stage position and interactive zoom.
   const spread=clamp(rig.explosion/Math.max(.000001,rig.compact));
   if(!s.focus&&!macro)detailMagnification*=1-(.135*heroWeight+.18*inspectWeight)*spread;
   // Chapter shots are composed in model space. Turning the product never
   // recalculates its screen centre or its distance from the lens.
   targetScreen.set(2*frame.position.x/viewWidth,(1-heroWeight)*THREE.MathUtils.lerp(subjectTargetY,Math.min(subjectTargetY,.07),inspectWeight)+2*frame.position.y/viewHeight);
   const targetDepth=CAMERA_DISTANCE*STATION_SCALE/(frame.scale*detailMagnification);
   const snap=s.reduced||framedModel!==rig.meta.id||framedLayout!==layoutRevision;
   // An early grab can interrupt a chapter transition. Hold its current pivot
   // and framing until release, while pointer rotation and pinch stay live.
   const follow=snap?1:s.interacting?0:1-Math.exp(-dt*14);
   framedFocus.lerp(frame.focus,follow);framedScreen.lerp(targetScreen,follow);
   framedDepth=THREE.MathUtils.lerp(framedDepth,targetDepth,follow);
   framedModel=rig.meta.id;framedLayout=layoutRevision;
   rig.group.quaternion.copy(camera.quaternion);
   if(motion)rig.group.quaternion.multiply(travelRoll.setFromAxisAngle(rollAxis,motion.roll));
   rig.group.quaternion.multiply(viewRotation).multiply(idleRotation).multiply(frame.rotation);
   offset.copy(framedFocus).add(rig.content.position)
    .multiplyScalar(DISPLAY*STATION_SCALE/rig.meta.bounds.size[0]).applyQuaternion(rig.group.quaternion);
   placeProduct(rig.group,camera,offset,framedDepth*(motion?.depth??1),framedScreen.x+(motion?.x??0),framedScreen.y+(motion?.y??0),focus);
   if(!lastModelMatrix.equals(rig.group.matrixWorld)){
    lastModelMatrix.copy(rig.group.matrixWorld);invalidateGeometry();
   }
   try{
    applyStudio(s.lightPreset);
    if(!compact&&!previousLightAim.equals(focus)){previousLightAim.copy(focus);invalidateGeometry();}
    const tint=lightStage.update(s.selected,dt,focus);
    if(tint!==lastRingTint){
     if(!compact)productRevision++;
     host.dataset.ringBase=STAGE_COLORS[KNIVES[s.selected]];
     host.style.setProperty('--ring-light','#'+tint.toString(16).padStart(6,'0')); lastRingTint=tint;
    }
    const contact=assemblyAO(spread);
    viewAnchor.copy(focus).applyMatrix4(camera.matrixWorldInverse);
    for(const role of SURFACES)rig.materials[role].setStage(s.lightPreset,viewAnchor,lightStage.color,contact);
    setMetric('ao',contact.toFixed(3));setMetric('light',s.lightPreset);
    scene.environmentIntensity=environmentPower;
    renderer.info.reset();
    post.render(scene,camera,tint,lightStage.power,FRONT,productRevision,shadowRevision,
     motion?.edge??0,motion?.side??0,travelDirection,contact,LIGHT_PRESETS[s.lightPreset].key.power>0);
   }catch(e){props.current.onError('Still view. The 3D scene could not be rendered.');cancelAnimationFrame(raf);console.error(e);return;}
   if(!firstFrame){firstFrame=true;props.current.onProgress(100);}
   props.current.onFrame(s.selected,s.ready.length);
   // Sustained, visible misses lower the pixel budget. Short stalls and
   // background tab changes do not force a new allocation.
   if(!s.reduced&&!s.paused&&now>resizeCooldown&&elapsed>0&&elapsed<.16&&!travel&&!waiting){
    qualitySamples++;qualityElapsed+=elapsed;
    if(qualitySamples>=75){
     const hz=qualitySamples/qualityElapsed;qualitySamples=qualityElapsed=0;
     const next=hz<32?Math.max(.54,pixelBudget*.76):hz>55?Math.min(1,pixelBudget*1.12):pixelBudget;
     if(Math.abs(next-pixelBudget)>.024){
      pixelBudget=next;width=0;resize();resizeCooldown=now+7000;
     }
    }
   }
   frames++;frameWindow+=elapsed;
   if(frameWindow>1){
    element.dataset.fps=String(Math.round(frames/frameWindow));frames=0;frameWindow=0;
   }
   setMetric('mergedDrawSavings',String(rig.hardware.drawSavings));setMetric('meshLevel',rig.lod.active?'detail':'stage');
   setMetric('closed',rig.fold.toFixed(3));setMetric('exploded',rig.explosion.toFixed(3));
   for(const role of SURFACES)setMetric(role,rig.materials[role].material.userData.preset);
   setMetric('zoom',magnification.toFixed(3));setMetric('orbit',String(s.orbit));setMetric('warmed',String(firstFrame));
   setMetric('products',String(productGroup.children.length));setMetric('model',rig.meta.id);
   if(input.dataset.dragging!==String(s.interacting))input.dataset.dragging=String(s.interacting);
  }
  raf=requestAnimationFrame(animate);
  return ()=>{
   dead=true;cancelAnimationFrame(raf);observer.disconnect();unbind();document.removeEventListener('visibilitychange',onVisibilityChange);
   element.removeEventListener('webglcontextlost',lost);
   manifestAbort.abort();files.clear();for(const rig of rigs.values())release(rig);rigs.clear();warmTarget.dispose();
   stream.dispose();shared.dispose();for(const texture of environments.values())texture.dispose();post.dispose();lightStage.dispose();renderer.dispose();
  };
 },[state]);
 return <>
  <canvas className="stage" ref={canvas} aria-hidden="true"/>
  <div className="stage-input" ref={surface} tabIndex={0} role="group" aria-label="3D model. Drag or use the arrow keys to rotate. Scroll or pinch to zoom."/>
 </>;
}
