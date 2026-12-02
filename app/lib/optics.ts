import {PerspectiveCamera, Vector3,type Vector2,type Matrix4} from 'three';
import {RAIL} from './choreography.ts';

// The nearest point of the annular emitter is the bottom edge of its projected ellipse.
export function alignStageCamera(camera:PerspectiveCamera, width:number, height:number, ringLine:number) {
 camera.clearViewOffset();
 camera.aspect=width/height;
 camera.updateProjectionMatrix();
 camera.updateMatrixWorld();
 const rim = new Vector3(0, RAIL.floorY, RAIL.centerZ + RAIL.radius).project(camera);
 const shift = (1 - rim.y) / 2 - ringLine;
 camera.setViewOffset(width,height,0,shift*height,width,height);
 return shift;
}

const screenPoint = new Vector3();

// Optical enlargement about a fixed point in the base shot. Near/far and the camera transform stay fixed.
export function focusLens(lens:PerspectiveCamera, base:PerspectiveCamera, anchor:Vector3, zoom:number) {
 screenPoint.copy(anchor).project(base);
 zoomProjection(lens,base.projectionMatrix,screenPoint,zoom);
}

// Apply optical zoom to a resting projection while holding the supplied NDC point still.
export function zoomProjection(lens:PerspectiveCamera,base:Matrix4,anchor:Pick<Vector2,'x'|'y'>,zoom:number){
 const matrix = lens.projectionMatrix.copy(base).elements;
 matrix[0] *= zoom;
 matrix[5] *= zoom;
 matrix[8] = zoom * matrix[8] + (zoom - 1) * anchor.x;
 matrix[9] = zoom * matrix[9] + (zoom - 1) * anchor.y;
 lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
}

/** Shift only the product lens. The reflected model and hit tests use this same
 * projection, while the floor, ring and rear carousel retain the stage lens. */
export function centerLens(lens:PerspectiveCamera,subject:Vector2){
 const matrix=lens.projectionMatrix.elements;
 matrix[8]+=subject.x;
 matrix[9]+=subject.y;
 lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
}
