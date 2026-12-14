type Vector = readonly [number, number, number];
type Softbox = {
 position: Vector;
 size: readonly [number, number];
 color: string;
 output: number;
 roll?: number;
};

type LightSetup = {
 label: string;
 description: string;
 key: {position:Vector; color:string; power:number; angle:number; softness:number};
 point?: {position:Vector; color:string; intensity:number};
 fill: {sky:string; ground:string; intensity:number};
 rim: {direction:Vector; color:string; intensity:number};
 environment: {background:string; yaw:number; intensity:number; blur:number; cards:readonly Softbox[]; dome?:{sky:string; horizon:string; ground:string}};
 ringLight: number;
};

// Key positions are stage-local. The studio cards are HDR emitters photographed from the product.
export const LIGHT_PRESETS = {
 studio: {
  label:'Studio light',description:'Neutral strip boxes, a silver reflection and a cool lower bounce.',
  key:{position:[-2.7,4.6,4.3],color:'#fff8f1',power:79,angle:.65,softness:.72},
  fill:{sky:'#edf5ff',ground:'#475265',intensity:.34},
  rim:{direction:[1.6,2.1,-3],color:'#e4eeff',intensity:1.75},
  environment:{background:'#171924',yaw:0,intensity:1.12,blur:.015,cards:[
   {position:[-2.8,3.8,3.4],size:[6.5,1.35],color:'#fffafa',output:5.1,roll:-.19},
   {position:[3.8,0,1.8],size:[.75,6],color:'#caddfc',output:3.5},
   {position:[-2.1,1.4,-3.3],size:[2.6,5],color:'#e1ecff',output:3.4},
   {position:[0,-3.3,1.4],size:[8,.55],color:'#c5ddff',output:2.55},
   {position:[-.35,.15,5.6],size:[7.4,4.3],color:'#d9e3ed',output:.57,roll:-.31},
   {position:[-.2,.99,5.2],size:[8,.92],color:'#fafcff',output:1.95,roll:-.27},
   {position:[-4.5,-.4,1],size:[.6,4.6],color:'#ffffff',output:3.8},
  ]},ringLight:.76,
 },
 spotlight: {
  label:'Spotlight',description:'A tight tungsten pool isolates the centre against a black surround.',
  key:{position:[-1.6,2.8,4.9],color:'#ffdfb4',power:194,angle:.245,softness:.71},
  fill:{sky:'#edd7c0',ground:'#302522',intensity:.12},
  rim:{direction:[-3,1,-1.7],color:'#e8d2ac',intensity:.83},
  environment:{background:'#151116',yaw:0,intensity:.80,blur:.012,cards:[
   {position:[-1.3,2.6,4.4],size:[1.75,1.4],color:'#ffdeb7',output:7.8},
   {position:[-1.45,.76,4.9],size:[5.6,3.1],color:'#ffedd7',output:1.65,roll:.72},
   {position:[2.2,-1.6,-2.7],size:[.34,4],color:'#dae6ff',output:2.1},
  ]},ringLight:.21,
 },
 penumbra: {
  label:'Penumbra',description:'A feathered midnight-blue reflection fades into a cool, low fill.',
  key:{position:[-4.8,3.2,1.8],color:'#c1d9ff',power:37,angle:.85,softness:1},
  fill:{sky:'#abc5ec',ground:'#1e273e',intensity:.17},
  rim:{direction:[3,2,-1],color:'#688ec5',intensity:.48},
  environment:{background:'#0f1621',yaw:0,intensity:.97,blur:.035,cards:[
   {position:[-3.3,2.7,3.1],size:[4.8,3.4],color:'#9dbff8',output:2.15,roll:-.65},
   {position:[.0,.38,5.1],size:[6.8,4.6],color:'#b8d5ff',output:.26},
   {position:[1.6,1.45,5.1],size:[1.25,6.8],color:'#c1d7f0',output:1.26,roll:.74},
   {position:[1.3,-1.9,-2.5],size:[4.6,.65],color:'#dadfe8',output:1.7},
  ]},ringLight:.105,
 },
 pointlight: {
  label:'Point light',description:'A copper point at the right meets a cool teal reflection on the left.',
  key:{position:[0,1.8,5],color:'#ffffff',power:0,angle:.66,softness:0},
  point:{position:[1.65,.85,1.62],color:'#ff8645',intensity:16.5},
  fill:{sky:'#c7c9d2',ground:'#352325',intensity:.22},
  rim:{direction:[-2,1,-1.8],color:'#62d9ee',intensity:1.25},
  environment:{background:'#24181d',yaw:0,intensity:.98,blur:.019,cards:[
   {position:[2.85,1.2,2.8],size:[1.1,1.1],color:'#ff9759',output:9.1},
   {position:[-2.5,-.3,3.4],size:[4.3,4],color:'#75ddec',output:1.55,roll:-.47},
   {position:[1.8,.7,4.3],size:[3.9,5],color:'#ff9959',output:1.75,roll:-.47},
   {position:[.7,2.7,-2.5],size:[5,.55],color:'#ffb26e',output:4.7},
  ]},ringLight:.48,
 },
 dome: {
  label:'Dome',description:'A broad daylight canopy, warm lower bounce and a dark reflection flag.',
  key:{position:[0,6,3],color:'#ffffff',power:0,angle:1.1,softness:1},
  fill:{sky:'#f6f7ff',ground:'#baa592',intensity:1.28},
  rim:{direction:[0,1,-2],color:'#edf3fb',intensity:0},
  environment:{background:'#69696c',yaw:0,intensity:1.18,blur:.035,
   dome:{sky:'#f0f6ff',horizon:'#d5d5d5',ground:'#8d817a'},cards:[
   {position:[-.2,4.4,2.2],size:[9.6,5.1],color:'#f4f7ff',output:2.34},
   {position:[-.2,-1.28,4.9],size:[9.3,.8],color:'#1c2029',output:.92,roll:.30},
   {position:[3.2,1,2.5],size:[2.45,5],color:'#fffae9',output:1.75},
  ]},ringLight:.36,
 },
 rimlight: {
  label:'Rim light',description:'Light from the stage ring traces both edges with a cool underlight.',
  key:{position:[.15,-1.6,-2.9],color:'#b0eeff',power:56,angle:.8,softness:.66},
  fill:{sky:'#aecbdf',ground:'#7894ad',intensity:.10},
  rim:{direction:[-.6,-1.5,-3],color:'#bce9ff',intensity:5.25},
  environment:{background:'#0b141a',yaw:0,intensity:1,blur:.012,cards:[
   {position:[.2,-3.5,1.6],size:[8.9,.76],color:'#a7e4ff',output:6.7},
   {position:[3.3,-1,-2.4],size:[.7,5.3],color:'#def9ff',output:7.1},
   {position:[0,.3,4.1],size:[5,3],color:'#b9dbe6',output:.145},
   {position:[.0,-1.65,4.3],size:[6.5,.4],color:'#9ae2ff',output:2.35},
   {position:[.1,1.6,-3.1],size:[11,.46],color:'#f7f9ff',output:6.1},
  ]},ringLight:2.55,
 },
} as const satisfies Record<string,LightSetup>;

export type LightPreset = keyof typeof LIGHT_PRESETS;
export const LIGHT_ORDER = ['spotlight','penumbra','pointlight','dome','rimlight','studio'] as const satisfies readonly LightPreset[];
export type StudioEnvironment = LightSetup['environment'];
