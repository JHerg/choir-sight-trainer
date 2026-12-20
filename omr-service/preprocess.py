"""Straighten linked choir staves before handing a photograph to Audiveris.

Estimate the local five-line pattern in the middle of the page, then track its
phase horizontally. The left connector, not the vertical distance between
staves, determines which rows sound together. Uncertain layouts pass through.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

def candidates(profile):
    found = []
    # Matched filter: five dark rules separated by four lighter gaps.
    for step in np.arange(3.5, 16.1, .25):
        radius = int(np.ceil(2.4 * step))
        y = np.arange(-radius, radius+1)
        mask = np.cos(2*np.pi*y/step)
        mask -= mask.mean()
        strength = np.convolve(profile, mask, mode="same")/np.abs(mask).sum()
        strength[:radius] = strength[-radius:] = 0
        for pos in np.where((strength>6) & (strength>=np.roll(strength,1)) & (strength>np.roll(strength,-1)))[0]:
            found.append((strength[pos],pos,step))
    lines = []
    for score,y,d in sorted(found, reverse=True):
        if all(abs(y-pos)>max(d,space)*4.5 for pos,space,_ in lines):
            lines.append((y,d,score))
    return sorted(lines)

def trace(ink):
    height,width=ink.shape
    x0=int(.45*width)
    half=max(10,width//32)
    rows=candidates(ink[:,x0-half:x0+half].mean(1))
    if not rows: return
    spacing=np.median([d for y,d,s in rows])
    rows=[(y,d) for y,d,s in rows if s>12 and .79*spacing<=d<=1.23*spacing]
    if len(rows)<2: return
    centers,steps=np.array(rows).T
    stride=int(3*spacing)
    xs=np.arange(x0%stride,width,stride)
    positions=np.empty((len(rows),len(xs)))
    offsets=np.arange(-int(2.4*spacing),int(2.4*spacing)+1)
    filters=np.exp(2j*np.pi*offsets/steps[:,None])
    filters-=filters.mean(1)[:,None]
    def phase(x,ys):
        profile=ink[:,max(0,x-stride):x+stride].mean(1)
        band=profile[np.clip(ys.round().astype(int)[:,None]+offsets,0,height-1)]
        values=np.mean(band*filters,axis=1)
        return np.angle(values)*steps/(2*np.pi)+ys.round()-ys, np.abs(values)
    start=np.searchsorted(xs,x0)
    for direction in [-1,1]:
        prev=centers
        for i in range(start,len(xs) if direction>0 else -1,direction):
            shift,strength=phase(xs[i],prev)
            shift=np.where(strength>5,shift,0)
            smoothed=np.median(np.lib.stride_tricks.sliding_window_view(np.pad(shift,1,'edge'),3),axis=1)
            prev=prev+.65*shift+.35*smoothed
            positions[:,i]=prev
    return xs,positions,steps

def preprocess(image):
    """Return a grayscale page and, only for linked systems, (staves, systems)."""
    if min(image.size)<128:
        return image, None
    image=image.convert('L')
    layout=trace(255.-np.asarray(image))
    if layout is None: return image, None
    xs,ys,steps=layout
    mid=np.median(ys,axis=1).round().astype(int)
    step=float(np.median(steps))
    factor=max(1,min(4,int(17/step),3900//max(image.size)))
    if np.min(np.diff(ys, axis=0)) < 4*step:
        return image, None
    paper=np.asarray(image.filter(ImageFilter.GaussianBlur(2*step)),dtype=float)
    corrected=Image.fromarray(np.clip(255-(paper-np.asarray(image))*1.2,0,255).astype('uint8'))
    w,h=image.size
    xs=np.r_[0,xs,w]
    ys=np.pad(ys,((0,0),(1,1)),'edge')
    ys=np.vstack([np.zeros(len(xs)),ys,np.full(len(xs),h)])
    mid=np.r_[0,mid,h]
    mesh=[]
    for i,(l,r) in enumerate(zip(xs,xs[1:])):
        for j,(top,bottom) in enumerate(zip(mid,mid[1:])):
            quad=(l,ys[j,i],l,ys[j+1,i],r,ys[j+1,i+1],r,ys[j,i+1])
            mesh.append(((l*factor,top*factor,r*factor,bottom*factor),quad))
    result=corrected.transform((w*factor,h*factor),Image.Transform.MESH,mesh,Image.Resampling.BICUBIC)
    centers=mid[1:-1]*factor
    steps=steps*factor
    systems=linked_systems(result,centers,steps)
    if not systems:
        return image, None
    layout = (len(systems[0][1]),len(systems))
    if step >= 11 and np.max(np.ptp(ys,axis=1))<step*.5:
        return image, layout
    return align(result,centers,steps,systems), layout

def linked_systems(image,centers,steps):
    w,h=image.size
    ink=255-np.asarray(image)
    points=[]
    for y,d in zip(centers,steps):
        t=int(d*1.8)
        strengths=np.quantile(ink[y-t:y+t],.1,axis=0)
        left=np.argmax(strengths[:w//5])
        right=w*4//5+np.argmax(strengths[w*4//5:])
        if min(strengths[left],strengths[right]) < 40:
            return []
        # A thick choir bracket often sits one space outside the first bar.
        # Only move to the inner line if it is visible across the system.
        inner=strengths[left+round(.8*d):left+round(1.6*d)]
        points.append((left,right,bool(inner.max()>35)))

    starts=[0]
    for j in range(1,len(points)):
        a,b=points[j-1][0],points[j][0]
        d=steps[j]
        rows=np.arange(centers[j-1]+round(2.7*steps[j-1]),centers[j]-round(2.7*d))
        if not len(rows) or abs(a-b)>d:
            starts.append(j)
            continue
        x=np.linspace(a,b,len(rows)).round().astype(int)
        radius=round(.4*d)
        strip=ink[rows[:,None],np.clip(x[:,None]+np.arange(-radius,radius+1),0,w-1)]
        if np.percentile(strip.max(axis=1),10)<65:
            starts.append(j)
    starts.append(len(points))
    sizes=np.diff(starts)
    if min(sizes)<2 or min(sizes)!=max(sizes):
        return []
    systems=[]
    for start,end in zip(starts,starts[1:]):
        if centers[start]<4*steps[start] or centers[end-1]+4*steps[end-1]>=h:
            return []
        group=points[start:end]
        systems.append((start,[(a,b) for a,b,_ in group],sum(c for _,_,c in group)>len(group)/2))
    return systems


def align(image,centers,steps,systems):
    """Map the sloping outer margins of each system to parallel verticals."""
    w=image.width
    out=image.copy()
    for start,group,bracket in systems:
        end=start+len(group)
        l,r=np.median(group,axis=0)
        first,last=centers[start],centers[end-1]
        top,bottom=first-4*steps[start],last+4*steps[end-1]
        a,b=group[0]
        c,d=group[-1]
        def x(u,y):
            t=(y-first)/(last-first)
            return (a+(b-a)*(u-l)/(r-l))*(1-t)+(c+(d-c)*(u-l)/(r-l))*t
        top,bottom=int(top),int(bottom)
        quad=(x(0,top),top,x(0,bottom),bottom,x(w,bottom),bottom,x(w,top),top)
        strip=image.transform((w,bottom-top),Image.Transform.QUAD,quad,Image.Resampling.BICUBIC,fillcolor=255)
        grey=255.-np.asarray(strip)
        for pos,space in zip(centers[start:end],steps[start:end]):
            i=int(pos-top)
            # Reduce ink common to the whole staff before reinforcing its
            # five rules. Retain the local ink of note heads, stems and beams.
            radius=round(2.6*space)
            band=grey[i-radius:i+radius+1]
            profile=np.median(band[:,int(l):int(r)],axis=1)
            band[:]=np.clip((band-profile[:,None]*.60)*1.15,0,255)
        strip=Image.fromarray(np.uint8(255-grey))
        out.paste(strip,(0,top))
        draw=ImageDraw.Draw(out)
        if bracket:
            l+=round(1.15*steps[start])
        draw.rectangle((max(0,l-2*steps[start]),top,l+3,bottom),fill=255)
        draw.line((l,first-steps[start]*2,l,last+steps[end-1]*2),fill=0,width=3)
        for pos,space in zip(centers[start:end],steps[start:end]):
            for n in range(-2,3):
                draw.line((l,pos+1+n*space,r,pos+1+n*space),fill=52,width=2)
    return out
