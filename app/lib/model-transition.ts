import {clamp,smooth} from './state.ts';

// A single clock drives the travelling mask, product and typography on both sides of the change.
export const SWITCH_SECONDS=.78;
export function switchPose(progress:number,direction:number){
 const entering=progress>=.5;
 const leg=clamp(entering?(progress-.5)*2:progress*2);
 const t=smooth(leg), distance=entering?1-t:-t;
 return {x:direction*distance*.34, y:.055*Math.abs(distance), roll:direction*distance*.085,
  depth:1+.105*Math.abs(distance), edge:1.10-1.20*t, side:entering?1:-1,
  ink:entering?smooth(leg/.86):1-smooth(leg/.86), shift:direction*distance*18};
}
