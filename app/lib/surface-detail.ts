// Positions are expressed in the assembled stock, so a chart seam or a folded pose cannot turn the grain.
export const surfaceHeader = `
varying vec3 vStock;
uniform sampler2D finishCurvature;
uniform sampler2D timberNormal;
uniform vec3 finishTint;
uniform float grainMix, volumeStyle, curvatureStrength;
uniform sampler2D surfaceSignal;
uniform vec4 surfaceResponse,surfaceLayer;
uniform float occlusionWeight,lightShape;
uniform vec3 viewAnchor,stageGel;
float hashStock(vec3 p) {
 p=fract(p*.1031); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z);
}
float stockNoise(vec3 p) {
 vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(mix(hashStock(i),hashStock(i+vec3(1,0,0)),f.x),
                mix(hashStock(i+vec3(0,1,0)),hashStock(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hashStock(i+vec3(0,0,1)),hashStock(i+vec3(1,0,1)),f.x),
                mix(hashStock(i+vec3(0,1,1)),hashStock(i+vec3(1,1,1)),f.x),f.y),f.z);
}
vec3 microNormal(vec3 surf,vec3 n,vec2 slope) {
 vec3 dpdx=dFdx(surf),dpdy=dFdy(surf),sx=dFdx(vStock),sy=dFdy(vStock);
 float scale=sqrt((dot(dpdx,dpdx)+dot(dpdy,dpdy))/max(dot(sx,sx)+dot(sy,sy),1.e-12));
 vec3 r1=cross(dpdy,n),r2=cross(n,dpdx);float determinant=dot(dpdx,r1);
 vec3 gradient=scale*(slope.x*r1+slope.y*r2);
 return normalize(n-clamp(sign(determinant)/max(abs(determinant),1.e-10)*gradient,vec3(-.25),vec3(.25)));
}
`;

