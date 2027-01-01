"""Launch-from-rest distance at 0.5/1.0 s per team, Parallax compact data (alliance frame not needed)."""
import json,glob,sys,math,statistics as st
from collections import defaultdict
ns={}; s_=open('/tmp/edits/einstein_analyze.py').read()
exec('import math, statistics as st\n'+s_[s_.index('def velocities'):s_.index('out = {"years"')], ns); vel=ns['velocities']
res=defaultdict(list)
for f in sorted(glob.glob(sys.argv[1]+'/*.json')):
    r=json.load(open(f)); fps=r['source_fps']
    by=defaultdict(list)
    for fr,tm,al,x,y,vv in r['samples']: by[str(tm)].append((fr/fps,x,y))
    for tm,p in by.items():
        p.sort(); v=vel(p); n=len(p); i=0
        while i<n-12:
            # rest: >=0.3 s with v<0.3, ending at i
            if v[i] is not None and v[i]<0.3:
                j=i
                while j+1<n and v[j+1] is not None and v[j+1]<0.3 and p[j+1][0]-p[j][0]<0.15: j+=1
                if p[j][0]-p[i][0]>=0.3:
                    # rest point = mean of last 3 rest samples
                    rx=sum(q[1] for q in p[max(i,j-2):j+1])/len(p[max(i,j-2):j+1]); ry=sum(q[2] for q in p[max(i,j-2):j+1])/len(p[max(i,j-2):j+1])
                    t0=p[j][0]; out={}
                    ok=True
                    for k in range(j+1,n):
                        dt=p[k][0]-t0
                        if p[k][0]-p[k-1][0]>0.15: ok=False; break
                        for T in (0.5,1.0,1.5):
                            if T not in out and dt>=T:
                                out[T]=(math.hypot(p[k][1]-rx,p[k][2]-ry),p[k][1],p[k][2])
                        if dt>=1.5: break
                    if ok and len(out)==3:
                        d15=out[1.5][0]
                        # straightness: distance at 1.0 along line to 1.5 point
                        if d15>1.0:
                            res[tm].append((out[0.5][0],out[1.0][0],d15))
                i=j+1; continue
            i+=1
rows=[]
allv=[]
for tm,L in res.items():
    if len(L)<8: continue
    d1=sorted(x[1] for x in L); d15=sorted(x[2] for x in L)
    top=lambda a:a[int(0.9*len(a))]
    rows.append((top(d1),tm,len(L),st.median(d1),top(d15)))
    allv+=L
print('team  n  d@1s median / p90   d@1.5s p90   (a_eff from p90 d@1s = 2d)')
for t90,tm,nl,med,d15 in sorted(rows,reverse=True):
    print(f'{tm:>5} {nl:3d}  {med:.2f} / {t90:.2f}   {d15:.2f}   {2*t90:.1f} m/s2')
