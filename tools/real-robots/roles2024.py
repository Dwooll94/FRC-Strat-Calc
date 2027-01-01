"""Einstein 2024 roles from Parallax compact replays: feeder / wing / hybrid / defense, with each role's loop time.

usage: python3 -I roles2024.py <compact_dir> <out.json>

Teleop (first 115 s, before endgame), alliance frame (x from own alliance wall):
  wing share   time with x < 5.9 (own wing)
  source       visits to x > 14.2, y < 2.2 (own source, far end)
  scoring      visits to the speaker (x < 3.2, 3.5 < y < 7.5) or the amp (x < 3.5, y > 7.0)
Roles: defense = wing share >= 0.85 and < 4 scoring visits/match (sits in its own wing, where the opponents' source is);
wing = wing share >= 0.6 and >= 5 scoring visits; feeder = >= 5 source visits and < 3 scoring visits; else hybrid.
Loop times: median gap between source visits (feeders, hybrids) or scoring visits (wing, hybrids), gaps under 30 s.
"""
import json, glob, sys, statistics as st
from collections import defaultdict

L = 16.541
agg = defaultdict(lambda: defaultdict(list))


def entries(p, pred):
    out, cur = [], None
    for t, x, y in p:
        if pred(x, y):
            cur = [t, t] if cur is None else [cur[0], t]
        elif cur is not None:
            if cur[1] - cur[0] >= 0.3:
                out.append(tuple(cur))
            cur = None
    merged = []
    for a, b in out:
        if merged and a - merged[-1][1] < 1.5:
            merged[-1] = (merged[-1][0], b)
        else:
            merged.append((a, b))
    return merged


for f in sorted(glob.glob(sys.argv[1] + '/*.json')):
    r = json.load(open(f))
    fps = r['source_fps']
    tp = [q for q in (r.get('periods') or []) if q['label'] == 'teleop']
    if not tp:
        continue
    t0 = tp[0]['start_frame'] / fps
    by = defaultdict(list)
    for fr, tm, al, x, y, v in r['samples']:
        if al == 'red':
            x = L - x
        t = fr / fps
        if t0 <= t <= t0 + 115:
            by[int(tm)].append((t, x, y))
    for tm, p in by.items():
        p.sort()
        if len(p) < 100:
            continue
        A = agg[tm]
        src = entries(p, lambda x, y: x > 14.2 and y < 2.2)
        sc = sorted(entries(p, lambda x, y: x < 3.2 and 3.5 < y < 7.5) + entries(p, lambda x, y: x < 3.5 and y > 7.0))
        A['wing'].append(sum(1 for _, x, _ in p if x < 5.9) / len(p))
        A['src'].append(len(src))
        A['sc'].append(len(sc))
        A['src_gap'] += [b[0] - a[0] for a, b in zip(src, src[1:]) if b[0] - a[0] < 30]
        A['sc_gap'] += [b[0] - a[0] for a, b in zip(sc, sc[1:]) if b[0] - a[0] < 30]
        A['xs'] += [x for _, x, _ in p]
        A['ys'] += [y for _, _, y in p]

out = {}
for tm, A in agg.items():
    wing, src, sc = st.mean(A['wing']), st.mean(A['src']), st.mean(A['sc'])
    if wing >= 0.85 and sc < 4:
        role = 'defense'
    elif wing >= 0.6 and sc >= 5:
        role = 'wing'
    elif src >= 5 and sc < 3:
        role = 'feeder'
    else:
        role = 'hybrid'
    md = lambda v: round(st.median(v), 2) if len(v) >= 3 else None
    out[str(tm)] = dict(role=role, matches=len(A['wing']), wing_share=round(wing, 2), source_visits=round(src, 1), scoring_visits=round(sc, 1),
                        source_gap=md(A['src_gap']), score_gap=md(A['sc_gap']), pos=[round(st.median(A['xs']), 2), round(st.median(A['ys']), 2)])
json.dump(out, open(sys.argv[2], 'w'), indent=1)
for tm, o in sorted(out.items(), key=lambda kv: kv[1]['role']):
    print(tm, o)
