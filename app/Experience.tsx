'use client';
import {useCallback,useEffect,useRef,useState,type CSSProperties} from 'react';
import Stage from './Stage';
import {CATALOGUE_KEY,SURFACES,catalogueChoices,configurationPrice} from './lib/catalogue';
import RingCursor from './RingCursor';
import {nearestChapter} from './lib/navigation';
import {shuffleConfiguration} from './lib/shuffle';
import {chooseSlot} from './lib/gestures';
import {Brand,ChapterIcon,Glyph,MaterialHud,PoseHud,TechnicalHud,ProductReadout} from './Hud';
import {CHAPTERS,KNIVES,createState,resetView,sectionAt,type Surface,type View} from './lib/state';

export default function Experience(){
 const [failure,setFailure]=useState<{index:number;message:string}|null>(null);
 return failure?<StillGallery start={failure.index} message={failure.message}/>:<Showroom fail={setFailure}/>;
}

// The GPU scene, decoder workers and input handlers unmount before this view
// appears. No still is requested during normal showroom use.
function StillGallery({start,message}:{start:number;message:string}){
 const [index,show]=useState(start);
 const step=useCallback((by:number)=>show(i=>(i+by+KNIVES.length)%KNIVES.length),[]);
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
   if(e.altKey||e.ctrlKey||e.metaKey)return;
   if(e.key==='ArrowLeft')step(-1);
   if(e.key==='ArrowRight')step(1);
  };
  window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);
 },[step]);
 const id=KNIVES[index];
 return <main className="still-gallery" data-version="85" data-model={id}>
  <header><Brand/></header>
  <div className="still-frame">
   <img key={id} src={'/still/v85/'+id.toLowerCase()+'.webp'} width="1600" height="800" draggable={false} alt={id+' in studio light'}/>
  </div>
  <div className="still-nav">
   <button type="button" aria-label="Previous model" onClick={()=>step(-1)}><Glyph name="left" size={40}/></button>
   <h1 aria-live="polite">{id}</h1>
   <button type="button" aria-label="Next model" onClick={()=>step(1)}><Glyph name="right" size={40}/></button>
  </div>
  <footer><p role="status">{message}</p><button type="button" onClick={()=>location.reload()}>Retry 3D</button></footer>
 </main>;
}

function Showroom({fail}:{fail:(state:{index:number;message:string})=>void}){
 const host=useRef<HTMLElement>(null);
 const state=useRef(createState());
 const [frame,setFrame]=useState({selected:0,ready:0});
 const [artProgress,setArtProgress]=useState(0),[modelProgress,setModelProgress]=useState(0);
 const artReady=artProgress===100;
 const reportModelProgress=useCallback((value:number)=>setModelProgress(old=>Math.max(old,Math.floor(value))),[]);
 const previous=useRef(frame),[,setRevision]=useState(0);
 const refresh=useCallback(()=>setRevision(v=>v+1),[]);
 const go=useCallback((target:number)=>{
  const s=state.current;
  if(s.target===target){if(sectionAt(target)===0){resetView(s);s.activity++;refresh();}return;}
  if(sectionAt(target)===3){s.customFold[2]=0;s.customExplode[2]=1;}
  if(sectionAt(target)===4){s.inspectPose={closed:0,exploded:0};}
  resetView(s);s.target=target;s.activity++;refresh();
 },[refresh]);
 const stepKnife=useCallback((direction:number)=>{
  const s=state.current;
  if(!s.ready.length)return;
  const anchor=s.knifeDestination??Math.round(s.orbit);
  const next=anchor+direction;
  chooseSlot(s,next);refresh();
 },[refresh]);
 const onFrame=useCallback((selected:number,ready:number)=>{
  const last=previous.current;
  if(last.selected!==selected||last.ready!==ready){
   previous.current={selected,ready};setFrame(previous.current);
  }
 },[]);
 useEffect(()=>{
  let mounted=true;
  const atlas=new Image();atlas.src='/ui/catalogue-v85.webp';
  const backdrop=new Image();backdrop.src='/ui/studio-backdrop-v83.webp';
  const logo=Array.from(host.current?.querySelectorAll<HTMLImageElement>('.wordmark img')??[]);
  const jobs=[
   document.fonts.load('400 16px Michroma','HYPER CAMERA LIGHT'),
   document.fonts.load('300 14px "Memento UI"','Blade Handle Metals'),
   document.fonts.load('400 24px "Memento Figures"','€0123456789'),
   atlas.decode(),backdrop.decode(),...logo.map(image=>image.decode()),
  ];
  let done=0;
  // Font and image fallbacks also settle the corresponding loading step.
  for(const job of jobs)void job.catch(()=>{}).then(()=>{
   if(mounted)setArtProgress(Math.round(++done*100/jobs.length));
  });
  return ()=>{mounted=false;};
 },[]);
 useEffect(()=>{
  const root=host.current;if(!root)return;
  const prevent=(event:Event)=>event.preventDefault();
  const secondary=(event:MouseEvent)=>{if(event.button>0)event.preventDefault();};
  const nativeActions=['auxclick','contextmenu','dragstart','selectstart'];
  for(const name of nativeActions)root.addEventListener(name,prevent,true);
  root.addEventListener('pointerdown',secondary,true);root.addEventListener('mousedown',secondary,true);
  return ()=>{
   for(const name of nativeActions)root.removeEventListener(name,prevent,true);
   root.removeEventListener('pointerdown',secondary,true);root.removeEventListener('mousedown',secondary,true);
  };
 },[]);
 useEffect(()=>{
  const s=state.current,reduce=matchMedia('(prefers-reduced-motion: reduce)');
  s.reduced=reduce.matches;s.paused=reduce.matches;
  try{
   const keyed=localStorage.getItem(CATALOGUE_KEY)||localStorage.getItem('memento-knives-ui-v51');
   s.configs=catalogueChoices(keyed?JSON.parse(keyed):null);
  }catch{}
  refresh();
  const key=(e:KeyboardEvent)=>{
   if(host.current?.dataset.uiPending==='true')return;
   const target=e.target;
   if(target instanceof Element&&target.closest('input,textarea,select,[contenteditable=true]'))return;
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'&&!e.altKey&&!e.shiftKey&&
      (target===document.body||(target instanceof Node&&host.current?.contains(target)))){e.preventDefault();return;}
   if(e.altKey||e.ctrlKey||e.metaKey)return;
   if(e.key===' '&&target instanceof Element&&target.closest('button,a'))return;
   if(e.repeat)return;
   switch(e.key){
    case 'ArrowDown':case 'PageDown':go(Math.round(s.target)+1);break;
    case 'ArrowUp':case 'PageUp':go(Math.round(s.target)-1);break;
    case 'ArrowLeft':stepKnife(-1);break;
    case 'ArrowRight':stepKnife(1);break;
    case 'Home':case 'Escape':go(nearestChapter(s.target,0));break;
    case ' ':s.paused=!s.paused;s.activity++;refresh();break;
    default:return;
   }
   e.preventDefault();
  };
  const onReduce=()=>{s.reduced=reduce.matches;s.paused=reduce.matches;refresh();};
  window.addEventListener('keydown',key);reduce.addEventListener('change',onReduce);
  return ()=>{window.removeEventListener('keydown',key);reduce.removeEventListener('change',onReduce);};
 },[go,stepKnife,refresh]);
 const {selected,ready}=frame,s=state.current,section=sectionAt(s.target);
 const isCustom=section>=1&&section<=3;
 const setRange=(key:'closed'|'exploded',value:number)=>{
  if(isCustom)(key==='closed'?s.customFold:s.customExplode)[section-1]=value;
  else if(section===4)s.inspectPose[key]=value;
  else s[key]=value;
  s.activity++;refresh();
 };
 const saveFinishes=()=>{
  try{localStorage.setItem(CATALOGUE_KEY,JSON.stringify(Object.fromEntries(KNIVES.map((id,i)=>[id,s.configs[i]]))));}catch{}
 };
 const material=(surface:Surface,key:'color'|'style',value:number)=>{
  s.configs[selected][surface][key]=value;s.activity++;
  saveFinishes();
  refresh();
 };
 const shuffle=()=>{
  shuffleConfiguration(s);saveFinishes();refresh();
 };
 const preset=(v:View)=>{resetView(s);s.view=v;s.activity++;refresh();};
 const selectedConfig=s.configs[selected];
 const knife = KNIVES[selected];
 const price = configurationPrice(knife, selectedConfig);
 const percent=Math.floor(.88*modelProgress+.12*artProgress);
 const uiReady=ready===KNIVES.length&&modelProgress===100&&artReady;

 return <main ref={host} className="experience" data-version="85" data-ui-pending={!uiReady}
  data-section={CHAPTERS[section].toLowerCase()} data-model={knife}>
  <div className="environment" aria-hidden="true"/>
  <ProductReadout model={selected} price={price} config={selectedConfig} artReady={artReady}/>
  <Stage state={state} onProgress={reportModelProgress} onFrame={onFrame} onError={message=>fail({index:state.current.selected,message})} onInteract={refresh} onChapter={go}/>
  <div className="top-veil" aria-hidden="true"/>
  <div className="bottom-veil" aria-hidden="true"/>
  <header className="brand-rail">
   <button type="button" className="brand" data-chrome aria-label="Return to stage"
    onClick={()=>go(nearestChapter(s.target,0))}><Brand/></button>
  </header>

  <div className="ring-anchor" aria-hidden="true"/>
  <footer className="control-dock">
   <div className="knife-nav" role="group" aria-label="Model selection and pose">
   <button type="button" className="knife-step previous" aria-label="Previous model"
    disabled={!uiReady} onClick={()=>stepKnife(-1)}><Glyph name="left" size={44}/></button>
   <PoseHud value={isCustom?{closed:s.customFold[section-1],exploded:s.customExplode[section-1]}:section===4?s.inspectPose:s} onValue={setRange}/>
   <button type="button" className="pose-action shuffle-action" data-control="shuffle" aria-label="Randomize finishes and lighting" onClick={shuffle}><Glyph name="sparkle" size={29}/></button>
   <button type="button" className="knife-step next" aria-label="Next model"
    disabled={!uiReady} onClick={()=>stepKnife(1)}><Glyph name="right" size={44}/></button>
   </div>
   <div className="dock-tools">
    {SURFACES.map((surface,i)=>
     <section key={surface} className="hud-layer" aria-hidden={section!==i+1} inert={section!==i+1}
      aria-label={CHAPTERS[i+1]+' finishes'}>
      <MaterialHud surface={surface} model={selected} config={selectedConfig} onChange={material}/>
     </section>)}
    <section className="hud-layer" aria-hidden={section!==4} inert={section!==4} aria-label="Camera and light">
     <TechnicalHud value={s} lightPreset={s.lightPreset} model={selected} onView={preset}
      onLight={id=>{s.lightPreset=id;s.activity++;refresh();}}/>
    </section>
   </div>
   <nav className="sequence-nav" data-chrome aria-label="Showroom navigation">
    {CHAPTERS.map((name,i)=><button key={name} type="button" className="chapter-button" aria-label={'Go to '+name}
     aria-current={section===i?'step':undefined} onClick={()=>go(nearestChapter(s.target,i))}>
     <ChapterIcon chapter={name}/>
    </button>)}
   </nav>
  </footer>
  <div className="autoplay-reel" aria-hidden="true">{KNIVES.map((id,i)=><span key={id} data-reel-state={i<selected?'played':i===selected?'current':'waiting'}><i/></span>)}</div>
  <RingCursor/>
  <span className="sr-only" role="status" aria-live="polite">{KNIVES[selected]} — {CHAPTERS[section]}</span>
  <div className="loading" data-complete={uiReady} aria-hidden={uiReady}>
   <div className="loading-symbol" role="progressbar" aria-label="Loading the showroom" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
    style={{'--progress':percent+'%'} as CSSProperties}><i/></div>
   <span className="loading-value" aria-hidden="true">{percent}%</span>
  </div>
 </main>;
}
