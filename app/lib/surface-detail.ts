// Positions are expressed in the assembled stock, so a chart seam or a folded pose cannot turn the grain.
export const surfaceHeader = `
varying vec3 vStock;
uniform sampler2D finishCurvature;
uniform sampler2D timberNormal;
uniform vec3 finishTint;
uniform float microKind, microStrength, microSeed, grainMix, volumeStyle, curvatureStrength;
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
// Differentiate the smooth noise interpolation in stock space. Pixel footprints attenuate
// unresolved frequencies without taking hardware derivatives of a filtered height.
vec2 filteredSlope(vec3 p) {
 vec3 dx=dFdx(p),dy=dFdy(p),foot=abs(dx)+abs(dy);
 float band=1.-smoothstep(.38,1.55,max(max(foot.x,foot.y),foot.z));
 vec3 i=floor(p),f=fract(p),w=f*f*(3.-2.*f);
 float a=hashStock(i),b=hashStock(i+vec3(1,0,0)),c=hashStock(i+vec3(0,1,0)),d=hashStock(i+vec3(1,1,0));
 float e=hashStock(i+vec3(0,0,1)),g=hashStock(i+vec3(1,0,1)),h=hashStock(i+vec3(0,1,1)),j=hashStock(i+vec3(1));
 vec3 grad=vec3(mix(mix(b-a,d-c,w.y),mix(g-e,j-h,w.y),w.z),
                mix(mix(c-a,d-b,w.x),mix(h-e,j-g,w.x),w.z),
                mix(mix(e-a,g-b,w.x),mix(h-c,j-d,w.x),w.y))*(6.*f*(1.-f));
 return vec2(dot(grad,dx),dot(grad,dy))*band;
}
vec2 microSlope(vec3 p,float polish) {
 p.x+=microSeed;
 vec2 lathe=filteredSlope(vec3(p.x*.70,p.y*16.+p.z*6.2,p.z*4.-p.y*2.7));
 vec2 slope;
 if(microKind<.5)slope=.66*lathe+.34*filteredSlope(vec3(p.x*.24,p.y*5.4+p.z*2.,p.z*1.6));
 else if(microKind<1.5)slope=filteredSlope(p*8.6)+.40*filteredSlope(p*19.2);
 else if(microKind<2.5)slope=.42*lathe+.58*filteredSlope(vec3(p.x*11.+p.y*8.,p.y*.94,p.z*4.3));
 else if(microKind<3.5)slope=.65*filteredSlope(vec3(p.x*1.7,p.y*13.+p.z*3.,p.z*4.1))+.23*lathe;
 else slope=.34*(filteredSlope(p*8.6)+.40*filteredSlope(p*19.2))+.15*filteredSlope(vec3(p.x*.24,p.y*5.4+p.z*2.,p.z*1.6));
 return mix(slope*microStrength,lathe*.0023,polish);
}
vec3 microNormal(vec3 surf,vec3 n,vec2 slope) {
 vec3 dpdx=dFdx(surf),dpdy=dFdy(surf),sx=dFdx(vStock),sy=dFdy(vStock);
 float scale=sqrt((dot(dpdx,dpdx)+dot(dpdy,dpdy))/max(dot(sx,sx)+dot(sy,sy),1.e-12));
 vec3 r1=cross(dpdy,n),r2=cross(n,dpdx);float determinant=dot(dpdx,r1);
 vec3 gradient=scale*(slope.x*r1+slope.y*r2);
 return normalize(n-clamp(sign(determinant)/max(abs(determinant),1.e-10)*gradient,vec3(-.25),vec3(.25)));
}
`;

export const microFinishes = {
 HYPER:{blade:[0,0,1,1,0,0],handle:[1,4,0,1,1,2],metals:[0,4,1,0,1,2]},
 VERTEX:{blade:[4,0,1,0,0,1],handle:[4,1,0,0,1,2],metals:[0,4,0,1,0,1]},
 EDGE:{blade:[0,1,1,1,0,0],handle:[1,1,0,1,2,4],metals:[0,0,1,1,2,4]},
 TRIS:{blade:[0,0,0,4,1,0],handle:[3,3,3,3,3,3],metals:[4,0,4,2,4,0]},
 QUAD:{blade:[0,0,4,0,1,1],handle:[3,3,3,3,3,3],metals:[0,4,0,0,1,4]},
} as const;
