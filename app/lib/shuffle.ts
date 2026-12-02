import {CATALOGUE,SURFACES} from './catalogue.ts';
import {LIGHT_ORDER} from './light-presets.ts';
import {KNIVES,resetView,type DemoState} from './state.ts';

// Short three-quarter camera moves keep both ends of the product in frame.
export const CAMERA_ANGLES = [
 [-.30,.12,-.06],[.35,.17,.04],[-.16,-.10,.07],
 [.22,-.13,-.05],[-.40,.20,.02],[.13,.28,-.04],
] as const;

function otherIndex(count:number,current:number,random:()=>number) {
 if(count<2)return 0;
 if(current<0)return Math.floor(random()*count);
 return (current+1+Math.floor(random()*(count-1)))%count;
}

export function shuffleConfiguration(state:DemoState, random=Math.random) {
 const model=state.selected, options=CATALOGUE[KNIVES[model]], config=state.configs[model];
 for(const part of SURFACES) {
  config[part]={
   color:otherIndex(options[part].colors.length,config[part].color,random),
   style:otherIndex(options[part].styles.length,config[part].style,random),
  };
 }
 const previousAngle=state.cameraAngle;
 resetView(state);
 state.cameraAngle=otherIndex(CAMERA_ANGLES.length,previousAngle??-1,random);
 state.lightPreset=LIGHT_ORDER[otherIndex(LIGHT_ORDER.length,LIGHT_ORDER.indexOf(state.lightPreset),random)];
 state.activity++;
}
