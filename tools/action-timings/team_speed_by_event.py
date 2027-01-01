"""Per-event drive stats for one team from TBA Zebra JSON (2023, feet, 10 Hz).
usage: python3 -I team_speed_by_event.py <raw_dir> <team>"""
import json, math, os, sys, statistics as st
from collections import defaultdict
RAW, TEAM = sys.argv[1], "frc" + sys.argv[2]
FT = 0.3048

def speeds(t, x, y):
    v = [None] * len(t)
    for i in range(2, len(t) - 2):
        seg = [(t[k], x[k], y[k]) for k in range(i - 2, i + 3)]
        if any(p[1] is None for p in seg):
            continue
        tm = sum(p[0] for p in seg) / 5; den = sum((p[0] - tm) ** 2 for p in seg)
        vx = sum((p[0] - tm) * p[1] for p in seg) / den; vy = sum((p[0] - tm) * p[2] for p in seg) / den
        v[i] = math.hypot(vx, vy) * FT
    return v

res = defaultdict(lambda: defaultdict(list))
for fn in sorted(os.listdir(RAW)):
    z = json.load(open(os.path.join(RAW, fn)))
    if not z or not z.get("times"):
        continue
    ev = fn.split("_")[0]
    t = z["times"]
    for teams in z["alliances"].values():
        for r in teams:
            v = speeds(t, r["xs"], r["ys"])
            if sum(q is not None for q in v) < 1000:
                continue
            g = "team" if r["team_key"] == TEAM else "others"
            held = max((min(w) for i in range(len(v) - 10) if None not in (w := v[i:i + 11])), default=None)
            peak = sorted(q for q in v if q is not None)[-5]  # 5th-highest sample, ignores single spikes
            # acceleration: from a sample < 0.3 m/s, time to first reach 3.0 m/s (within 3 s)
            acc = []
            for i in range(len(v)):
                if v[i] is not None and v[i] < 0.3:
                    for j in range(i + 1, min(len(v), i + 31)):
                        if v[j] is None: break
                        if v[j] >= 3.0:
                            acc.append(t[j] - t[i]); break
            res[(ev, g)]["held"].append(held)
            res[(ev, g)]["peak"].append(peak)
            if acc:
                res[(ev, g)]["t0to3"].append(min(acc))
for (ev, g), m in sorted(res.items()):
    if g != "team" and ev != "2023pncmp" and False:
        continue
    out = {k: (len(vs), round(st.median(vs), 2), round(max(vs), 2)) for k, vs in m.items() if vs}
    print(ev, g, " ".join(f"{k}: n={a} med={b} max={c}" for k, (a, b, c) in out.items()))
