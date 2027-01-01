"""Traffic cost on 2023pncmp Zebra substation<->grid legs: time lost per nearby robot (partner vs opponent)."""
import json, math, os, sys, statistics as st
from collections import defaultdict
ns = {}
src = open(sys.argv[1]).read()           # zebra2023_stops.py: reuse constants + helpers
exec("import math, statistics as st\n" + src[src.index("L, W ="):src.index("res = defaultdict")], ns)
L, REG, region, speeds, VSTOP, MINSTOP, TSTART, TEND = (ns[k] for k in ("L", "REG", "region", "speeds", "VSTOP", "MINSTOP", "TSTART", "TEND"))
DIR = sys.argv[2]; R = float(sys.argv[3]) if len(sys.argv) > 3 else 1.5
rows = []
for fn in sorted(os.listdir(DIR)):
    rec = json.load(open(os.path.join(DIR, fn))); fps = rec.get("source_fps", 10.0)
    per = {p["label"]: p for p in rec["periods"]}; a0, t0 = per["auto"]["start_frame"], per["teleop"]["start_frame"]
    raw = defaultdict(dict); by = defaultdict(list)
    for frame, team, al, x, y, vis in rec["samples"]:
        t = (frame - a0) / fps if frame < t0 else TSTART + (frame - t0) / fps
        raw[(int(team), al)][round(t, 1)] = (x, y)                      # field frame
        by[(int(team), al)].append((t, L - x if al == "red" else x, y))  # alliance frame
    for (team, al), pts in by.items():
        pts.sort(); v = speeds(pts); stops = []; cur = None
        for i, (t, x, y) in enumerate(pts):
            slow = v[i] is not None and v[i] < VSTOP
            if slow and cur is None: cur = [i, i]
            elif slow: cur[1] = i
            if (not slow or i == len(pts) - 1) and cur is not None:
                i0, i1 = cur
                if pts[i1][0] - pts[i0][0] >= MINSTOP:
                    mx = st.median(p[1] for p in pts[i0:i1 + 1]); my = st.median(p[2] for p in pts[i0:i1 + 1])
                    stops.append({"i0": i0, "i1": i1, "t0": pts[i0][0], "t1": pts[i1][0], "name": region(mx, my)[0]})
                cur = None
        vis = []
        for s in stops:
            if not s["name"] or not (TSTART + 1 <= s["t0"] and s["t1"] <= TEND - 0.5): continue
            if vis and vis[-1]["name"] == s["name"] and s["t0"] - vis[-1]["t1"] < 2.0: vis[-1]["t1"] = s["t1"]; vis[-1]["i1"] = s["i1"]
            else: vis.append(dict(s))
        for A, B in zip(vis, vis[1:]):
            pair = {A["name"], B["name"]}
            if "grid" not in pair or not (pair & {"double_substation", "single_substation"}): continue
            ta, tb = pts[A["i1"]][0], pts[B["i0"]][0]
            if not (0 < tb - ta <= 12): continue
            me = raw[(team, al)]; near_p = near_o = 0; close_t = 0.0; where = []
            ts = [round(ta + k / 10, 1) for k in range(int((tb - ta) * 10) + 1)]
            for (ot, oal), o in raw.items():
                if (ot, oal) == (team, al): continue
                dmin = min((math.hypot(me[t][0] - o[t][0], me[t][1] - o[t][1]) for t in ts if t in me and t in o), default=99)
                if dmin < R:
                    if oal == al: near_p += 1
                    else: near_o += 1
            for t in ts:
                if t not in me: continue
                if any(math.hypot(me[t][0] - o[t][0], me[t][1] - o[t][1]) < R for k, o in raw.items() if k != (team, al) and t in o):
                    close_t += 0.1
            d = math.hypot(pts[B["i0"]][1] - pts[A["i1"]][1], pts[B["i0"]][2] - pts[A["i1"]][2])
            rows.append(dict(team=team, dir=A["name"][:4] + ">" + B["name"][:4], t=tb - ta, d=d, np=near_p, no=near_o, close=close_t))
# residual vs the team's own median for that leg direction (controls robot/driver speed), per metre-normalised
grp = defaultdict(list)
for r in rows: grp[(r["team"], r["dir"])].append(r)
res = []
for g, rs in grp.items():
    if len(rs) < 4: continue
    mt = st.median(r["t"] for r in rs); md = st.median(r["d"] for r in rs)
    for r in rs: res.append(dict(r, res=r["t"] - mt - (r["d"] - md) / 2.5))   # small distance correction at ~2.5 m/s
print(f"legs {len(rows)}, with team baseline {len(res)}, radius {R} m")
def show(label, key):
    print(label)
    for k in sorted(set(min(r[key], 3) for r in res)):
        b = [r["res"] for r in res if min(r[key], 3) == k]
        print(f"   {k}{'+' if k == 3 else ' '}: n {len(b):4d}  extra time median {st.median(b):+.2f} s  mean {st.mean(b):+.2f} s")
show("partners passing within R:", "np"); show("opponents passing within R:", "no")
tot = [r["np"] + r["no"] for r in res]
print("share of legs with any robot within R: %.0f%%" % (100 * sum(1 for x in tot if x) / len(tot)))
print("close time (s within R of anyone): median %.1f, mean %.2f" % (st.median(r["close"] for r in res), st.mean(r["close"] for r in res)))
# least squares: res ~ a + b*np + c*no
import itertools
n = len(res); X = [(1, r["np"], r["no"]) for r in res]; y = [r["res"] for r in res]
XtX = [[sum(a[i] * a[j] for a in X) for j in range(3)] for i in range(3)]; Xty = [sum(a[i] * yy for a, yy in zip(X, y)) for i in range(3)]
def solve(A, b):
    A = [row[:] + [bb] for row, bb in zip(A, b)]
    for i in range(3):
        p = max(range(i, 3), key=lambda r: abs(A[r][i])); A[i], A[p] = A[p], A[i]
        for r in range(3):
            if r != i:
                f = A[r][i] / A[i][i]; A[r] = [x - f * z for x, z in zip(A[r], A[i])]
    return [A[i][3] / A[i][i] for i in range(3)]
print("OLS extra seconds: intercept %+.2f, per partner %+.2f, per opponent %+.2f" % tuple(solve(XtX, Xty)))
