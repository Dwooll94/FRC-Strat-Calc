"""Multi-year Einstein action-timing analysis from compacted Parallax replays.

usage: python3 -I einstein_analyze.py <compact_dir> <out.json>
Input files: <match_key>.json from compact_replay.py (samples: [frame, team, alliance, x, y, visible]).
All positions are converted to the alliance frame: x = distance from own driver-station wall.
"""
import json, math, os, sys, statistics as st
from collections import defaultdict

SRC, OUT = sys.argv[1], sys.argv[2]

YEARS = {
    2023: dict(L=16.541, W=8.016, sym="mirror", auto=15, teleop=135),
    2024: dict(L=16.541, W=8.211, sym="mirror", auto=15, teleop=135),
    2025: dict(L=17.548, W=8.052, sym="rot", auto=15, teleop=135),
    2026: dict(L=16.541, W=8.069, sym="rot", auto=20, teleop=140),
}
# Regions in the alliance frame. kind: pickup | score | endgame. rect = (x0, x1, y0, y1); circ = (cx, cy, r0, r1).
REGIONS = {
    2023: [
        ("grid", "score", "rect", (1.15, 2.6, 0.0, 5.5)),
        ("double_substation", "pickup", "rect", (15.2, 16.6, 5.6, 8.1)),
        ("single_substation", "pickup", "rect", (13.4, 15.1, 7.0, 8.1)),
        ("staged_pieces", "pickup", "rect", (6.3, 7.8, 0.5, 5.0)),
        ("charge_station", "endgame", "rect", (2.85, 4.95, 1.45, 4.05)),
    ],
    2024: [
        ("subwoofer", "score", "circ", (0.0, 5.55, 0.0, 1.7)),
        ("amp", "score", "rect", (1.2, 2.6, 7.1, 8.3)),
        ("source", "pickup", "rect", (14.6, 16.6, 0.0, 1.8)),
        ("centerline_notes", "pickup", "rect", (7.5, 9.0, 0.3, 7.9)),
        ("stage", "endgame", "circ", (4.9, 4.1, 0.0, 1.9)),
    ],
    2025: [
        ("reef", "score", "circ", (4.49, 4.03, 0.85, 1.95)),
        ("coral_station_left", "pickup", "circ", (1.0, 7.1, 0.0, 1.1)),
        ("coral_station_right", "pickup", "circ", (1.0, 0.95, 0.0, 1.1)),
        ("processor", "score", "rect", (5.3, 6.7, 0.0, 0.95)),
        ("barge_net", "score", "rect", (6.9, 8.4, 0.0, 8.05)),
    ],
    2026: [
        ("own_zone", "score", "rect", (0.0, 3.729, 0.0, 8.069)),
        ("neutral_zone", "pickup", "rect", (5.522, 11.019, 0.0, 8.069)),
        ("tower", "endgame", "rect", (0.4, 2.1, 2.3, 6.8)),
    ],
}
# (year, team) drives excluded from drive statistics: 4414 2023 used more than 4 thrust motors, which has been
# illegal since the 2024 rule change. 4414 in 2024+ is legal.
DRIVE_EXCLUDE = {(2023, 4414)}


def pct(xs, p):
    xs = sorted(xs)
    if not xs:
        return None
    k = (len(xs) - 1) * p
    f = math.floor(k)
    c = min(f + 1, len(xs) - 1)
    return xs[f] + (xs[c] - xs[f]) * (k - f)


def summ(xs):
    xs = [x for x in xs if x is not None and math.isfinite(x)]
    if not xs:
        return {"n": 0}
    return {"n": len(xs), "p10": round(pct(xs, .1), 2), "p25": round(pct(xs, .25), 2), "median": round(pct(xs, .5), 2),
            "p75": round(pct(xs, .75), 2), "p90": round(pct(xs, .9), 2)}


def inside(reg, x, y):
    _, _, shape, g = reg
    if shape == "rect":
        return g[0] <= x <= g[1] and g[2] <= y <= g[3]
    d = math.hypot(x - g[0], y - g[1])
    return g[2] <= d <= g[3]


def clock(rec, yr):
    """frame -> match seconds, from Parallax periods; None when the clock is unknown."""
    per = {p["label"]: p for p in rec.get("periods") or []}
    fps = rec.get("source_fps") or 60.0
    a, t = per.get("auto"), per.get("teleop")
    if not a or not t:
        return None, "no periods"
    auto_len = yr["auto"]
    measured = (a["end_frame"] - a["start_frame"]) / fps
    if abs(measured - auto_len) > 2.0:
        return None, f"auto length {measured:.1f}s"

    def f(frame):
        if frame < t["start_frame"]:
            if frame < a["start_frame"] - fps * 1:
                return None
            return (frame - a["start_frame"]) / fps if frame <= a["end_frame"] + fps * 1 else None
        s = auto_len + (frame - t["start_frame"]) / fps
        return s if s <= auto_len + yr["teleop"] + 1 else None
    return f, "ok"


def tracks(rec, yr, year):
    f, why = clock(rec, yr)
    if f is None:
        return None, why
    by = defaultdict(list)
    for frame, team, alliance, x, y, vis in rec["samples"]:
        t = f(frame)
        if t is None or team in (None, "", "0"):
            continue
        if alliance == "red":
            x = yr["L"] - x
            if yr["sym"] == "rot":
                y = yr["W"] - y
        by[(int(team), alliance)].append((t, x, y, vis))
    for k in by:
        by[k].sort()
    return by, "ok"


def velocities(pts):
    """Speed per sample from a +-2-sample linear fit; None across gaps > 0.35 s."""
    n = len(pts)
    v = [None] * n
    for i in range(n):
        a, b = max(0, i - 2), min(n - 1, i + 2)
        seg = pts[a:b + 1]
        ok = all(0 < seg[j + 1][0] - seg[j][0] <= 0.35 and
                 math.hypot(seg[j + 1][1] - seg[j][1], seg[j + 1][2] - seg[j][2]) / (seg[j + 1][0] - seg[j][0]) <= 6.5
                 for j in range(len(seg) - 1))
        if len(seg) < 3 or not ok:
            continue
        ts = [p[0] for p in seg]
        tm = sum(ts) / len(ts)
        den = sum((q - tm) ** 2 for q in ts) or 1e-9
        vx = sum((q - tm) * p[1] for q, p in zip(ts, seg)) / den
        vy = sum((q - tm) * p[2] for q, p in zip(ts, seg)) / den
        v[i] = math.hypot(vx, vy)
    return v


out = {"years": {}, "matches": {}, "skipped": {}}
legs_all = []
for fn in sorted(os.listdir(SRC)):
    if not fn.endswith(".json"):
        continue
    rec = json.load(open(os.path.join(SRC, fn)))
    mk = rec["match_key"]
    year = int(mk[:4])
    yr = YEARS[year]
    by, why = tracks(rec, yr, year)
    if by is None:
        out["skipped"][mk] = why
        continue
    regs = REGIONS[year]
    Y = out["years"].setdefault(str(year), {"dwell": defaultdict(list), "cycles": defaultdict(list), "speed1s": [],
                                            "speed1s_by_team": defaultdict(list), "endgame": [], "coverage": [],
                                            "teams": set()})
    out["matches"][mk] = {"robots": len(by)}
    for (team, alliance), pts in by.items():
        Y["teams"].add(team)
        dur = yr["auto"] + yr["teleop"]
        Y["coverage"].append(len(pts) / (dur * 10))
        v = velocities(pts)
        # --- max speed held for 1 s (per robot-match) ---
        best = 0.0
        for i in range(len(pts)):
            j = i
            while j < len(pts) and pts[j][0] - pts[i][0] < 1.0:
                j += 1
            win = [q for q in v[i:j + 1] if q is not None]
            if j < len(pts) and len(win) >= 8:
                best = max(best, min(win))
        if best and (year, team) not in DRIVE_EXCLUDE:
            Y["speed1s"].append(best)
        if best:
            Y["speed1s_by_team"][team].append(round(best, 2))
        # --- region visits (enter -> exit), with stationary sub-time ---
        visits = []
        cur = None
        for i, (t, x, y, vis) in enumerate(pts):
            r = next((rg for rg in regs if inside(rg, x, y)), None)
            name = r[0] if r else None
            if cur and (name != cur["name"] or t - cur["t1"] > 1.0):
                visits.append(cur)
                cur = None
            if name and cur is None:
                cur = {"name": name, "kind": r[1], "t0": t, "t1": t, "i0": i, "i1": i}
            if cur:
                cur["t1"], cur["i1"] = t, i
        if cur:
            visits.append(cur)
        visits = [vv for vv in visits if vv["t1"] - vv["t0"] >= 0.3]
        for vv in visits:
            sl = [q for q in v[vv["i0"]:vv["i1"] + 1] if q is not None]
            slow = [pts[vv["i0"] + k][0] for k, q in enumerate(v[vv["i0"]:vv["i1"] + 1]) if q is not None and q < 0.5]
            vv["dwell"] = vv["t1"] - vv["t0"]
            vv["slow"] = (slow[-1] - slow[0]) if len(slow) >= 2 else 0.0
            vv["auto"] = vv["t0"] < yr["auto"]
            vv["vmin"] = min(sl) if sl else None
            if not vv["auto"] and vv["t0"] > yr["auto"] + 1 and vv["t1"] < dur - 0.5:
                Y["dwell"][vv["name"]].append({"team": team, "dwell": round(vv["dwell"], 2), "slow": round(vv["slow"], 2)})
        # --- cycles: consecutive pickup-visit starts with a score visit in between (teleop) ---
        tele = [vv for vv in visits if not vv["auto"]]
        last_pick = None
        scored = False
        for vv in tele:
            if vv["kind"] == "pickup":
                if last_pick is not None and scored:
                    Y["cycles"][last_pick["name"]].append({"team": team, "cycle": round(vv["t0"] - last_pick["t0"], 2)})
                last_pick, scored = vv, False
            elif vv["kind"] == "score":
                scored = True
        # --- legs between consecutive different regions (exit A -> enter B), for the drive model ---
        for a_, b_ in zip(tele, tele[1:]):
            if a_["name"] == b_["name"] or b_["t0"] - a_["t1"] > 12 or b_["t0"] - a_["t1"] < 0.3:
                continue
            gap = any(pts[k + 1][0] - pts[k][0] > 0.6 for k in range(a_["i1"], b_["i0"]))
            if gap:
                continue
            p0, p1 = pts[a_["i1"]], pts[b_["i0"]]
            d = math.hypot(p1[1] - p0[1], p1[2] - p0[2])
            path = sum(math.hypot(pts[k + 1][1] - pts[k][1], pts[k + 1][2] - pts[k][2]) for k in range(a_["i1"], b_["i0"]))
            vs = [q for q in v[a_["i1"]:b_["i0"] + 1] if q is not None]
            legs_all.append({"year": year, "match": mk, "team": team, "from": a_["name"], "to": b_["name"],
                             "fromKind": a_["kind"], "toKind": b_["kind"], "t": round(b_["t0"] - a_["t1"], 2),
                             "d": round(d, 2), "path": round(path, 2), "vmax": round(max(vs), 2) if vs else None,
                             "exclude": (year, team) in DRIVE_EXCLUDE})
        # --- endgame: final resting spot and when the robot settled there ---
        end = [p for p in pts if p[0] >= dur - 3]
        if len(end) >= 5:
            fx = st.median(p[1] for p in end); fy = st.median(p[2] for p in end)
            if max(math.hypot(p[1] - fx, p[2] - fy) for p in end) < 0.5:
                settle = None
                for p in reversed(pts):
                    if math.hypot(p[1] - fx, p[2] - fy) > 0.6:
                        settle = p[0]
                        break
                reg = next((rg[0] for rg in regs if rg[1] == "endgame" and inside(rg, fx, fy)), None)
                Y["endgame"].append({"team": team, "match": mk, "x": round(fx, 2), "y": round(fy, 2), "region": reg,
                                     "settle_before_end": round(dur - settle, 2) if settle is not None else None})

# ---------- summarise ----------
summary = {}
for year, Y in out["years"].items():
    s = {"teams": sorted(Y["teams"]), "coverage": summ(Y["coverage"]),
         "speed1s_per_robot_match": summ(Y["speed1s"]),
         "speed1s_by_team": {str(k): {"n": len(v), "median": round(st.median(v), 2), "max": max(v)} for k, v in Y["speed1s_by_team"].items()},
         "dwell": {k: {"dwell": summ([r["dwell"] for r in v]), "slow": summ([r["slow"] for r in v])} for k, v in Y["dwell"].items()},
         "cycles": {k: summ([r["cycle"] for r in v]) for k, v in Y["cycles"].items()},
         "endgame": {}}
    eg = defaultdict(list)
    for r in Y["endgame"]:
        eg[r["region"] or "elsewhere"].append(r["settle_before_end"])
    s["endgame"] = {k: summ(v) for k, v in eg.items()}
    yl = [l for l in legs_all if l["year"] == int(year) and not l["exclude"]]
    pairs = defaultdict(list)
    for l in yl:
        pairs[f'{l["from"]}->{l["to"]}'].append(l)
    s["legs"] = {k: {"t": summ([l["t"] for l in v]), "d": summ([l["d"] for l in v]),
                     "vmax": summ([l["vmax"] for l in v]), "straightness": summ([l["d"] / l["path"] for l in v if l["path"] > 0])}
                 for k, v in pairs.items() if len(v) >= 3}
    summary[year] = s
json.dump({"summary": summary, "skipped": out["skipped"], "legs": legs_all, "matches": out["matches"]}, open(OUT, "w"), indent=1)
print(json.dumps({"skipped": out["skipped"], "n_matches": len(out["matches"])}, indent=1))
for y, s in summary.items():
    print("==", y, "teams", len(s["teams"]), "coverage", s["coverage"].get("median"))
    print("  speed1s", s["speed1s_per_robot_match"])
    for k, v in s["dwell"].items():
        print("  dwell", k, v["dwell"], "slow", v["slow"].get("median"))
    for k, v in s["cycles"].items():
        print("  cycle", k, v)
    for k, v in s["endgame"].items():
        print("  endgame", k, v)
    for k, v in sorted(s["legs"].items(), key=lambda kv: -kv[1]["t"]["n"])[:8]:
        print("  leg", k, "t", v["t"].get("median"), "d", v["d"].get("median"), "n", v["t"]["n"], "vmax", v["vmax"].get("median"))
