"""Analyse Parallax 2026 public match files: rest-to-rest moves, zone trips, shots, endgame.

Usage: python3 -I analyze.py <data_dir> <out_json>
data_dir holds <event>.event.json and <event>/<match>.json files.
"""
import json, math, os, sys, statistics as st
from collections import defaultdict

DATA, OUT = sys.argv[1], sys.argv[2]
EVENTS = ["2026cur", "2026cascmp", "2026cabl"]
L, W = 16.541, 8.069
OWN_MAX_X, NEUTRAL_MIN_X, NEUTRAL_MAX_X = 3.729, 5.522, 11.019
# Drives excluded from drive statistics. Only 4414's 2023 drive (more than 4 thrust motors) is now illegal; the
# 4-thrust-motor maximum took effect in 2024, so every 2024+ drivetrain (4414 included) is legal. None apply to 2026.
FLAG: dict[int, str] = {}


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


def match_time(frame, phases):
    ph = {p["phase"]: p for p in phases}
    a, t = ph.get("auto"), ph.get("teleop")
    if not a or not t:
        return None
    if frame < a["end_frame"] + 30:
        return (frame - a["start_frame"]) / 60.0
    return 20.0 + (frame - t["start_frame"]) / 60.0


# ---- elite set: top 15% by hub points per match at each event, plus anyone with a public binder ----
teams_info = {}
elite = set()
for ev in EVENTS:
    d = json.load(open(os.path.join(DATA, f"{ev}.event.json")))
    ts = [t for t in d["teams"] if t.get("points_per_match") is not None and not t.get("low_data")]
    ts.sort(key=lambda t: -t["points_per_match"])
    k = max(5, round(len(ts) * 0.15))
    for t in ts[:k]:
        elite.add((ev, t["team_number"]))
    for t in d["teams"]:
        teams_info[(ev, t["team_number"])] = t
elite.add(("2026cur", 254))


def is_elite(ev, team):
    return (ev, team) in elite


moves = []        # rest-to-rest straight moves
trips = []        # neutral -> own zone -> neutral
neutral_visits = []
own_visits = []
shots = []
endgame = []
speeds = defaultdict(list)  # (ev,team) -> per-match max sustained speeds

for ev in EVENTS:
    folder = os.path.join(DATA, ev)
    if not os.path.isdir(folder):
        continue
    for fn in sorted(os.listdir(folder)):
        if not fn.endswith(".json"):
            continue
        try:
            m = json.load(open(os.path.join(folder, fn)))
        except Exception:
            continue
        phases = m.get("phases") or []
        if match_time(0, phases) is None:
            continue
        mk = m["match_key"]
        playoff = "_qm" not in mk
        for r in m.get("robots", []):
            team = r["team_number"]
            red = r["alliance"] == "red"
            fr, xs, ys = r["frame"], r["x"], r["y"]
            if len(fr) < 20:
                continue
            T = [match_time(f, phases) for f in fr]
            X = [(L - x) if red else x for x in xs]
            Y = [(W - y) if red else y for y in ys]
            el = is_elite(ev, team)
            for s0, s1 in r.get("segments", []):
                idx = list(range(s0, s1 + 1))
                if len(idx) < 8:
                    continue
                t = [T[i] for i in idx]
                x = [X[i] for i in idx]
                y = [Y[i] for i in idx]
                n = len(t)
                # local linear-fit velocity over +-2 samples (0.4 s window at 10 Hz)
                v = []
                for i in range(n):
                    a, b = max(0, i - 2), min(n - 1, i + 2)
                    tt = t[a:b + 1]
                    if len(tt) < 3 or tt[-1] - tt[0] > 0.7:
                        v.append(None)
                        continue
                    tm = sum(tt) / len(tt)
                    den = sum((q - tm) ** 2 for q in tt) or 1e-9
                    vx = sum((q - tm) * p for q, p in zip(tt, x[a:b + 1])) / den
                    vy = sum((q - tm) * p for q, p in zip(tt, y[a:b + 1])) / den
                    v.append(math.hypot(vx, vy))
                # max sustained speed over 1.0 s
                best = 0
                for i in range(n):
                    j = i
                    while j < n and t[j] - t[i] < 1.0:
                        j += 1
                    if j < n and v[i] is not None:
                        win = [q for q in v[i:j + 1] if q is not None]
                        if len(win) >= 8:
                            best = max(best, min(win))
                if best:
                    speeds[(ev, team, mk)].append(best)
                # rest -> move -> rest
                REST = 0.3
                rest = [q is not None and q < REST for q in v]
                i = 0
                while i < n:
                    if not rest[i]:
                        i += 1
                        continue
                    j = i
                    while j + 1 < n and rest[j + 1]:
                        j += 1
                    # j is last rest sample; find next rest run
                    k = j + 1
                    while k < n and not rest[k] and v[k] is not None:
                        k += 1
                    if k >= n or not rest[k] or k - j < 3:
                        i = k + 1 if k > j else j + 1
                        continue
                    # rest at j and k; require rest held >= 0.3 s on both sides
                    k2 = k
                    while k2 + 1 < n and rest[k2 + 1]:
                        k2 += 1
                    if t[j] - t[i] >= 0.3 and t[k2] - t[k] >= 0.3 and t[k] - t[j] < 8:
                        # rest positions: mean over the 3 samples nearest the move
                        ax = st.mean(x[max(i, j - 2):j + 1]); ay = st.mean(y[max(i, j - 2):j + 1])
                        bx = st.mean(x[k:min(k2, k + 2) + 1]); by = st.mean(y[k:min(k2, k + 2) + 1])
                        d = math.hypot(bx - ax, by - ay)
                        path = sum(math.hypot(x[q + 1] - x[q], y[q + 1] - y[q]) for q in range(j, k))
                        crosses = (min(ax, bx) < NEUTRAL_MIN_X and max(ax, bx) > OWN_MAX_X)
                        vmax = max(q for q in v[j:k + 1] if q is not None)
                        if d >= 1.0:
                            moves.append({"ev": ev, "team": team, "match": mk, "elite": el, "t0": round(t[j], 2),
                                          "dur": round(t[k] - t[j], 2), "d": round(d, 2), "path": round(path, 2),
                                          "straight": round(d / max(path, 1e-6), 3), "vmax": round(vmax, 2),
                                          "crossesBarrier": crosses, "auto": t[j] < 20,
                                          "aEff": round(vmax / (t[k] - t[j] - d / vmax), 2) if t[k] - t[j] - d / vmax > 0.05 else None})
                    i = k
                # zone visits (teleop only)
                zone = []
                for q in range(n):
                    z = "own" if x[q] < OWN_MAX_X else "neutral" if NEUTRAL_MIN_X < x[q] < NEUTRAL_MAX_X else "opp" if x[q] > NEUTRAL_MAX_X else None
                    zone.append(z)
                visits = []
                cur, start = None, None
                for q in range(n):
                    z = zone[q]
                    if z is None:
                        continue
                    if z != cur:
                        if cur is not None:
                            visits.append((cur, start, t[q]))
                        cur, start = z, t[q]
                if cur is not None:
                    visits.append((cur, start, t[-1]))
                visits = [vv for vv in visits if vv[2] - vv[1] >= 1.0]  # 1 s dwell like Parallax
                # merge repeated same-zone visits
                merged = []
                for vv in visits:
                    if merged and merged[-1][0] == vv[0]:
                        merged[-1] = (vv[0], merged[-1][1], vv[2])
                    else:
                        merged.append(vv)
                for a_, b_ in zip(merged, merged[1:]):
                    pass
                for q in range(len(merged)):
                    z, s, e = merged[q]
                    interior = 0 < q < len(merged) - 1
                    if not interior or s < 20:
                        continue
                    rec = {"ev": ev, "team": team, "elite": el, "dur": round(e - s, 2)}
                    if z == "neutral":
                        neutral_visits.append(rec)
                    elif z == "own":
                        own_visits.append(rec)
                for q in range(len(merged) - 2):
                    a_, b_, c_ = merged[q], merged[q + 1], merged[q + 2]
                    if a_[0] == "neutral" and b_[0] == "own" and c_[0] == "neutral" and a_[1] >= 20:
                        trips.append({"ev": ev, "team": team, "elite": el, "cycle": round(c_[1] - a_[1], 2),
                                      "transit_in": None})
            # endgame: where the robot sits for the last 3 s, and when it arrived there
            pts = [(T[i], X[i], Y[i]) for i in range(len(T)) if T[i] is not None]
            end_pts = [p for p in pts if p[0] >= 157]
            if len(end_pts) >= 5:
                fx = st.median(p[1] for p in end_pts); fy = st.median(p[2] for p in end_pts)
                spread = max(math.hypot(p[1] - fx, p[2] - fy) for p in end_pts)
                if spread < 0.4:
                    # arrival: last time it was > 0.6 m away
                    arrive = None
                    for p in reversed(pts):
                        if math.hypot(p[1] - fx, p[2] - fy) > 0.6:
                            arrive = p[0]
                            break
                    endgame.append({"ev": ev, "team": team, "elite": el, "x": round(fx, 2), "y": round(fy, 2),
                                    "arrive": arrive, "match": mk})
        for s in m.get("shots", []):
            team = s.get("team_number")
            ts_ = match_time(s["start_frame"], phases)
            te_ = match_time(s["end_frame"], phases)
            if ts_ is None or te_ is None:
                continue
            pos, tgt = s.get("pos"), s.get("target")
            dist = math.hypot(pos[0] - tgt[0], pos[1] - tgt[1]) if pos and tgt else None
            shots.append({"ev": ev, "team": team, "elite": is_elite(ev, team), "kind": s["kind"],
                          "dur": round(te_ - ts_, 2), "balls": s.get("balls"), "dist": dist, "auto": ts_ < 20})

# ---------- summaries ----------
out = {"elite": sorted(f"{e}:{t}" for e, t in elite), "flags": {str(k): v for k, v in FLAG.items()}}


def group(rows, key, pred=lambda r: True):
    return summ([r[key] for r in rows if pred(r)])


# rest-to-rest straight moves by distance bin
bins = [(1, 2), (2, 3), (3, 4.5), (4.5, 6), (6, 8), (8, 12)]
mv = []
for lo, hi in bins:
    sel = lambda r, lo=lo, hi=hi: lo <= r["d"] < hi and r["straight"] > 0.85 and not r["crossesBarrier"]
    mv.append({"d": [lo, hi],
               "elite": summ([r["dur"] for r in moves if sel(r) and r["elite"] and r["team"] not in FLAG]),
               "elite_vmax": summ([r["vmax"] for r in moves if sel(r) and r["elite"] and r["team"] not in FLAG]),
               "elite_d": summ([r["d"] for r in moves if sel(r) and r["elite"] and r["team"] not in FLAG]),
               "all": summ([r["dur"] for r in moves if sel(r)]),
               "t254": summ([r["dur"] for r in moves if sel(r) and r["team"] == 254]),
               "t254_d": summ([r["d"] for r in moves if sel(r) and r["team"] == 254]),
               "t4414": summ([r["dur"] for r in moves if sel(r) and r["team"] == 4414])})
out["moves_by_distance"] = mv
out["moves_254"] = [r for r in moves if r["team"] == 254 and r["straight"] > 0.85 and not r["crossesBarrier"]]
out["moves_elite"] = [r for r in moves if r["elite"] and r["straight"] > 0.85 and not r["crossesBarrier"] and r["team"] not in FLAG]
out["accel_eff"] = {"elite": summ([r["aEff"] for r in out["moves_elite"] if r["aEff"] and r["d"] >= 2]),
                    "elite_all_d": summ([r["aEff"] for r in out["moves_elite"] if r["aEff"]]),
                    "254": summ([r["aEff"] for r in out["moves_254"] if r["aEff"]])}
out["barrier_moves"] = {"elite": group(moves, "dur", lambda r: r["crossesBarrier"] and r["elite"]),
                        "elite_d": group(moves, "d", lambda r: r["crossesBarrier"] and r["elite"])}
# max sustained speed (1 s) per robot-match
ms = defaultdict(list)
for (ev, team, mk), vs in speeds.items():
    ms[(ev, team)].append(max(vs))
out["max_sustained_1s"] = {
    "elite": summ([max(v) for (e, t), v in ms.items() if is_elite(e, t) and t not in FLAG]),
    "elite_per_match": summ([x for (e, t), v in ms.items() if is_elite(e, t) and t not in FLAG for x in v]),
    "all": summ([max(v) for v in ms.values()]),
    "254": summ(ms.get(("2026cur", 254), [])),
    "4414": summ(ms.get(("2026cascmp", 4414), [])),
}
out["zone_trip_cycle"] = {"elite": group(trips, "cycle", lambda r: r["elite"] and r["team"] not in FLAG),
                          "all": group(trips, "cycle")}
out["neutral_visit"] = {"elite": group(neutral_visits, "dur", lambda r: r["elite"]), "all": group(neutral_visits, "dur")}
out["own_zone_visit"] = {"elite": group(own_visits, "dur", lambda r: r["elite"]), "all": group(own_visits, "dur")}
sh = lambda r: r["kind"] == "shot" and r["elite"] and (r["balls"] or 0) >= 5
out["shot_volleys"] = {
    "elite_dur": group(shots, "dur", sh),
    "elite_balls": group(shots, "balls", sh),
    "elite_rate_bps": summ([r["balls"] / r["dur"] for r in shots if sh(r) and r["dur"] > 0.3]),
    "elite_dist": group(shots, "dist", sh),
    "all_rate_bps": summ([r["balls"] / r["dur"] for r in shots if r["kind"] == "shot" and (r["balls"] or 0) >= 5 and r["dur"] > 0.3]),
}
ps = lambda r: r["kind"] == "pass" and r["elite"] and (r["balls"] or 0) >= 5
out["pass_volleys"] = {"elite_dur": group(shots, "dur", ps), "elite_balls": group(shots, "balls", ps),
                       "elite_dist": group(shots, "dist", ps)}
eg = [r for r in endgame if r["arrive"] is not None]
out["endgame_final_spots_sample"] = eg[:5]
# tower cluster: final spots near own wall
tower = [r for r in eg if r["x"] < 2.0]
out["endgame_tower"] = {"n": len(tower),
                        "x": summ([r["x"] for r in tower]), "y": summ([r["y"] for r in tower]),
                        "elite_arrive_before_end": summ([160 - r["arrive"] for r in tower if r["elite"]]),
                        "all_arrive_before_end": summ([160 - r["arrive"] for r in tower])}
out["counts"] = {"moves": len(moves), "trips": len(trips), "shots": len(shots), "endgame": len(endgame)}
json.dump(out, open(OUT, "w"), indent=1)
print(json.dumps({k: v for k, v in out.items() if k not in ("moves_254", "moves_elite", "elite")}, indent=1))
