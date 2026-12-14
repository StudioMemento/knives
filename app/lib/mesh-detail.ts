import {BufferAttribute,Matrix3,Matrix4,Mesh,Vector3,type Material,type Object3D,type BufferGeometry} from 'three';

// Static material coordinates, independent of atlas seams and of the animated pose.
// Gram-Schmidt aligns the fibre direction on both sides of every mirrored chart.
// Constant per-part category. Preserve palette differences after batching
// without per-object materials or any image-space masks.
function region(name:string){
 if(/__pivot(?!_mount)|__thumb_stud/.test(name))return 1;
 if(/__tail_insert|__tail_loop|__handle_pin|__stop_pin|__pivot_mount|__spacer/.test(name))return 2;
 if(/screw|__bearing|__ball_|__thrust|__joint/.test(name))return 3;
 if(/__liner|__lock_bar|__lock_pin|__tail_spacer/.test(name))return 4;
 return 0;
}
export function addStockCoordinates(geometry:BufferGeometry, rest:Matrix4, name=''){
 const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal');
 const stock=new Float32Array(p.count*3),along=new Int16Array(p.count*4),edge=new Int16Array(p.count);
 const inv=rest.clone().invert(),z=new Matrix3().getNormalMatrix(rest);
 const xAxis=new Vector3(1,0,0).transformDirection(inv),yAxis=new Vector3(0,1,0).transformDirection(inv);
 const normal=new Vector3(),tangent=new Vector3(),point=new Vector3();
 for(let i=0;i<p.count;i++){
  point.fromBufferAttribute(p,i).applyMatrix4(rest).multiplyScalar(1000).toArray(stock,3*i);
  normal.fromBufferAttribute(n,i).normalize();
  const axis=Math.abs(xAxis.dot(normal))>.97?yAxis:xAxis;
  tangent.copy(axis).addScaledVector(normal,-axis.dot(normal)).normalize();
  along[i*4]=Math.round(32767*tangent.x);along[i*4+1]=Math.round(32767*tangent.y);
  along[i*4+2]=Math.round(32767*tangent.z);along[i*4+3]=32767;
  normal.applyMatrix3(z).normalize();
  edge[i]=Math.round(32767*Math.hypot(normal.x,normal.y));
 }
 geometry.setAttribute('finishGroup',new BufferAttribute(new Uint8Array(p.count).fill(region(name)),1));
 geometry.setAttribute('stock',new BufferAttribute(stock,3));
 geometry.setAttribute('tangent',new BufferAttribute(along,4,true));
 geometry.setAttribute('slopeFace',new BufferAttribute(edge,1,true));
 if(!geometry.boundingBox)geometry.computeBoundingBox();
 if(!geometry.boundingSphere)geometry.computeBoundingSphere();
}
export function disposeImport(root:Object3D, disposeGeometry:boolean){
 const materials=new Set<Material>(), geometries=new Set<BufferGeometry>();
 root.traverse(node=>{
  if(!(node instanceof Mesh))return;
  for(const material of Array.isArray(node.material)?node.material:[node.material])materials.add(material);
  if(disposeGeometry)geometries.add(node.geometry);
 });
 for(const material of materials)material.dispose();
 for(const geometry of geometries)geometry.dispose();
}
