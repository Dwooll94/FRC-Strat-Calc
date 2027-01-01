"""Measured launches from rest (Zebra 2023) vs a Python port of src/physics.ts profile().

usage: python3 -I launch_check.py <zebra_raw_dir> <team> [events...]
Distance-from-rest-point vs time is compared (no differentiation of 10 Hz data).
"""
import json, math, os, sys, statistics as st

RAW, TEAM = sys.argv[1], "frc" + sys.argv[2]
EVENTS = set(sys.argv[3:])
FT = 0.3048

MOTORS_DB = {
    "kraken": dict(freeRpm=6000, stallTorque=7.09, stallCurrent=366),
    "kraken_foc": dict(freeRpm=5800, stallTorque=9.37, stallCurrent=483),
    "falcon": dict(freeRpm=6380, stallTorque=4.69, stallCurrent=257),
    "falcon_foc": dict(freeRpm=6080, stallTorque=5.84, stallCurrent=304),
}


def profile(motor, gr, mass_lb, stator, supply, cof, wheel_r=0.0508, t_max=3.0, dt=0.004, n_motors=4):
    """Port of physics.ts profile(): returns lists t, x, v."""
    SPEED_EFF, BATTERY_V, BATTERY_R, TORQUE_EFF, G, N = 0.95, 12.3, 0.018, 0.95, 9.81, n_motors
    m = mass_lb * 0.4536
    mo = MOTORS_DB[motor]
    kt = mo["stallTorque"] / mo["stallCurrent"]
    R = 12 / mo["stallCurrent"]
    wFree = mo["freeRpm"] * 2 * math.pi / 60 * SPEED_EFF
    ke = 12 / wFree
    statorLim = max(1, min(mo["stallCurrent"], stator))
    supplyLim = max(1, supply)
    traction = cof * m * G
    R4 = N * BATTERY_R

    def current(w):
        emf = ke * w
        I = max(0.0, (BATTERY_V - emf) / (R + R4))
        isup = I
        if I > statorLim:
            I = statorLim
            P = I * (I * R + emf)
            disc = BATTERY_V ** 2 - 4 * R4 * P
            isup = (BATTERY_V - math.sqrt(disc)) / (2 * R4) if disc > 0 else math.inf
        if isup > supplyLim:
            vb = BATTERY_V - R4 * supplyLim
            Is = (-emf + math.sqrt(emf * emf + 4 * R * supplyLim * vb)) / (2 * R)
            I = max(0.0, min(I, Is, (vb - emf) / R))
        return I

    def force(v):
        w = v / wheel_r * gr
        return min(traction, N * kt * current(w) * gr * TORQUE_EFF / wheel_r)

    t, x, v = [0.0], [0.0], [0.0]
    while t[-1] < t_max:
        a1 = force(v[-1]) / m
        vm = v[-1] + a1 * dt / 2
        a2 = force(vm) / m
        v.append(v[-1] + a2 * dt); x.append(x[-1] + vm * dt); t.append(t[-1] + dt)
    return t, x, v


def x_at(prof, tq):
    t, x, _ = prof
    i = min(int(tq / (t[1] - t[0])), len(x) - 1)
    return x[i]


# ---- measured launches ----
launches = []
for fn in sorted(os.listdir(RAW)):
    if EVENTS and fn.split("_")[0] not in EVENTS:
        continue
    z = json.load(open(os.path.join(RAW, fn)))
    if not z or not z.get("times"):
        continue
    T = z["times"]
    for teams in z["alliances"].values():
        for r in teams:
            if r["team_key"] != TEAM:
                continue
            xs = [None if a is None else a * FT for a in r["xs"]]
            ys = [None if a is None else a * FT for a in r["ys"]]
            n = len(T)
            i = 3
            while i < n - 25:
                win = [(xs[k], ys[k]) for k in range(i - 3, i + 1)]
                if any(p[0] is None for p in win):
                    i += 1; continue
                cx = sum(p[0] for p in win) / 4; cy = sum(p[1] for p in win) / 4
                if max(math.hypot(p[0] - cx, p[1] - cy) for p in win) > 0.04:  # at rest for 0.3 s
                    i += 1; continue
                # launch start: last sample still within 5 cm of the rest point
                j = i
                while j < n - 1 and xs[j + 1] is not None and math.hypot(xs[j + 1] - cx, ys[j + 1] - cy) < 0.05:
                    j += 1
                if j - i > 30 or j > n - 22:
                    i = j + 1; continue
                seg = [(T[k] - T[j], math.hypot(xs[k] - cx, ys[k] - cy)) for k in range(j, j + 21) if xs[k] is not None]
                if len(seg) < 21:
                    i = j + 1; continue
                # straight-ish: displacement at 2 s vs path length
                path = sum(math.hypot(xs[k + 1] - xs[k], ys[k + 1] - ys[k]) for k in range(j, j + 20))
                if seg[-1][1] / max(path, 1e-6) > 0.9 and seg[10][1] > 1.0:
                    # sub-sample start correction: extrapolate the first moving samples back to d = 0
                    launches.append({"match": fn[:-5], "d": [round(s[1], 3) for s in seg]})
                i = j + 20
print(f"{TEAM}: {len(launches)} straight launches from rest (moving >1 m in the first 1 s)")
grid = [0.3, 0.5, 0.7, 1.0, 1.5, 2.0]
meas = {g: [L["d"][round(g * 10)] for L in launches] for g in grid}
pc = lambda xs, p: sorted(xs)[min(len(xs) - 1, int(p * (len(xs) - 1) + 0.5))]
print("t (s)            " + "  ".join(f"{g:5.1f}" for g in grid))
for p in (0.5, 0.75, 0.9, 1.0):
    print(f"measured p{int(p*100):<3d}     " + "  ".join(f"{pc(meas[g], p):5.2f}" for g in grid))
# ---- model variants ----
variants = [
    ("4x falcon 4.76 150lb stator80 sup60 (app defaults)", ("falcon", 4.76, 150, 80, 60, 1.1)),
    ("8x falcon FOC 4.75 150lb sup30 (2910 code)", ("falcon_foc", 4.75, 150, 999, 30, 1.1, 0.0508, 3.0, 0.004, 8)),
    ("8x falcon FOC 4.75 150lb sup30, cof 0.9", ("falcon_foc", 4.75, 150, 999, 30, 0.9, 0.0508, 3.0, 0.004, 8)),
    ("8x falcon FOC 4.75 165lb sup30", ("falcon_foc", 4.75, 165, 999, 30, 1.1, 0.0508, 3.0, 0.004, 8)),
]
for name, args in variants:
    prof = profile(*args)
    print(f"model {name:52s}" + "  ".join(f"{x_at(prof, g):5.2f}" for g in grid) + f"   v@2s {prof[2][int(2/0.004)]:.2f}")
# best-fit constant-accel + cap to the p90 envelope (for reference)
best = None
for a in [x / 4 for x in range(8, 60)]:
    for vc in [x / 10 for x in range(30, 72)]:
        e = 0
        for g in grid:
            tt = min(g, vc / a); xm = 0.5 * a * tt * tt + vc * max(0, g - vc / a)
            e += (xm - pc(meas[g], 0.9)) ** 2
        if best is None or e < best[0]:
            best = (e, a, vc)
print(f"p90 envelope ≈ constant accel {best[1]} m/s² to {best[2]} m/s (rms {math.sqrt(best[0]/len(grid)):.2f} m)")
