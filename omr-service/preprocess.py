"""Straighten linked choir staves before handing a photograph to Audiveris.

Estimate the local five-line pattern in the middle of the page, then track its
phase horizontally. The left connector, not the vertical distance between
staves, determines which rows sound together. Uncertain layouts pass through.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def remove_highlighter(image):
    """Pillow HSV channels are in [0,255]. Keep the dark ink, even under a marker."""
    if image.mode in ("L", "1"):
        return image
    rgb = image.convert("RGB")
    hue, saturation, value = np.asarray(rgb.convert("HSV")).transpose(2, 0, 1)
    warm = (hue >= 6) & (hue <= 96)
    pink = (hue >= 205) | (hue <= 5)
    marker = (warm | pink) & (saturation >= 72) & (value >= 145)
    # On a downsampled photograph a one-pixel stem blends with the marker.
    # Preserve pixels significantly darker than the local paper.
    if min(image.size) >= 128 and max(image.size) < 640:
        local = Image.fromarray(value).filter(ImageFilter.GaussianBlur(2)).filter(ImageFilter.MaxFilter(13))
        marker &= value >= np.asarray(local)*.88
    elif min(image.size) >= 128 and marker.any():
        # Where dark ink shows through translucent colour, protect the
        # local brightness drop even if the absolute HSV value is high.
        background = Image.fromarray(value).filter(ImageFilter.GaussianBlur(5))
        marker &= value >= np.asarray(background)*.80
    if not marker.any():
        return image
    rgb.paste((255, 255, 255), mask=Image.fromarray(marker))
    return rgb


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

def trace(ink, position=.45):
    height,width=ink.shape
    x0=int(position*width)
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

def preprocess(image, marked=False):
    """Return a grayscale page and, only for linked systems, (staves, systems)."""
    if min(image.size)<128:
        return image, None
    image=image.convert('L')
    # A phone messenger may have downsampled the page below Audiveris'
    # minimum interline. Estimate the geometry on the enlarged print.
    small = max(image.size) < 640
    if small:
        scale = max(2, min(6, round(2560 / max(image.size))))
        image = image.resize((image.width*scale,image.height*scale), Image.Resampling.BICUBIC)
    ink = 255.-np.asarray(image)
    # A vertical sample through dense lyrics can lock onto the spacing
    # between text lines. Require linked staves before accepting a trace.
    for position in (.45, .40, .55):
        layout = trace(ink, position)
        if layout is not None:
            result, systems = rectify(image, layout, marked, small)
            if systems:
                return result, systems
    if max(image.size)<1600 and min(image.size)>=480:
        scale = 2400/max(image.size)
        image = image.resize(tuple(round(x*scale) for x in image.size), Image.Resampling.LANCZOS)
    return image, None


def rectify(image, layout, marked, small):
    xs,ys,steps=layout
    mid=np.median(ys,axis=1).round().astype(int)
    step=float(np.median(steps))
    factor=max(1,min(4,round(17/step),3900//max(image.size)))
    if np.min(np.diff(ys, axis=0)) < 4*step:
        return image, None
    paper=np.asarray(image.filter(ImageFilter.GaussianBlur(2*step)),dtype=float)
    ink=paper-np.asarray(image)
    # Suppress the faint halo at the edge of a whitened marker stroke.
    contrast=(ink-8)*1.5 if marked and not small else ink*1.2
    corrected=Image.fromarray(np.clip(255-contrast,0,255).astype('uint8'))
    w,h=image.size
    xs=np.r_[0,xs,w]
    ys=np.pad(ys,((0,0),(1,1)),'edge')
    ys=np.vstack([np.zeros(len(xs)),ys,np.full(len(xs),h)])
    mid=np.r_[0,mid,h]
    mesh=[]
    for i,(l,r) in enumerate(zip(xs,xs[1:])):
        if l == r: continue
        for j,(top,bottom) in enumerate(zip(mid,mid[1:])):
            quad=(l,ys[j,i],l,ys[j+1,i],r,ys[j+1,i+1],r,ys[j,i+1])
            mesh.append(((l*factor,top*factor,r*factor,bottom*factor),quad))
    result=corrected.transform((w*factor,h*factor),Image.Transform.MESH,mesh,Image.Resampling.BICUBIC)
    centers=mid[1:-1]*factor
    steps=steps*factor
    systems=linked_systems(result,centers,steps,small)
    if not systems:
        return image, None
    layout = (len(systems[0][1]),len(systems))
    if layout[0] != 2 and not small and step >= 11 and np.max(np.ptp(ys,axis=1))<step*.5:
        return image, layout
    return align(result,centers,steps,systems,small), layout

def linked_systems(image,centers,steps,small=False):
    w,h=image.size
    ink=255-np.asarray(image)
    points=[]
    for y,d in zip(centers,steps):
        t=int(d*1.8)
        strengths=np.quantile(ink[y-t:y+t],.1,axis=0)
        left=np.argmax(strengths[:w//5])
        # A page edge beyond the end of the staff may be darker than the
        # final barline. Require visible horizontal rules to its left.
        horizontal=ink[y-t:y+t].mean(0)
        reach=max(1,round(3*d))
        prior=np.convolve(horizontal,np.ones(reach)/reach,mode='full')[:w]
        candidates=strengths[w*4//5:] * (np.roll(prior,round(d/2))[w*4//5:]>12)
        right=w*4//5+np.argmax(candidates)
        # A nearby stem or a dark table edge can look like a stronger
        # vertical rule. Cross-check against the end of the horizontal staff.
        gap = round(d)
        runs = np.convolve(horizontal, np.ones(gap)/gap, mode="valid")
        blank = np.flatnonzero(runs[w*4//5:] < 5)
        if small and (not len(blank) or strengths[left]<25):
            return []
        if len(blank) and (small or abs(w*4//5+blank[0]-right)>d):
            edge = w*4//5+blank[0]
            right = edge-gap+np.argmax(horizontal[edge-gap:edge+1])
        # A confirmed trail of blank paper permits a fainter closing line.
        right_min = 10 if len(blank) and abs(w*4//5+blank[0]-right)<=d else 20
        if not small and (strengths[left]<20 or strengths[right]<right_min):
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
        if not len(rows) or abs(a-b)>2*d:
            starts.append(j)
            continue
        x=np.linspace(a,b,len(rows)).round().astype(int)
        radius=round(.4*d)
        strip=ink[rows[:,None],np.clip(x[:,None]+np.arange(-radius,radius+1),0,w-1)]
        if np.percentile(strip.max(axis=1),10)<(50 if small else 65):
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


def straighten_rules(strip, center, space, left, right):
    """Correct perspective where a close-up staff fans out towards the edge."""
    radius = round(3 * space)
    if center < radius or center + radius >= strip.height:
        return strip
    band = 255 - np.asarray(strip)[center-radius:center+radius]
    target = np.rint(space*np.arange(-2, 3)).astype(int) + 1
    reach = round(5 * space)
    xs = np.linspace(int(left), int(right), max(3, round((right-left)/(2*reach)) + 1), dtype=int)
    offsets = np.arange(-round(.48*space), round(.48*space)+1)
    shifts = []
    for x in xs:
        # A median across several note widths ignores heads, stems and dots.
        profile = np.median(band[:, max(0,x-reach):x+reach], axis=1)
        peaks = profile[radius + target[:,None] + offsets]
        shifts.append(np.where(peaks.max(1)>20, offsets[peaks.argmax(1)], 0))
    shifts = np.array(shifts)
    if np.max(np.abs(shifts)) < .18 * space:
        return strip
    mesh = []
    ys = np.r_[0, target + center, strip.height]
    for i, (l, r) in enumerate(zip(xs, xs[1:])):
        a = ys + np.r_[0, shifts[i], 0]
        b = ys + np.r_[0, shifts[i+1], 0]
        for j, (top, bottom) in enumerate(zip(ys, ys[1:])):
            quad = (l,a[j],l,a[j+1],r,b[j+1],r,b[j])
            mesh.append(((l,top,r,bottom),quad))
    result = strip.copy()
    result.paste(strip.transform(strip.size, Image.Transform.MESH, mesh, Image.Resampling.BICUBIC)
                 .crop((xs[0],0,xs[-1],strip.height)), (xs[0],0))
    return result


def bar_peaks(ink, center, space):
    # A thin bar crosses all four gaps, with no ledger, stem or head nearby.
    gaps = center + np.rint(space*np.array([-1.5,-.5,.5,1.5])).astype(int)
    area = ink[gaps]
    side = round(.67*space)
    contrast = area - .5*(np.roll(area,side,axis=1)+np.roll(area,-side,axis=1))
    above = ink[center-round(3*space):center-round(2.4*space)]
    below = ink[center+round(2.4*space):center+round(3*space)]
    outside = np.vstack((above,below)).mean(0)
    high = ink[center-round(2.3*space):center+round(2.3*space)].max(0)
    nearby = np.lib.stride_tricks.sliding_window_view(np.pad(high,side),side*2+1).max(1)
    return np.where(nearby>215, -255, contrast.mean(0)-.4*contrast.std(0)-outside)


def bar_positions(out, centers, steps, left, right):
    top,bottom = centers
    d = round(np.mean(steps))
    margin = 3*d+4
    ink = 255.-np.asarray(out.crop((0,top-margin,out.width,bottom+margin)))
    a,b = [bar_peaks(ink,y-top+margin,r) for y,r in zip(centers,steps)]
    radius = round(d*.32)
    peaks = np.lib.stride_tricks.sliding_window_view(np.pad(b,radius),2*radius+1).max(1)
    # A marker can hide a lower bar entirely. Only infer it across an
    # otherwise empty gap in that staff when the upper bar is very clear.
    bars = [int(left)]
    for x in np.where((a>20) & (a==np.lib.stride_tricks.sliding_window_view(np.pad(a,d),2*d+1).max(1)))[0]:
        if not left+6*d < x < right-3*d:
            continue
        if peaks[x] < 12 and not (a[x]>50 and np.abs(b[x-d:x+d]).max()<12):
            continue
        middle = x if peaks[x]<12 else round(x+(b[x-radius:x+radius+1].argmax()-radius)/2)
        bars.append(middle-1)
    return bars+[int(right)-1]


def compact_pairs(image, centers, steps, systems):
    """Give low-resolution choir systems a common width. Keep the text on
    the source image, but isolate the staves for this recognition raster."""
    width = round(np.median([np.median(group,axis=0)[1]-np.median(group,axis=0)[0]
                             for _,group,_ in systems]) / 100)*100 + 100
    page = Image.new("L",(width+140,len(systems)*560+120),255)
    for k,(i,group,_) in enumerate(systems):
        left,right = np.median(group,axis=0).astype(int)
        bars = bar_positions(image,centers[i:i+2],steps[i:i+2],left,right)
        strip = Image.new("L",(image.width,420),255)
        for j in (0,1):
            y = centers[i+j]
            strip.paste(image.crop((left-30,y-100,right+30,y+100)),(left-30,j*220))
        draw = ImageDraw.Draw(strip)
        for x in bars:
            draw.rectangle((x-6,68,x+6,352),fill=255)
            draw.line((x,72,x,348),fill=0,width=3)
        pair = strip.crop((left-20,0,right+20,420)).resize((width,420),Image.Resampling.BICUBIC)
        page.paste(pair,(70,k*560+70))
    return page.filter(ImageFilter.UnsharpMask(radius=3, percent=100, threshold=8))


def shared_barlines(ink, centers, steps, left, right):
    """Match verticals crossing both rows. Exclude stems reaching past a staff."""
    peaks = []
    d = round(np.mean(steps))
    for y in centers:
        radius = round(1.8*d)
        strength = np.quantile(ink[y-radius:y+radius], .15, axis=0)
        q = np.convolve(strength, np.ones(3)/3, mode='same')
        xs = np.where((q>=np.roll(q,1)) & (q>np.roll(q,-1)) & (q>24))[0]
        peaks.append([x for x in xs if left+6*d < x < right-3*d
                      and ink[y-3*d:y-round(2.4*d), x-d:x+d].max()<80
                      and ink[y+round(2.4*d):y+3*d, x-d:x+d].max()<80])
    bars = [int(left)]
    for x in peaks[0]:
        partner = min(peaks[1], key=lambda b: abs(b-x), default=right)
        if abs(partner-x)<.4*d and x-bars[-1]>2*d:
            bars.append(round((x+partner)/2))
    return bars+[int(right)]


def align_pairs(out, centers, steps, systems):
    """Align the page margins and common barlines without cutting out lyrics."""
    ink = 255-np.asarray(out)
    margins = [np.median(group, axis=0).astype(int) for _,group,_ in systems]
    width = round(np.median([r-l for l,r in margins]))
    page = out.copy()
    for (i,_,_), (left,right) in zip(systems, margins):
        rows, spaces = centers[i:i+2], steps[i:i+2]
        bars = shared_barlines(ink, rows, spaces, left, right)
        d = np.mean(spaces)
        side = round(2*d)
        margin = round(7.5*d)
        top = max(0,rows[0]-margin)
        bottom = min(out.height,rows[1]+margin)
        if i:
            top = max(top, (centers[i-1]+rows[0])//2)
        if i+2 < len(centers):
            bottom = min(bottom, (centers[i+2]+rows[1])//2)
        strip = out.crop((left-side,top,right+side,bottom))
        draw = ImageDraw.Draw(strip)
        for bar in bars:
            x = bar-left+side
            pad = round(.4*d)
            for pos,space in zip(rows,spaces):
                y = pos-top
                draw.rectangle((x-pad,y-round(2.2*d),x+pad,y+round(2.2*d)),fill=255)
                draw.line((x,y-2*space,x,y+2*space),fill=0,width=max(2,round(.2*d)))
        page.paste(255,(0,top,page.width,bottom))
        strip = strip.resize((width+2*side,strip.height),Image.Resampling.BICUBIC)
        page.paste(strip,((page.width-width)//2-side,top))
    return page


def align(image,centers,steps,systems,small=False):
    """Map the sloping outer margins of each system to parallel verticals."""
    w=image.width
    out=image.copy()
    for start,group,bracket in systems:
        end=start+len(group)
        l,r=np.median(group,axis=0)
        first,last=centers[start],centers[end-1]
        top,bottom=first-4*steps[start],last+4*steps[end-1]
        if len(group)==2:
            # Keep long downward stems and beams in the same transform.
            bottom=min(last+7*steps[end-1], (last+centers[end])//2 if end<len(centers) else image.height)
        a,b=group[0]
        c,d=group[-1]
        def x(u,y):
            t=(y-first)/(last-first)
            return (a+(b-a)*(u-l)/(r-l))*(1-t)+(c+(d-c)*(u-l)/(r-l))*t
        top,bottom=int(top),int(bottom)
        quad=(x(0,top),top,x(0,bottom),bottom,x(w,bottom),bottom,x(w,top),top)
        strip=image.transform((w,bottom-top),Image.Transform.QUAD,quad,Image.Resampling.BICUBIC,fillcolor=255)
        if len(group) == 2:
            for pos, space in zip(centers[start:end], steps[start:end]):
                strip = straighten_rules(strip, pos-top, space, l, r)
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
    if small and len(systems[0][1]) == 2:
        return compact_pairs(out,centers,steps,systems)
    if len(systems)>1 and len(systems[0][1]) == 2:
        return align_pairs(out,centers,steps,systems)
    return out
