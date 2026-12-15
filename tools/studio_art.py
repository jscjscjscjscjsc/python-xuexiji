"""Offline procedural artwork for the studio. Run from project root."""
import numpy as np
import cv2
from PIL import Image
from pathlib import Path
out=Path('static/img/studio')
out.mkdir(exist_ok=True)
rng=np.random.default_rng(93)
def init(w,h):
    global W,H,x,y,img
    W,H=w,h
    y,x=np.mgrid[0:h,0:w].astype('float32')
    img=np.zeros((h,w,3),np.float32)
def tint(f,c):
    img[:]+=np.float32(f)[:,:,None]*np.float32(c)
def noise(n):
    return cv2.resize(rng.standard_normal((n,int(n*W/H))).astype('f'),(W,H),interpolation=cv2.INTER_CUBIC)
def stars(count):
    for _ in range(count):
        i,j=rng.integers([W,H])
        b=12+rng.random()**4*218
        cv2.circle(img,(i,j),int(rng.random()**19*2),tuple(b*np.array([.8,.9,1.])), -1)
    img[:]+=cv2.GaussianBlur(img,(0,0),2)*1.5
def save(name):
    Image.fromarray(img.clip(0,255).astype('uint8')).save(out/(name+'.webp'),quality=94)
init(2400,1150)
stars(3400)
tint(1+0*x,(4,8,19))
f=sum(noise(2**k)*.71**(k-2) for k in range(2,10))
a=x/W
b=y/H
d=b-(.76+.62*(a-.72)**2)
hot=np.exp(-((a-.69)/.25)**2)
tint(np.exp(-((b-.45)/.55)**2)*hot,(11,31,73))
tint(np.exp(-((b+.8*a-1.04+.03*f)/.24)**2)*np.maximum(.1,f+1)*(.18+hot),(10,19,46))
tint(np.exp(-abs(d)*12)*(.14+hot),(25,85,184))
tint(np.exp(-abs(d)*53)*(.25+hot),(64,140,235))
mask=d>0
img[mask]=[4,9,20]
land=sum(noise(2**k)*.78**(k-3) for k in range(3,11))
land=cv2.remap(land,x,np.float32(np.sqrt(abs(d))*1800),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT)
tint(mask*np.exp(-abs(d)*23)*(.3+hot)*np.maximum(.04,1+land*.43),(24,71,142))
tint(np.exp(-abs(d)*480)*(.35+hot),(123,210,255))
tint(np.exp(-((a-.636)**2*370+abs(d)*78)),(220,215,165))
img[:]*=(.28+.72*np.clip(a*2,0,1))[:,:,None]
save('dawn')
for name in ['mind','orbit','wave']:
    init(960,520)
    stars(560)
    u=x-662;v=y-243
    r=np.hypot(u,v)
    if name=='orbit':
        z=np.sqrt(np.maximum(0,185**2-r**2))
        h=(v+u*.23+z*.32)*.88
        cloud=noise(24)+noise(78)*.35
        band=np.interp(h+cloud*2,np.arange(-300,301),rng.normal(0,.08,601))
        light=np.maximum(0,(-u*.88-v*.46+z*.13)/185)
        tint(np.exp(-abs(r-185)/60),(128,52,18))
        img[r<185]=[22,13,19]
        tint((r<185)*light**.65*(.86+band+.09*np.sin(h/11)+cloud*.05),(255,161,81))
        tint((r<185)*np.exp(-abs(r-185)*.15)*light,(255,219,174))
        t=np.hypot(u*.94-v*.34,(v*.94+u*.34)*4.8)
        rings=np.interp(t,np.arange(600),rng.random(600))
        tint(((v*.94+u*.34>0)|(r>185))*(t>235)*(t<380)*((t<321)|(t>332))*(.34+rings*.6),(248,181,119))
    else:
        col=(42,166,255) if name=='mind' else (159,87,255)
        tint(np.exp(-(r/265)**2)*.55,col)
        layer=img*0
        if name=='mind':
            pts=rng.normal(size=(125,3))
            pts/=np.linalg.norm(pts,axis=1,keepdims=True)
            xy=np.int32(pts[:,:2]*191+[632,242])
            for i,p in enumerate(pts):
                for j in np.argsort(np.linalg.norm(pts-p,axis=1))[1:6]:
                    cv2.line(layer,xy[i],xy[j],tuple(float(k)*(.48+.34*p[2]) for k in col),1)
                cv2.circle(layer,xy[i],int(4+p[2]*2),(155.,225.,255.),-1)
        else:
            for i in range(96):
                t=np.linspace(-6,6,600)
                p=np.array([640+86*t+45*np.sin(t+i*.04),258+np.sin(t+i*.029)*145+np.cos(t*2-i*.023)*59-t*17]).T
                cv2.polylines(layer,[np.int32(p)],False,(175.,126.,255.),1)
        img[:]+=layer+cv2.GaussianBlur(layer,(0,0),5)*1.45+cv2.GaussianBlur(layer,(0,0),19)
    tint(1+0*x,(6,11,25))
    save(name)
