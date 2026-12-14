import * as THREE from 'three';

const vertex = `
 varying vec2 uvScreen;
 void main() {
  uvScreen = uv;
  gl_Position = vec4(position.xy, 0., 1.);
 }`;

const fragment = `
 varying vec2 uvScreen;
 uniform sampler2D beauty, ground;
 uniform vec2 pixel;
 uniform sampler2D depthField;
 uniform vec4 projection;
 uniform float contactWeight;
 uniform float supersample;
 // Reconstruct camera-relative depth before comparing neighbours. Opposite
 // samples on a plane cancel. Uncovered pixels never shade the floor or type.
 float linearDepth(vec2 at) {
  float z=texture2D(depthField,at).x;
  return projection.x/(projection.y-z*projection.z);
 }
 float horizon(vec2 at,float center,float span){
  float dz=center-linearDepth(at);
  return clamp(dz/max(span,.00001),-1.,1.)*(1.-smoothstep(.028,.118,abs(dz)));
 }
 float contactPair(vec2 p,vec2 v,float z,float span){
  return max(0.,horizon(p+v,z,span)+horizon(p-v,z,span)-.105);
 }
 float ambientContact(vec2 p){
  float z=linearDepth(p);
  float unit=z*projection.w*pixel.y;
  float r=clamp(.024/max(.00001,unit),2.,11.);
  vec2 stepUV=pixel*r;
  float span=unit*r;
  float occ=contactPair(p,stepUV*vec2(.34,0.),z,span*.42)
           +contactPair(p,stepUV*vec2(0.,.34),z,span*.42)
           +contactPair(p,stepUV*vec2(.63,.63),z,span)
           +contactPair(p,stepUV*vec2(-.63,.63),z,span);
  #ifndef COMPACT_CONTACT
   occ+=.74*contactPair(p,stepUV*vec2(1.37,.35),z,span*1.52)
       +.74*contactPair(p,stepUV*vec2(-.35,1.37),z,span*1.52);
   occ*=.73;
  #endif
  return 1.-contactWeight*min(.46,.185*occ);
 }
 uniform vec3 handoff;

 float contrast(vec4 sampleColor) {
  float y = max(0., dot(sampleColor.rgb, vec3(.2126, .7152, .0722)));
  return sqrt(y / (1. + y)) + .35 * sampleColor.a;
 }

 vec4 filterProduct(vec2 uv) {
  vec4 center = texture2D(beauty, uv);
  float luma = contrast(center);
  #ifdef NATIVE_COVERAGE
   float variation = fwidth(luma);
   float coverageChange = fwidth(center.a);
   if (variation < .025 && coverageChange < .001 && (center.a == 0. || center.a >= .999)) return center;
  #endif
  vec4 nw = texture2D(beauty, uv + vec2(-pixel.x, pixel.y));
  vec4 ne = texture2D(beauty, uv + pixel);
  vec4 sw = texture2D(beauty, uv - pixel);
  vec4 se = texture2D(beauty, uv + vec2(pixel.x, -pixel.y));
  vec4 corners = .25 * (nw + ne + sw + se);
  if (center.a < .999 || min(min(nw.a, ne.a), min(sw.a, se.a)) < .999) {
   // Follow the contour to fill the steps between discrete MSAA coverage levels.
   // Averaging premultiplied samples keeps fine metal rims and holes transparent.
   vec2 tangent = vec2(sw.a + se.a - nw.a - ne.a, ne.a + se.a - nw.a - sw.a);
   float extent = max(abs(tangent.x), abs(tangent.y));
   vec4 edge = corners;
   if (extent > .025) {
    vec2 offset = pixel * tangent / extent;
    edge = .5 * (texture2D(beauty, uv - offset) + texture2D(beauty, uv + offset));
   }
   vec4 resolved = mix(center, edge, .65);
   #ifdef NATIVE_COVERAGE
    // At a corner the neighbours may describe a different contour. Keep the
    // correction within half a hardware coverage step to preserve narrow gaps.
    float halfStep = .5 / float(NATIVE_COVERAGE);
    float alpha = clamp(resolved.a, center.a - halfStep, center.a + halfStep);
    return vec4(resolved.rgb * (alpha / max(resolved.a, .00001)), alpha);
   #else
    return resolved;
   #endif
  }
  vec4 l = vec4(contrast(nw), contrast(ne), contrast(sw), contrast(se));
  float lo = min(luma, min(min(l.x, l.y), min(l.z, l.w)));
  float hi = max(luma, max(max(l.x, l.y), max(l.z, l.w)));
  if (hi - lo < max(.035, hi * .075)) return center;

  vec2 tangent = vec2((l.z + l.w) - (l.x + l.y), (l.y + l.w) - (l.x + l.z));
  float gradient = max(abs(tangent.x), abs(tangent.y));
  if (gradient < .15 * (hi - lo)) {
   // A narrow glint or an isolated sample has no reliable edge direction.
   return mix(center, corners, .27);
  }
  vec2 offset = .72 * pixel * tangent / gradient;
  vec4 along = .5 * (texture2D(beauty, uv - offset) + texture2D(beauty, uv + offset));
  float impulse = abs(luma - dot(l, vec4(.25))) / (hi - lo);
  return mix(mix(center, along, .62), corners, .31 * smoothstep(.22, .82, impulse));
 }

 // Resolve each surface against its own coverage. Tone mapping the mixture of an HDR
 // polish and a translucent floor would turn partial edge pixels into a bright fringe.
 vec4 displayLayer(vec4 source) {
  vec3 rgb = max(source.rgb / max(source.a, .00001), vec3(0.));
  #ifdef TONE_MAPPING
   rgb = toneMapping(rgb);
  #endif
  return vec4(linearToOutputTexel(vec4(rgb, 1.)).rgb * source.a, source.a);
 }

 void main() {
  vec4 resolved=filterProduct(uvScreen);
  // Integrate subpixels across the final display pixel. Restrict additional
  // taps to high-contrast boundaries, keeping grain in the interior intact.
  float edgeStrength=fwidth(contrast(resolved));
  if(supersample>1.025 && edgeStrength>.065) {
   vec2 da=vec2(.375,.125)*pixel*supersample;
   vec2 db=vec2(-da.y,da.x);
   vec4 box=.25*(texture2D(beauty,uvScreen+da)+texture2D(beauty,uvScreen-da)
                +texture2D(beauty,uvScreen+db)+texture2D(beauty,uvScreen-db));
   resolved=mix(resolved,box,.44);
  }
  if(contactWeight>.0 && resolved.a>.98)resolved.rgb*=ambientContact(uvScreen);
  vec4 product=displayLayer(resolved);
  if (handoff.y != 0.) {
   float u = handoff.z > 0. ? uvScreen.x : 1. - uvScreen.x;
   product *= smoothstep(-.075, .075, (u - handoff.x) * handoff.y);
  }
  gl_FragColor = product + (1. - product.a) * texture2D(ground, uvScreen);
 }`;

// The fitted ring rarely changes. Store its display colour premultiplied once and
// composite it behind the product, including where the lettering shows through.
export function assemblyAO(explosionFraction:number){
 // Fade the last bit of contact over the first 14% of separation.
 const t=Math.max(0,Math.min(1,explosionFraction/.14));
 return 1-t*t*(3-2*t);
}
export function createProductPost(renderer: THREE.WebGLRenderer, studioOnly: boolean) {
 const gl = renderer.getContext() as WebGL2RenderingContext;
 const hdr = renderer.extensions.has('EXT_color_buffer_float');
 const formats = [gl.DEPTH_COMPONENT24, hdr ? gl.RGBA16F : gl.RGBA8];
 const supported = formats.map(format =>
  Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array));
 const samples = [4,2].find(n => supported.every(counts => counts.includes(n))) ?? 0;
 const product = new THREE.WebGLRenderTarget(1, 1, {
  type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
  samples, depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType),resolveDepthBuffer:true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
 });
 const ground = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter});
 const uniforms = {
  beauty: {value: product.texture}, ground: {value: ground.texture},
  depthField:{value:product.depthTexture},projection:{value:new THREE.Vector4()},
  contactWeight:{value:0},supersample:{value:1},
  pixel: {value: new THREE.Vector2()}, handoff: {value: new THREE.Vector3()},
 };
 const material = new THREE.ShaderMaterial({
  uniforms, vertexShader: vertex, fragmentShader: fragment,
  defines:{...(samples?{NATIVE_COVERAGE:samples}:{}),...(studioOnly?{COMPACT_CONTACT:1}:{})},
  depthTest: false, depthWrite: false, blending: THREE.NoBlending,
 });
 const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
 quad.frustumCulled = false;
 const screen = new THREE.Scene();
 screen.add(quad);
 const screenCamera = new THREE.Camera();
 const lastView = new THREE.Matrix4(), lastLens = new THREE.Matrix4();
 let lastProduct = -1, lastShadow = -1, lastTint = -1, lastPower = -1;

 return {
  get samples(){return samples;},
  get scale(){return uniforms.supersample.value;},
  resize(w: number, h: number, budgetScale=1) {
   lastProduct = lastShadow = lastTint = -1;
   const budget=studioOnly?1570000:3600000;
   const scale=budgetScale<.97?1:Math.max(1,Math.min(studioOnly?1.12:1.26,Math.sqrt(budget/(w*h))));
   uniforms.supersample.value=scale;
   product.setSize(Math.round(w*scale), Math.round(h*scale));
   ground.setSize(w, h);
   uniforms.pixel.value.set(1/product.width, 1/product.height);
  },
  // Three caches refraction per camera and viewport. Allocate the texture
  // on the actual product target once before the visitor can start cycling.
  warmTransmission(scene:THREE.Scene,camera:THREE.PerspectiveCamera,layer:number){
   const mask=camera.layers.mask,old=renderer.getRenderTarget();
   try{
    camera.layers.set(layer);
    renderer.setRenderTarget(product);renderer.clear();renderer.render(scene,camera);
   }finally{camera.layers.mask=mask;renderer.setRenderTarget(old);}
  },
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, tint: number, power: number, productLayer: number,
   revision: number, shadowRevision: number, edge = 0, side = 0, direction = 0, contact = 1, useShadow = true) {
   const viewChanged = lastProduct < 0 || !camera.matrixWorld.equals(lastView) || !camera.projectionMatrix.equals(lastLens);
   const groundChanged = viewChanged || tint !== lastTint || power !== lastPower;
   const productChanged = viewChanged || revision !== lastProduct || contact!==uniforms.contactWeight.value;
   uniforms.contactWeight.value=contact;
   uniforms.projection.value.set(camera.near*camera.far,camera.far,camera.far-camera.near,2/camera.projectionMatrix.elements[5]);
   const wipe = uniforms.handoff.value;
   if (!groundChanged && !productChanged && edge === wipe.x && side === wipe.y && direction === wipe.z) return;
   wipe.set(edge, side, direction);
   const mask = camera.layers.mask;
   try {
    if (productChanged) {
     renderer.shadowMap.needsUpdate = !studioOnly && useShadow && (shadowRevision !== lastShadow || lastProduct < 0);
     camera.layers.set(productLayer);
     renderer.setRenderTarget(product);
     renderer.clear(true, true, false);
     renderer.render(scene, camera);
     lastShadow = shadowRevision;
    }
    if (groundChanged) {
     camera.layers.set(0);
     renderer.setRenderTarget(ground);
     renderer.clear(true, true, false);
     renderer.render(scene, camera);
    }
    renderer.setRenderTarget(null);
    renderer.render(screen, screenCamera);
    lastProduct = revision; lastTint = tint; lastPower = power;
    lastView.copy(camera.matrixWorld); lastLens.copy(camera.projectionMatrix);
   } finally {
    camera.layers.mask = mask;
    renderer.setRenderTarget(null);
   }
  },
  dispose() {
   ground.dispose(); product.dispose(); material.dispose(); quad.geometry.dispose();
  },
 };
}
