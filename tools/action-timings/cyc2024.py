import json,glob,sys,statistics as st
from collections import defaultdict
L=16.541
def pct(a,q): a=sorted(a); return a[min(len(a)-1,int(q*len(a)))]
trips=[]; wing=[]; per_team=defaultdict(list)
for f in sorted(glob.glob(sys.argv[1]+'/*.json')):
    r=json.load(open(f)); fps=r['source_fps']
    tp=[q for q in (r.get('periods') or []) if q['label']=='teleop']
    t_tele=tp[0]['start_frame']/fps if tp else None
    by=defaultdict(list)
    for fr,tm,al,x,y,v in r['samples']:
        if al=='red': x=L-x
        by[tm].append((fr/fps,x,y))
    for tm,p in by.items():
        p.sort()
        # states: S=in source, W=own wing (x<5.9), else M
        seq=[]
        for t,x,y in p:
            if t_tele is not None and t<t_tele: continue
            s='S' if (x>14.6 and y<1.8+0.0) or (x>14.2 and y<2.2) else ('W' if x<5.9 else 'M')
            if not seq or seq[-1][0]!=s: seq.append([s,t,t])
            else: seq[-1][2]=t
        # drop blips <0.3 s
        seq=[q for q in seq if q[2]-q[1]>=0.2]
        lastS=None; sawW=False; wst=None
        for s,a,b in seq:
            if s=='S':
                if lastS is not None and sawW and a-lastS<40:
                    trips.append(a-lastS); per_team[tm].append(a-lastS)
                lastS=a; sawW=False
            elif s=='W' and lastS is not None:
                sawW=True; wing.append(b-a)
print('source->wing->source round trips n',len(trips),'p10/p25/med/p75',[round(pct(trips,q),1) for q in (.1,.25,.5,.75)])
print('wing visit in such trips n',len(wing),[round(pct(wing,q),1) for q in (.25,.5,.75)])
print('per team medians', sorted(((round(st.median(v),1),t,len(v)) for t,v in per_team.items() if len(v)>=3)))
