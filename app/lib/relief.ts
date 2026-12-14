import {DataTexture,RedFormat,RepeatWrapping,LinearFilter,LinearMipmapLinearFilter,type WebGLRenderer} from 'three';
import type {KNIVES,Surface} from './state';
import type {TextureBank} from './materials';

export const RELIEF=['brush','peen','tumble','twill','mill','pores','cross','coarse','polish','crystal','wave','feather','drop','ladder','vein'] as const;
type Pattern=typeof RELIEF[number];
type FinishProfile=readonly [pattern:Pattern,period:number,roughness:number,variation:number,contrast:number,height:number,coat?:number,coatBlur?:number];
type Knife=typeof KNIVES[number];
// Surface scales follow the rest pose. Each record describes a light response,
// independently of the 6 colour chips. The original UV masks remain authoritative.
export const PROFILES:Record<Knife,Record<Surface,FinishProfile[]>>={
 HYPER:{
  blade:[['brush',24,.265,.14,.12,.005],['polish',9,.113,.025,.02,.0009,.22,.11],['peen',24,.61,.12,.115,.008],['tumble',29,.43,.235,.24,.009],['cross',25,.305,.135,.16,.006],['feather',52,.294,.31,.51,.008]],
  handle:[['peen',16,.654,.122,.11,.004],['polish',13,.137,.025,.04,.0007,.36,.115],['brush',18,.272,.16,.13,.006],['peen',27,.48,.156,.20,.01],['tumble',33,.397,.23,.30,.011],['twill',18,.332,.15,.46,.005,.77,.153]],
  metals:[['brush',12,.24,.128,.10,.003],['polish',11,.103,.02,.03,.0006],['peen',12,.475,.13,.16,.004],['brush',6,.16,.06,.10,.001],['tumble',16,.385,.17,.24,.005],['cross',14,.276,.16,.14,.003]],
 },
 VERTEX:{
  blade:[['polish',12,.142,.03,.025,.00085],['brush',22,.28,.14,.14,.006],['peen',19,.554,.14,.14,.006],['wave',45,.264,.296,.36,.006],['cross',23,.225,.12,.12,.005],['tumble',28,.397,.17,.22,.008]],
  handle:[['polish',16,.19,.044,.05,.001],['peen',19,.506,.139,.11,.005],['wave',38,.24,.224,.33,.0035],['brush',24,.328,.19,.185,.008],['tumble',26,.447,.21,.23,.009],['twill',20,.37,.135,.46,.007,.67,.23]],
  metals:[['feather',19,.251,.21,.31,.003],['polish',9,.104,.019,.016,.0005],['brush',12,.322,.123,.14,.004],['crystal',17,.36,.249,.39,.005],['brush',8,.178,.068,.07,.002],['peen',13,.497,.13,.11,.004]],
 },
 EDGE:{
  blade:[['brush',21,.274,.165,.14,.006],['tumble',31,.422,.23,.28,.012],['tumble',39,.48,.25,.43,.014],['peen',23,.596,.15,.13,.008],['cross',18,.254,.14,.155,.006],['coarse',27,.374,.215,.218,.012]],
  handle:[['peen',14,.38,.16,.14,.004],['peen',32,.635,.21,.21,.012],['brush',24,.262,.174,.14,.006],['tumble',32,.44,.255,.32,.012],['mill',31,.32,.219,.225,.024],['polish',12,.107,.026,.015,.0007]],
  metals:[['brush',8,.166,.05,.07,.002],['brush',14,.263,.165,.136,.0045],['peen',14,.54,.116,.14,.0045],['tumble',18,.394,.174,.216,.005],['cross',14,.314,.175,.183,.004],['polish',11,.096,.014,.025,.0006]],
 },
 TRIS:{
  blade:[['drop',41,.30,.29,.45,.008],['ladder',49,.268,.319,.48,.007],['brush',23,.32,.138,.14,.005],['vein',49,.184,.236,.21,.003],['peen',20,.548,.123,.12,.006],['cross',23,.294,.114,.125,.006]],
  handle:[['pores',32,.395,.116,.176,.007,.13,.3],['polish',16,.18,.042,.084,.0009,.78,.102],['vein',31,.30,.09,.19,.002,.47,.245],['brush',26,.482,.11,.11,.003,.29,.36],['vein',51,.227,.11,.311,.002,.63,.156],['pores',49,.545,.205,.28,.018,.58,.129]],
  metals:[['vein',23,.185,.094,.19,.002,.61,.15],['brush',16,.32,.129,.125,.004,.27,.25],['vein',15,.244,.08,.19,.001,.55,.21],['twill',14,.356,.161,.31,.003,.48,.23],['polish',12,.114,.018,.028,.0008,.72,.11],['drop',23,.348,.206,.28,.003,.38,.29]],
 },
 QUAD:{
  blade:[['brush',22,.252,.132,.107,.004],['wave',62,.292,.256,.334,.0053],['polish',10,.094,.018,.022,.00065],['cross',23,.298,.137,.117,.006],['tumble',27,.417,.168,.218,.008],['peen',22,.553,.115,.118,.007]],
  handle:[['pores',38,.392,.136,.15,.007,.16,.31],['pores',49,.319,.17,.265,.011,.31,.218],['pores',33,.375,.084,.116,.004,.42,.29],['pores',54,.609,.184,.34,.021,.022,.51],['vein',56,.239,.064,.092,.002,.62,.166],['polish',22,.171,.035,.075,.001,.83,.116]],
  metals:[['brush',14,.247,.12,.094,.004],['polish',6,.099,.034,.023,.0007],['wave',22,.309,.205,.37,.004],['brush',6,.196,.082,.08,.002],['peen',16,.51,.15,.126,.005],['polish',13,.142,.061,.041,.0012]],
 }
};
export async function uploadRelief(renderer:WebGLRenderer,bank:TextureBank,signal:AbortSignal){
 const response=await fetch('/finishes/v84/relief.bin',{signal});
 if(!response.ok||!response.body)throw Error('Missing material details');
 const data=typeof DecompressionStream==='function'
  ? new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  : (await import('three/addons/libs/fflate.module.js')).gunzipSync(new Uint8Array(await response.arrayBuffer()));
 signal.throwIfAborted();let offset=0;
 for(const [i,name] of RELIEF.entries()){
  const w=i<10?256:512,bytes=w*w;
  const t=new DataTexture(data.subarray(offset,offset+bytes),w,w,RedFormat);
  t.name='detail/'+name;t.wrapS=t.wrapT=RepeatWrapping;t.minFilter=LinearMipmapLinearFilter;t.magFilter=LinearFilter;
  t.generateMipmaps=true;t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());t.needsUpdate=true;
  bank.add(t);renderer.initTexture(t);offset+=bytes;
 }
 if(offset!==data.length)throw Error('Invalid surface detail data');
}
