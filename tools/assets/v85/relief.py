"""Generate periodic scalar fields for the shader, in the order of RELIEF in relief.ts.
The resource is raw linear UNORM8 data. There is no colour profile or JPEG quantization."""
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
import gzip

root=Path(__file__).resolve().parents[3]/'public'/'finishes'/'v85'
root.mkdir(parents=True,exist_ok=True)
rng=np.random.default_rng(86432)
out=bytearray()
tau=2*np.pi
def field(n):
 global N,x,y
 N=n
 y,x=(np.indices((N,N))+.5)/N
def noise(n,m=None):
 if m is None:m=n
 a=map_coordinates(rng.normal(size=(m,n)),[y*m,x*n],order=3,mode='grid-wrap')
 return (a-a.mean())/a.std()
def store(a,strength=0.2,blur=.53):
 a=gaussian_filter(a,blur,mode='wrap')
 a=(a-a.mean())/a.std()*strength+.5
 out.extend(np.uint8(np.clip(a*255+.5,0,255)).tobytes())
def tri(q):
 return np.abs(2*(q%1)-1)
field(256)
# Continuous brush and glass bead.
store(noise(3,189)+.42*noise(13,100)+.45*noise(4,38)+.18*noise(1,11),.19)
store(.55*noise(63)+noise(198)+.35*noise(9),.164)
# Tumbled, intersecting marks. Random periodic segments with tapered ends.
scratches=np.zeros_like(x)
for j in range(2200):
 a=float(rng.random()*tau)
 length=int(rng.uniform(2,9));xx,yy=rng.integers(0,N,2)
 t=np.linspace(-length,length,length*4+1)
 u=(xx+t*np.cos(a)).round().astype(int)%N
 v=(yy+t*np.sin(a)).round().astype(int)%N
 np.maximum.at(scratches,(v,u),rng.uniform(.22,1)*(1-(t/length)**2))
store(.18*noise(19)+.25*noise(78)+.41*noise(201)+.55*scratches,.158)
# A twill with two warp picks over two weft picks. Alternating fibre bundles.
u,v=x*12,y*12
warp=(np.floor(u)-np.floor(v))%4<2
s=np.where(warp,u,v);t=np.where(warp,v,u)
q=np.where(warp,.61,-.58)*(.9+.13*np.sin(2*tau*t))
store(q+.82*np.sin(np.pi*(s%1))**.45+.112*np.cos(8*tau*s)+.06*noise(188),.262,.44)
# Fine parallel machining with slow drift and a fine satin finish.
store(.65*np.cos(2*tau*(y*51+.08*noise(4,2))) + .38*noise(7,128),.11)
# Aligned pores following the length of the grain.
phase=y+.024*noise(2,3)+.0045*noise(5,14)
raw=noise(12,135)
pore=map_coordinates(raw,[(phase*N-.5)%N,x*N-.5],mode='grid-wrap')
store(.32*noise(3,43)+.24*np.cos(tau*phase*31)-np.clip(-pore-.40,0,2.1)+.19*noise(10,156),.176)
# Fine satin, coarse directional brushing and optically polished grain.
store(.88*noise(5,176)+.29*noise(7,72),.14)
store(noise(7,79)+.5*noise(5,23)+.48*noise(3,202),.194)
store(noise(150)*.7+noise(24)*.4+.2*noise(6),.155)
# Crystal patches.
sites=rng.random((178,2))
d,idx=cKDTree(sites,boxsize=1).query(np.stack((x,y),axis=2))
store(rng.normal(size=len(sites))[idx]+.14*noise(70),.197)
field(512)
# Folded alloys. The two bands have different gloss and reflectance.
def bands(q):
 return np.tanh(np.sin(q*tau)*2.1)+.58*(1-tri(2*q+.12))**5+.14*np.sin(2*tau*q)+.045*noise(120)
w=y*16+1.6*noise(3,4)+.48*noise(6,7)+.157*noise(12,14)+.058*noise(26,22)
store(bands(w),.236)
r=y+.033*noise(2,3)+.012*noise(6,8)
w=11*r+3.3*np.cos(r*tau)+1.74*noise(4,5)+.47*noise(11,14)+.095*noise(28,32)
store(bands(w),.24)
sites=rng.random((14,2))
d,_=cKDTree(sites,boxsize=1).query(np.stack(((x+.019*noise(5))%1,(y+.018*noise(4))%1),axis=2),k=3)
w=-np.log(np.exp(-d*42).sum(axis=2))/42
store(bands(gaussian_filter(w,1.9,mode='wrap')*24+.165*noise(5)),.248)
q=x*5+noise(4,5)*.043
store(bands(14*y+1.15*np.sin(tau*q)+.25*np.sin(tau*q*2)+.55*noise(4,3)+.06*noise(30)),.228)
# Veined resin, volume inclusions.
marble=noise(3)+.34*noise(7)+.145*noise(14)+.066*noise(26)+.03*noise(45)+.015*noise(97)
store(.33*marble+.63*np.exp(-abs(marble)*9)+.25*np.exp(-abs(marble-.34)*19),.19)
(root/'relief.bin').write_bytes(gzip.compress(out,compresslevel=9,mtime=0))
print(len(out),'raw /',(root/'relief.bin').stat().st_size,'packed bytes')
