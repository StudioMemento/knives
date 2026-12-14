import {BufferAttribute,BufferGeometry} from 'three';
import {MeshoptSimplifier} from 'meshoptimizer';
import {refineCurves} from '../tools/assets/v85/curves.mjs';
import {shadeSurfaces} from '../tools/assets/v85/normals.mjs';
import {clean} from '../tools/assets/v85/weld.mjs';
await MeshoptSimplifier.ready;
// Recreate the uncompressed inspection geometry from the original mesh. The GLB
// loader may return normalized, non-float or interleaved attributes.
export function expectedMesh(mesh) {
 const g=mesh.geometry, role=mesh.userData.materialRole;
 const attrs={POSITION:'position',NORMAL:'normal',TEXCOORD_0:'uv',TANGENT:'tangent'};
 const data={};
 for(const [key,name] of Object.entries(attrs)){
  const a=g.attributes[name], values=new Float32Array(a.itemSize*a.count);
  for(let i=0;i<a.count;i++)for(let j=0;j<a.itemSize;j++)values[i*a.itemSize+j]=a.getComponent(i,j);
  data[key]=values;
 }
 const curve=refineCurves(data,g.index.array,role,mesh.name);
 const shaded=shadeSurfaces(curve.data,curve.indices,role,/^EDGE__handle_[LR]__|^VERTEX__blade__/.test(mesh.name),!mesh.name.includes('_surface_'));
 const part=clean(shaded.data,shaded.indices);
 const ref=new BufferGeometry();
 for(const [key,name] of Object.entries(attrs))if(part.data[key])ref.setAttribute(name,new BufferAttribute(part.data[key],g.attributes[name].itemSize));
 ref.setIndex(new BufferAttribute(part.indices,1));
 mesh.geometry=ref;
 return mesh;
}
