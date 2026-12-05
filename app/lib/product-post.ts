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
   if (variation < .017 && coverageChange < .001 && (center.a == 0. || center.a >= .999)) return center;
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
   return mix(center, corners, .58);
  }
  vec2 offset = .72 * pixel * tangent / gradient;
  vec4 along = .5 * (texture2D(beauty, uv - offset) + texture2D(beauty, uv + offset));
  float impulse = abs(luma - dot(l, vec4(.25))) / (hi - lo);
  return mix(mix(center, along, .78), corners, .48 * smoothstep(.22, .82, impulse));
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
  vec4 product = displayLayer(filterProduct(uvScreen));
  if (handoff.y != 0.) {
   float u = handoff.z > 0. ? uvScreen.x : 1. - uvScreen.x;
   product *= smoothstep(-.075, .075, (u - handoff.x) * handoff.y);
  }
  gl_FragColor = product + (1. - product.a) * texture2D(ground, uvScreen);
 }`;

// The fitted ring rarely changes. Store its display colour premultiplied once and
// composite it behind the product, including where the lettering shows through.
export function createProductPost(renderer: THREE.WebGLRenderer, studioOnly: boolean) {
 const gl = renderer.getContext() as WebGL2RenderingContext;
 const hdr = renderer.extensions.has('EXT_color_buffer_float');
 const formats = [gl.DEPTH_COMPONENT24, hdr ? gl.RGBA16F : gl.RGBA8];
 const supported = formats.map(format =>
  Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array));
 const samples = [4, 2].find(n => supported.every(counts => counts.includes(n))) ?? 0;
 const product = new THREE.WebGLRenderTarget(1, 1, {
  type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
  samples, resolveDepthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
 });
 const ground = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter});
 const uniforms = {
  beauty: {value: product.texture}, ground: {value: ground.texture},
  pixel: {value: new THREE.Vector2()}, handoff: {value: new THREE.Vector3()},
 };
 const material = new THREE.ShaderMaterial({
  uniforms, vertexShader: vertex, fragmentShader: fragment,
  defines: samples ? {NATIVE_COVERAGE: samples} : {},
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
  resize(w: number, h: number) {
   lastProduct = lastShadow = lastTint = -1;
   product.setSize(w, h);
   ground.setSize(w, h);
   uniforms.pixel.value.set(1 / w, 1 / h);
  },
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, tint: number, power: number, productLayer: number,
   revision: number, shadowRevision: number, edge = 0, side = 0, direction = 0) {
   const viewChanged = lastProduct < 0 || !camera.matrixWorld.equals(lastView) || !camera.projectionMatrix.equals(lastLens);
   const groundChanged = viewChanged || tint !== lastTint || power !== lastPower;
   const productChanged = viewChanged || revision !== lastProduct;
   const wipe = uniforms.handoff.value;
   if (!groundChanged && !productChanged && edge === wipe.x && side === wipe.y && direction === wipe.z) return;
   wipe.set(edge, side, direction);
   const mask = camera.layers.mask;
   try {
    if (productChanged) {
     renderer.shadowMap.needsUpdate = !studioOnly && (shadowRevision !== lastShadow || lastProduct < 0);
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
