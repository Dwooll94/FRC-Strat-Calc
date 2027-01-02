"""Einstein 2026 defenders from Parallax compact replays. Writes roles2026.json (same format as roles2024.py).

usage: python3 -I roles2026.py <compact_dir> <out.json> [<volleys2026.json> <spec_dir>/2026.json]

Teleop (transition through endgame), alliance frame (rotational field: red x' = L - x, y' = W - y):
  opp share   time in the opponents' alliance zone (x > 12.812)
  cycles      home-zone visits (x < 3.729) with a neutral-zone visit (5.522 < x < 11.019) since the last one, gaps < 45 s
Roles: defense = opp share >= 0.5 and < 2 cycles/match; everyone else plays its qualification loop (hybrid).
pos: the defender's median spot inside the opponents' zone, in the opponents' frame (x from their wall).
load (scorers, with the optional files): fuel per trip = Parallax's attributed teleop fuel per match (volleys2026.json,
exported from each replay's floor_fuel point attribution; it matches TBA's alliance counts to ~18 fuel) divided by
cycles per match (trips), averaging this script's count and build_specs' cycles_per_match to damp tracking noise.
trips is the undefended-equivalent rate: divided by DEFENDED (0.78 = 0.90 / 1.15, defended vs undefended alliances' fuel
against their scorers' OPR) averaged over the robot's matches, since the sim applies opposing defense itself.
"""
DEFENDED = 0.78
import json, glob, sys, statistics as st
from collections import defaultdict

L, W = 16.541, 8.069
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
    t0, t1 = tp[0]['start_frame'] / fps, tp[0]['end_frame'] / fps
    by = defaultdict(list)
    roster = {int(t): a for t, a in r['roster'].items()}
    for fr, tm, al, x, y, v in r['samples']:
        if al == 'red':
            x, y = L - x, W - y
        t = fr / fps
        if t0 <= t <= t1:
            by[int(tm)].append((t, x, y))
    for tm, p in by.items():
        p.sort()
        if len(p) < 200:
            continue
        A = agg[tm]
        home = entries(p, lambda x, y: x < 3.729)
        neu = entries(p, lambda x, y: 5.522 < x < 11.019)
        cyc = [b[0] - a[0] for a, b in zip(home, home[1:]) if b[0] - a[0] < 45 and any(a[1] < n[0] < b[0] for n in neu)]
        opp = [(L - x, W - y) for _, x, y in p if x > 12.812]  # opponents' frame
        A['opp'].append(len(opp) / len(p))
        A['opponents'].append([t for t, a in roster.items() if a != roster.get(tm)])
        A['cyc'].append(len(cyc))
        A['xs'] += [x for x, _ in opp]
        A['ys'] += [y for _, y in opp]

fuel, spec_cycles = defaultdict(list), {}
if len(sys.argv) > 4:
    for m in json.load(open(sys.argv[3])).values():
        for t, r in m['robots'].items():
            fuel[int(t)].append(r['teleop_points'] or 0)
    spec_cycles = {t['team']: (t.get('tracking') or {}).get('cycles_per_match') for t in json.load(open(sys.argv[4]))['teams']}

is_def = lambda A: st.mean(A['opp']) >= 0.5 and st.mean(A['cyc']) < 2
defenders = {tm for tm, A in agg.items() if is_def(A)}
out = {}
for tm, A in agg.items():
    opp, cyc = st.mean(A['opp']), st.mean(A['cyc'])
    role = 'defense' if tm in defenders else 'hybrid'
    pos = [round(st.median(A['xs']), 2), round(st.median(A['ys']), 2)] if A['xs'] else None
    load = trips = None
    if role != 'defense' and fuel.get(tm):
        c = (cyc + (spec_cycles.get(tm) or cyc)) / 2
        if c > 0:
            faced = st.mean(DEFENDED if any(o in defenders for o in opps) else 1 for opps in A['opponents'])
            load, trips = round(st.mean(fuel[tm]) / c), round(c / faced, 2)
    out[str(tm)] = dict(role=role, matches=len(A['opp']), opp_share=round(opp, 2), cycles=round(cyc, 1), source_gap=None, score_gap=None, pos=pos, load=load, trips=trips)
json.dump(out, open(sys.argv[2], 'w'), indent=1)
for tm, o in sorted(out.items(), key=lambda kv: (kv[1]['role'], -kv[1]['opp_share'])):
    print(tm, o)
