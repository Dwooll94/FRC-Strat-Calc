"""Convert TBA Zebra MotionWorks JSON (2023) to the compact replay format used by einstein_analyze.py.

usage: python3 -I zebra_to_compact.py <raw_dir> <out_dir>
Zebra 2023 frame: feet, 10 Hz, rotated 180 deg vs WPILib (blue wall at x=54 ft, substations at low y).
Clock: Zebra t=0 is auto start; auto 15 s, ~3 s pause, teleop 135 s -> teleop starts at sample 180.
"""
import json, os, sys

RAW, OUT = sys.argv[1], sys.argv[2]
FT = 0.3048
L, W = 16.541, 8.016
os.makedirs(OUT, exist_ok=True)
n_ok = 0
for fn in sorted(os.listdir(RAW)):
    if not fn.endswith(".json"):
        continue
    z = json.load(open(os.path.join(RAW, fn)))
    if not z or not z.get("times"):
        continue
    mk = fn[:-5]
    times = z["times"]
    samples = []
    roster = {}
    for alliance, teams in z["alliances"].items():
        for r in teams:
            team = r["team_key"].removeprefix("frc")
            roster.setdefault(alliance, []).append(team)
            for i, (x, y) in enumerate(zip(r["xs"], r["ys"])):
                if x is None or y is None:
                    continue
                frame = round(times[i] * 10)
                samples.append([frame, team, alliance, round(L - x * FT, 3), round(W - y * FT, 3), True])
    rec = {"match_key": mk, "source": "zebra", "source_fps": 10.0,
           "periods": [{"label": "auto", "start_frame": 0, "end_frame": 150},
                       {"label": "teleop", "start_frame": 180, "end_frame": 1530}],
           "roster": roster, "samples": samples}
    json.dump(rec, open(os.path.join(OUT, mk + ".json"), "w"))
    n_ok += 1
print("converted", n_ok)
