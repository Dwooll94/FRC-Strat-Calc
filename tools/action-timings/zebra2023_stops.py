"""Stop-based 2023 teleop cycle analysis on compact replays (Zebra or Parallax).

usage: python3 -I zebra2023_stops.py <compact_dir> <out.json> [team ...]
A 'stop' = run of samples with speed < VSTOP lasting >= MINSTOP s. Stops are labelled by region.
Cycle = substation stop -> grid stop(s) -> next substation stop (teleop only).
"""
import json, math, os, sys, statistics as st
from collections import defaultdict

SRC, OUT = sys.argv[1], sys.argv[2]
FOCUS = set(int(t) for t in sys.argv[3:])
L, W = 16.541, 8.016
VSTOP, MINSTOP = 0.5, 0.3
REG = [  # alliance frame (own driver-station wall at x=0)
    ("grid", "score", (1.15, 2.9, 0.0, 5.6)),
    ("double_substation", "pickup", (14.6, 16.6, 5.4, 8.1)),
    ("single_substation", "pickup", (12.4, 14.6, 6.6, 8.1)),
    ("charge_station", "endgame", (2.85, 4.95, 1.45, 4.05)),
    ("floor_mid", "pickup", (4.95, 14.6, 0.0, 6.6)),  # floor pickups / defence / staging
]
AUTO, TSTART, TEND = 15.0, 18.0, 153.0
# 4414's 2023 drive used more than 4 thrust motors (illegal since 2024): excluded from speed and leg statistics.
DRIVE_EXCLUDE = {4414}


def pct(xs, p):
    xs = sorted(xs)
    k = (len(xs) - 1) * p
    f = math.floor(k); c = min(f + 1, len(xs) - 1)
    return xs[f] + (xs[c] - xs[f]) * (k - f)


def summ(xs):
    xs = [x for x in xs if x is not None]
    if not xs:
        return {"n": 0}
    return {"n": len(xs), **{k: round(pct(xs, p), 2) for k, p in
                             (("p10", .1), ("p25", .25), ("median", .5), ("p75", .75), ("p90", .9))}}


def region(x, y):
    for name, kind, (x0, x1, y0, y1) in REG:
        if x0 <= x <= x1 and y0 <= y <= y1:
            return name, kind
    return None, None


def speeds(pts):
    n = len(pts); v = [None] * n
    for i in range(n):
        a, b = max(0, i - 2), min(n - 1, i + 2)
        seg = pts[a:b + 1]
        if len(seg) < 3 or any(not (0 < seg[j + 1][0] - seg[j][0] <= 0.35) for j in range(len(seg) - 1)):
            continue
        ts = [p[0] for p in seg]; tm = sum(ts) / len(ts)
        den = sum((q - tm) ** 2 for q in ts) or 1e-9
        vx = sum((q - tm) * p[1] for q, p in zip(ts, seg)) / den
        vy = sum((q - tm) * p[2] for q, p in zip(ts, seg)) / den
        v[i] = math.hypot(vx, vy)
    return v


res = defaultdict(lambda: defaultdict(list))  # group -> metric -> values
legs = []
for fn in sorted(os.listdir(SRC)):
    if not fn.endswith(".json"):
        continue
    rec = json.load(open(os.path.join(SRC, fn)))
    fps = rec.get("source_fps", 10.0)
    per = {p["label"]: p for p in rec["periods"]}
    a0, t0 = per["auto"]["start_frame"], per["teleop"]["start_frame"]
    by = defaultdict(list)
    for frame, team, alliance, x, y, vis in rec["samples"]:
        t = (frame - a0) / fps if frame < t0 else TSTART + (frame - t0) / fps
        if alliance == "red":
            x = L - x
        by[(int(team), alliance)].append((t, x, y))
    for (team, alliance), pts in by.items():
        pts.sort()
        v = speeds(pts)
        groups = ["all"] + (["elite"] if team in FOCUS else [])
        # stops
        stops = []; cur = None
        for i, (t, x, y) in enumerate(pts):
            slow = v[i] is not None and v[i] < VSTOP
            if slow and cur is None:
                cur = [i, i]
            elif slow:
                cur[1] = i
            if (not slow or i == len(pts) - 1) and cur is not None:
                i0, i1 = cur
                if pts[i1][0] - pts[i0][0] >= MINSTOP:
                    mx = st.median(p[1] for p in pts[i0:i1 + 1]); my = st.median(p[2] for p in pts[i0:i1 + 1])
                    name, kind = region(mx, my)
                    stops.append({"i0": i0, "i1": i1, "t0": pts[i0][0], "t1": pts[i1][0], "x": mx, "y": my,
                                  "name": name, "kind": kind})
                cur = None
        tele = [s for s in stops if TSTART + 1 <= s["t0"] and s["t1"] <= TEND - 0.5]
        for s in tele:
            if s["name"]:
                for g in groups:
                    res[g]["stop_" + s["name"]].append(s["t1"] - s["t0"])
        # merge consecutive stops in the same region (re-alignments) into one "visit"
        vis_ = []
        for s in tele:
            if s["name"] is None:
                continue
            if vis_ and vis_[-1]["name"] == s["name"] and s["t0"] - vis_[-1]["t1"] < 2.0:
                vis_[-1]["t1"] = s["t1"]; vis_[-1]["i1"] = s["i1"]; vis_[-1]["n"] += 1
            else:
                vis_.append(dict(s, n=1))
        for s in vis_:
            for g in groups:
                res[g]["visit_" + s["name"]].append(s["t1"] - s["t0"])
                res[g]["restops_" + s["name"]].append(s["n"])
        # cycles: substation -> grid ... -> substation
        subs = [k for k, s in enumerate(vis_) if s["name"] in ("double_substation", "single_substation")]
        for ka, kb in zip(subs, subs[1:]):
            mid = vis_[ka + 1:kb]
            if any(m["name"] == "grid" for m in mid) and not any(m["name"] == "charge_station" for m in mid):
                c = vis_[kb]["t0"] - vis_[ka]["t0"]
                for g in groups:
                    res[g]["cycle_" + vis_[ka]["name"]].append(c)
        # legs between consecutive visits of different regions
        for A, B in zip(vis_, vis_[1:]):
            if A["name"] == B["name"]:
                continue
            p0, p1 = pts[A["i1"]], pts[B["i0"]]
            dt = p1[0] - p0[0]
            if dt <= 0 or dt > 12:
                continue
            path = sum(math.hypot(pts[k + 1][1] - pts[k][1], pts[k + 1][2] - pts[k][2]) for k in range(A["i1"], B["i0"]))
            vv = [q for q in v[A["i1"]:B["i0"] + 1] if q is not None]
            if team in DRIVE_EXCLUDE:
                continue
            legs.append({"match": rec["match_key"], "team": team, "elite": team in FOCUS, "from": A["name"], "to": B["name"], "t": round(dt, 2),
                         "d": round(math.hypot(p1[1] - p0[1], p1[2] - p0[2]), 2), "path": round(path, 2),
                         "vmax": round(max(vv), 2) if vv else None})
        # held speed 1 s
        best = 0.0
        for i in range(len(pts)):
            j = i
            while j < len(pts) and pts[j][0] - pts[i][0] < 1.0:
                j += 1
            win = [q for q in v[i:j + 1] if q is not None]
            if j < len(pts) and len(win) >= 8:
                best = max(best, min(win))
        if team not in DRIVE_EXCLUDE:
            for g in groups:
                res[g]["speed1s"].append(best)
        # teleop scoring stops per robot-match (proxy for game pieces scored)
        for g in groups:
            res[g]["grid_visits_per_match"].append(sum(1 for s in vis_ if s["name"] == "grid"))

summary = {g: {k: summ(vals) for k, vals in m.items()} for g, m in res.items()}
pairs = defaultdict(list)
for l in legs:
    pairs[f'{l["from"]}->{l["to"]}'].append(l)
summary["legs"] = {k: {"t": summ([l["t"] for l in v]), "d": summ([l["d"] for l in v]), "path": summ([l["path"] for l in v]),
                       "vmax": summ([l["vmax"] for l in v])} for k, v in pairs.items() if len(v) >= 10}
json.dump({"summary": summary, "legs": legs}, open(OUT, "w"), indent=1)
for g in ["all"] + sorted(k for k in summary if k not in ("all", "legs")):
    print("==", g)
    for k, s in sorted(summary[g].items()):
        print(f"  {k:28s} n={s['n']:5d} p25={s.get('p25')} med={s.get('median')} p75={s.get('p75')} p90={s.get('p90')}")
print("== legs")
for k, s in sorted(summary["legs"].items(), key=lambda kv: -kv[1]["t"]["n"]):
    print(f"  {k:40s} n={s['t']['n']:5d} t={s['t']['median']} d={s['d']['median']} path={s['path']['median']} vmax={s['vmax']['median']}")
