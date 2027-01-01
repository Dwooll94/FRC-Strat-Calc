"""Infer auto/teleop periods from robot motion when Parallax found none (e.g. 2023 broadcasts).

usage: python3 -I infer_clock.py <compact_in_dir> <compact_out_dir>
Signal: mean robot speed from 1 s displacements (robust to position jitter), sampled every 0.2 s.
Auto start t0 maximises: motion during auto (t0..t0+14) minus 3x motion before t0 (t0-3..t0)
and during the disabled pause (t0+15.4..t0+16.8). Teleop start = first rise after t0+15.
"""
import json, math, os, sys
from collections import defaultdict

SRC, OUT = sys.argv[1], sys.argv[2]
# --pause-anchor: for clips that start mid-auto, anchor on the disabled pause between auto and teleop instead
PAUSE_ANCHOR = "--pause-anchor" in sys.argv[3:]
os.makedirs(OUT, exist_ok=True)
STEP = 0.2


def mean_speed_signal(rec):
    fps = rec["source_fps"]
    by = defaultdict(list)
    for f, team, al, x, y, vis in rec["samples"]:
        by[team].append((f / fps, x, y))
    tot = defaultdict(float); n = defaultdict(int)
    for pts in by.values():
        pts.sort()
        # average position in 0.2 s bins, then speed from bins 1 s apart
        b = defaultdict(list)
        for t, x, y in pts:
            b[int(t / STEP)].append((x, y))
        c = {k: (sum(p[0] for p in v) / len(v), sum(p[1] for p in v) / len(v)) for k, v in b.items()}
        for k, (x, y) in c.items():
            k2 = k + int(round(1 / STEP))
            if k2 in c:
                tot[k] += math.hypot(c[k2][0] - x, c[k2][1] - y); n[k] += 1
    return {k: tot[k] / n[k] for k in n}


def win(sig, a, b):
    ks = [k for k in range(int(a / STEP), int(b / STEP)) if k in sig]
    return sum(sig[k] for k in ks) / len(ks) if ks else None


for fn in sorted(os.listdir(SRC)):
    if not fn.endswith(".json"):
        continue
    rec = json.load(open(os.path.join(SRC, fn)))
    fps = rec["source_fps"]
    sig = mean_speed_signal(rec)
    if not sig:
        print(fn, "no data"); continue
    tmax = max(sig) * STEP
    best = None
    for k in range(int(5 / STEP), int(min(12, tmax - 140) / STEP) + 1):  # broadcast clips start ~6 s before the match
        t0 = k * STEP
        pre, auto, pause = win(sig, t0 - 3, t0), win(sig, t0 + 0.5, t0 + 14), win(sig, t0 + 15.4, t0 + 16.8)
        if None in (pre, auto, pause):
            continue
        score = auto - 3 * pre - 3 * pause
        if best is None or score > best[0]:
            best = (score, t0, pre, auto, pause)
    if PAUSE_ANCHOR:
        # quietest 1.6 s window 12-32 s into the clip with motion on both sides; teleop = first rise after it
        cands = []
        for k in range(int(12 / STEP), int(32 / STEP)):
            q = win(sig, k * STEP, k * STEP + 1.6)
            before, after_ = win(sig, k * STEP - 4, k * STEP - 1), win(sig, k * STEP + 2.6, k * STEP + 6)
            if None not in (q, before, after_):
                cands.append((q - 0.2 * min(before, after_), k * STEP))
        if cands:
            _, qs = min(cands)
            tele = next((k * STEP for k in range(int(qs / STEP), int((qs + 6) / STEP)) if sig.get(k, 0) > 0.5), qs + 2)
            t0 = tele - 18.0
            pre = win(sig, max(t0 - 3, 0), max(t0, 0.2)) or 0.0
            auto = win(sig, max(t0 + 0.5, 0), t0 + 14) or 0.0
            pause = win(sig, qs, qs + 1.6)
            best = (0, t0, pre, auto, pause)
    if best is None:
        print(fn, "no onset found"); continue
    _, t0, pre, auto, pause = best
    tele = next((k * STEP for k in range(int((t0 + 15) / STEP), int((t0 + 21) / STEP)) if sig.get(k, 0) > 0.5), t0 + 18)
    tele_off = 18.0 if PAUSE_ANCHOR else tele - t0
    if not 16.0 <= tele_off <= 19.5:
        tele_off = 18.0  # implausible rise; fall back to nominal
    teleop_mean = win(sig, t0 + tele_off + 1, t0 + 150)
    late = win(sig, t0 + 156, t0 + 166)
    f0 = round(t0 * fps)
    rec["periods"] = [{"label": "auto", "start_frame": f0, "end_frame": f0 + round(15 * fps), "start_method": "motion"},
                      {"label": "teleop", "start_frame": f0 + round(tele_off * fps), "end_frame": f0 + round((tele_off + 135) * fps),
                       "start_method": "motion"}]
    json.dump(rec, open(os.path.join(OUT, fn), "w"))
    ok = (pause < 0.35) if PAUSE_ANCHOR else (pre < 0.2 and pause < 0.35 and auto > 0.6)
    print(f"{fn:24s} auto start {t0:6.1f}s  teleop +{tele_off:4.1f}s  mean speed: before {pre:.2f}  auto {auto:.2f}  "
          f"pause {pause:.2f}  teleop {teleop_mean:.2f}  after end {late if late is not None else float('nan'):.2f}  {'OK' if ok else 'CHECK'}")
