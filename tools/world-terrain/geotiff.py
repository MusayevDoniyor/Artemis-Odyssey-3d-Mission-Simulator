"""Reads windows of a remote or local GeoTIFF with range requests."""
import struct, urllib.request, zlib, sys
import numpy as np
TY={1:('B',1),2:('s',1),3:('H',2),4:('I',4),5:('II',8),11:('f',4),12:('d',8),16:('Q',8)}
class Tif:
    def __init__(s,url):
        s.url=url; s.cache={}
        h=s.get(0,65536); s.big=h[2]==43
        e='<' if h[:2]==b'II' else '>'; s.e=e
        o=struct.unpack(e+('Q' if s.big else 'I'),h[8:16] if s.big else h[4:8])[0]
        n=struct.unpack(e+('Q' if s.big else 'H'),s.get(o,8 if s.big else 2))[0]
        first=o+(8 if s.big else 2); es=20 if s.big else 12
        raw=s.get(first,n*es); s.tag={}
        for i in range(n):
            b=raw[i*es:(i+1)*es]
            t,ty=struct.unpack(e+'HH',b[:4]); c=struct.unpack(e+('Q' if s.big else 'I'),b[4:12] if s.big else b[4:8])[0]
            v=b[12:20] if s.big else b[8:12]
            f,sz=TY.get(ty,('B',1)); ln=c*sz
            s.tag[t]=(f,c,ln,v if ln<=len(v) else struct.unpack(e+('Q' if s.big else 'I'),v)[0],ln<=len(v))
        s.w,s.h=s.val(256)[0],s.val(257)[0]
        s.comp=s.val(259)[0]; s.bits=s.val(258)[0]; s.fmt=(s.val(339) or (1,))[0]; s.pred=(s.val(317) or (1,))[0]
        s.nodata=s.val(42113)
    def val(s,t,a=0,b=None):
        if t not in s.tag: return None
        f,c,ln,v,inl=s.tag[t]
        if f=='s': return (v[:ln] if inl else s.get(v,ln)).rstrip(b'\0')
        sz=ln//c; b=c if b is None else b
        d=v[a*sz:b*sz] if inl else s.get(v+a*sz,(b-a)*sz)
        return struct.unpack(s.e+str((b-a)*len(f))+f[0],d)
    def get(s,o,n):
        if not s.url.startswith('http'):
            with open(s.url,'rb') as f: f.seek(o); return f.read(n)
        for k in range(4):
            try:
                r=urllib.request.Request(s.url,headers={'Range':f'bytes={o}-{o+n-1}','User-Agent':'python'})
                with urllib.request.urlopen(r,timeout=60) as q:
                    if q.status!=206 and o: raise IOError('no range')
                    return q.read(n)
            except Exception as x:
                if k==3: raise
    def dt(s): return np.dtype(s.e+{1:'u',2:'i',3:'f'}[s.fmt]+str(s.bits//8))
    def window(s,r0,r1,c0,c1):
        r0,c0=max(0,r0),max(0,c0); r1,c1=min(s.h,r1),min(s.w,c1)
        out=np.empty((r1-r0,c1-c0),np.float32); d=s.dt(); B=d.itemsize
        if 324 in s.tag:
            tw,th=s.val(322)[0],s.val(323)[0]; ac=-(-s.w//tw)
            for i in range(r0//th,(r1-1)//th+1):
                a,b=c0//tw,(c1-1)//tw
                off=s.val(324,i*ac+a,i*ac+b+1); cnt=s.val(325,i*ac+a,i*ac+b+1)
                for j in range(a,b+1):
                    t=np.zeros((th,tw),np.float32) if cnt[j-a]==0 else s.dec(s.get(off[j-a],cnt[j-a]),th,tw,d)
                    rr0,rr1=max(r0,i*th),min(r1,(i+1)*th); cc0,cc1=max(c0,j*tw),min(c1,(j+1)*tw)
                    out[rr0-r0:rr1-r0,cc0-c0:cc1-c0]=t[rr0-i*th:rr1-i*th,cc0-j*tw:cc1-j*tw]
        else:
            rps=min((s.val(278) or (s.h,))[0],s.h); i0,i1=r0//rps,(r1-1)//rps
            off=s.val(273,i0,i1+1); cnt=s.val(279,i0,i1+1)
            if s.comp==1:
                rb=s.w*B; from concurrent.futures import ThreadPoolExecutor
                def row(r):
                    o=off[r//rps-i0]+(r%rps)*rb+c0*B
                    return np.frombuffer(s.get(o,(c1-c0)*B),d)
                if c1-c0>s.w*0.4 and off[-1]-off[0]==(len(off)-1)*rps*rb:
                    # contiguous: read whole rows in one go
                    o=off[0]+(r0%rps)*rb; step=max(1,4000000//rb)
                    def blk(r): m=min(step,r1-r); return np.frombuffer(s.get(o+(r-r0)*rb,m*rb),d).reshape(m,s.w)[:,c0:c1]
                    with ThreadPoolExecutor(8) as p: return np.concatenate(list(p.map(blk,range(r0,r1,step)))).astype(np.float32)
                with ThreadPoolExecutor(16) as p:
                    for k,a in enumerate(p.map(row,range(r0,r1))): out[k]=a
            else:
                for i in range(i0,i1+1):
                    n=min(rps,s.h-i*rps); t=s.dec(s.get(off[i-i0],cnt[i-i0]),n,s.w,d)
                    a,b=max(r0,i*rps),min(r1,i*rps+n); out[a-r0:b-r0]=t[a-i*rps:b-i*rps,c0:c1]
        return out
    def dec(s,b,h,w,d):
        if s.comp in(8,32946): b=zlib.decompress(b)
        elif s.comp==5: b=lzw(b)
        elif s.comp!=1: raise ValueError(s.comp)
        B=d.itemsize
        if s.pred==3:
            a=np.cumsum(np.frombuffer(b,np.uint8).reshape(h,w*B),axis=1,dtype=np.uint8).reshape(h,B,w)
            return np.ascontiguousarray(a.transpose(0,2,1)).view('>f%d'%B).reshape(h,w)
        a=np.frombuffer(b,d,count=h*w).reshape(h,w)
        if s.pred==2: a=np.cumsum(a.astype(np.int64),axis=1).astype(d)
        return a
def lzw(b):
    out=bytearray(); bits=0;nb=0;w=9;tab=[bytes([i]) for i in range(256)]+[b'',b''];prev=None
    for x in b:
        bits=(bits<<8)|x; nb+=8
        while nb>=w:
            c=(bits>>(nb-w))&((1<<w)-1); nb-=w; bits&=(1<<nb)-1
            if c==256: tab=tab[:258]; w=9; prev=None; continue
            if c==257: return bytes(out)
            if prev is None: e=tab[c]
            else:
                e=tab[c] if c<len(tab) else prev+prev[:1]
                tab.append(prev+e[:1])
            out+=e; prev=e
            n=len(tab)+1
            w=12 if n>=2048 else 11 if n>=1024 else 10 if n>=512 else 9
    return bytes(out)
if __name__=='__main__':
    for u in sys.argv[1:]:
        try:
            t=Tif(u); print(u.split('/')[-1],t.w,t.h,'comp',t.comp,'bits',t.bits,'fmt',t.fmt,'pred',t.pred,'tiled',324 in t.tag,'rps',t.val(278),'scale',t.val(33550),'tie',t.val(33922),'nod',t.nodata, (t.val(34737) or b'')[:90])
        except Exception as x: print(u,'ERR',x)
