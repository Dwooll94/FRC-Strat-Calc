import type { ArriveKind, Drivetrain, FieldPoint, X2Set } from './types';

/**
 * Straight-line drive time for a swerve robot with 4 × Kraken X60 drive motors (FOC optional) and 4" wheels.
 *
 * Each motor follows a linear torque–speed curve, capped by the stator current limit; total force is
 * capped by wheel traction (μ·m·g). The robot accelerates from rest, then brakes at the best rate the
 * current limit / traction allow, so it stops on the target. Losses are lumped into two efficiencies.
 *
 * Real drivers don't use all of that. Match tracking (2023 Zebra, Einstein 2023–2026) shows robots level off
 * at about 65–92% of free speed (and rarely above ~4.5 m/s) and launch at about 4–6 m/s², well under the traction limit. Taller robots
 * have to be gentler (tipping, driver caution); very low, compact robots get closer to the physics. So the
 * profile is capped at a fraction of free speed and at an acceleration/braking limit, with higher caps
 * for a robot marked very low and compact. See docs/elite-action-timings.md, "Driving".
 */

export const KRAKEN_X60 = { freeRpm: 6000, stallTorque: 7.09, stallCurrent: 366 };
export const KRAKEN_X60_FOC = { freeRpm: 5800, stallTorque: 9.37, stallCurrent: 483 };
export const WHEEL_RADIUS = 0.0508; // 4" wheel, m
const MOTORS = 4;
const G = 9.81;
/** Fraction of theoretical free speed reached in practice (friction, scrub), on top of battery sag. */
const SPEED_EFF = 0.95;
/** Battery voltage under moderate load, and battery + wiring + breaker resistance (Ω). */
const BATTERY_V = 12.3;
const BATTERY_R = 0.018;
/** Gearbox / wheel efficiency on torque. */
const TORQUE_EFF = 0.95;
const LB = 0.4536;

/**
 * Driver/software caps fitted to elite match tracking. Cruise speed is the lower of a fraction of theoretical
 * free speed and an absolute speed: tall robots top out around 4.2–4.6 m/s however tall they're geared
 * (2910 2023 at 23 ft/s held 62–70%, 3061 2024 at 19.5 ft/s 67%; 16 ft/s robots 87–91%).
 */
export const DRIVE_CAPS = {
  normal: { cruiseFraction: 0.9, maxSpeed: 4.5, accelCap: 6 },
  /** Very low and compact (1690 2024: held 5.0 m/s, 91% of free speed; 2910 2023: 5.55 m/s for 1 s, launches up to 8 m/s²). */
  lowProfile: { cruiseFraction: 0.92, maxSpeed: 5.5, accelCap: 8 },
};
export const driveCaps = (dt: Drivetrain) => (dt.lowProfile ? DRIVE_CAPS.lowProfile : DRIVE_CAPS.normal);

/**
 * WCP Swerve X2 (X2i / X2c / X2t share ratios). Gear path:
 * pinion → central double gear (top/bottom) → second-stage gear → 15T bevel → 45T bevel.
 */
export const X2_SETS: Record<X2Set, { top: number; bottom: number; second: number }> = {
  X1: { top: 54, bottom: 38, second: 18 },
  X2: { top: 54, bottom: 38, second: 16 },
  X3: { top: 54, bottom: 40, second: 16 },
  X4: { top: 54, bottom: 40, second: 14 },
};
export const STOCK_PINIONS = [10, 11, 12];
export const x2Ratio = (set: X2Set, pinion: number) => {
  const g = X2_SETS[set];
  return (g.top / Math.max(1, pinion)) * (g.second / g.bottom) * (45 / 15);
};
export const x2Label = (set: X2Set, pinion: number) => `${set} ${pinion}T`;

/** Theoretical free speed (ft/s), as in WCP's tables (non-FOC unless foc). */
export function freeSpeedFps(ratio: number, foc = false) {
  const rpm = (foc ? KRAKEN_X60_FOC : KRAKEN_X60).freeRpm / Math.max(1, ratio);
  return (rpm * Math.PI * 4) / 12 / 60;
}

export const DEFAULT_DRIVETRAIN: Drivetrain = {
  mode: 'field',
  gearRatio: x2Ratio('X3', 11),
  module: { set: 'X3', pinion: 11 },
  foc: true,
  massLb: 140,
  currentLimit: 80,
  supplyLimit: 60,
  wheelCof: 1.1,
  pathFactor: 1.15,
  legOverhead: 0.1,
  lowProfile: false,
};

interface Profile {
  /** Samples of the full-throttle acceleration run from rest. */
  t: Float64Array;
  x: Float64Array;
  v: Float64Array;
  n: number;
  /** Braking deceleration, m/s². */
  brake: number;
  /** Speed reached after the sampled run (≈ practical top speed), m/s. */
  topSpeed: number;
  /** Peak acceleration, m/s². */
  maxAccel: number;
}

const DT = 0.004;
const MAX_T = 6;
const cache = new Map<string, Profile>();

function profile(dt: Drivetrain): Profile {
  const key = `${dt.gearRatio}|${dt.massLb}|${dt.currentLimit}|${dt.supplyLimit}|${dt.wheelCof}|${dt.foc !== false}|${!!dt.lowProfile}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const gr = Math.max(1, dt.gearRatio);
  const m = Math.max(10, dt.massLb) * LB;
  const motor = dt.foc === false ? KRAKEN_X60 : KRAKEN_X60_FOC;
  // DC motor model: R from stall current at 12 V, back-EMF constant from free speed.
  const kt = motor.stallTorque / motor.stallCurrent;
  const R = 12 / motor.stallCurrent;
  const wFree = ((motor.freeRpm * 2 * Math.PI) / 60) * SPEED_EFF;
  const ke = 12 / wFree;
  const statorLim = Math.max(1, Math.min(motor.stallCurrent, dt.currentLimit));
  const supplyLim = Math.max(1, dt.supplyLimit ?? 60);
  const limTorque = kt * statorLim;
  const caps = driveCaps(dt);
  // Traction and the driver/software acceleration cap both limit the push; the cap also limits braking.
  const traction = Math.min(Math.max(0.1, dt.wheelCof) * m * G, caps.accelCap * m);
  const vCap = Math.min(caps.maxSpeed, caps.cruiseFraction * ((motor.freeRpm * 2 * Math.PI) / 60 / gr) * WHEEL_RADIUS);
  /** Stator current per motor at motor speed w: limited by voltage (with battery sag), stator limit and supply limit. */
  const R4 = MOTORS * BATTERY_R; // every motor's supply current flows through the battery
  const currentAt = (w: number) => {
    const emf = ke * w;
    // Full duty: I = (V0 − emf) / (R + 4·Rb), and supply current = stator current.
    let I = Math.max(0, (BATTERY_V - emf) / (R + R4));
    let isup = I;
    if (I > statorLim) {
      // Stator-limited: supply·Vbus = I·(IR + emf), with Vbus = V0 − 4·Rb·supply.
      I = statorLim;
      const P = I * (I * R + emf);
      const disc = BATTERY_V * BATTERY_V - 4 * R4 * P;
      isup = disc > 0 ? (BATTERY_V - Math.sqrt(disc)) / (2 * R4) : Infinity;
    }
    if (isup > supplyLim) {
      const vb = BATTERY_V - R4 * supplyLim;
      const Isupply = (-emf + Math.sqrt(emf * emf + 4 * R * supplyLim * vb)) / (2 * R);
      I = Math.max(0, Math.min(I, Isupply, (vb - emf) / R));
    }
    return I;
  };
  const forceAt = (v: number) => {
    if (v >= vCap) return 0;
    const w = (v / WHEEL_RADIUS) * gr; // motor rad/s
    const tq = kt * currentAt(w);
    return Math.min(traction, (MOTORS * tq * gr * TORQUE_EFF) / WHEEL_RADIUS);
  };
  const n = Math.ceil(MAX_T / DT) + 1;
  const t = new Float64Array(n);
  const x = new Float64Array(n);
  const v = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    // Midpoint integration.
    const a1 = forceAt(v[i - 1]) / m;
    const vm = v[i - 1] + (a1 * DT) / 2;
    const a2 = forceAt(vm) / m;
    v[i] = Math.min(vCap, v[i - 1] + a2 * DT);
    x[i] = x[i - 1] + vm * DT;
    t[i] = i * DT;
  }
  // Regenerative braking isn't limited by back-EMF, only by current limit and traction.
  const brake = Math.min(traction, (MOTORS * limTorque * gr) / WHEEL_RADIUS) / m;
  const p: Profile = { t, x, v, n, brake, topSpeed: v[n - 1], maxAccel: forceAt(0) / m };
  if (cache.size > 2000) cache.clear();
  cache.set(key, p);
  return p;
}

/** Max speed when driving into a wall-stop (bumpers absorb the rest). */
export const WALL_SPEED = 1.5;
/** Precise stops brake at this fraction of the maximum deceleration (controlled approach). */
export const PRECISE_BRAKE = 0.5;

/**
 * Drive `d` meters starting at speed `v0` (along the direction of travel), finishing per `arrive`:
 * stop → 0 m/s with gentle braking, wall → at most WALL_SPEED with full braking, through → no braking.
 * Returns the time and the speed at arrival.
 */
export function motion(dt: Drivetrain, d: number, v0: number, arrive: ArriveKind): { time: number; vOut: number } {
  if (!(d > 1e-3)) return { time: 0, vOut: arrive === 'through' ? v0 : 0 };
  const p = profile(dt);
  const last = p.n - 1;
  const vEnd = arrive === 'stop' ? 0 : arrive === 'wall' ? WALL_SPEED : Infinity;
  const a = p.brake * (arrive === 'stop' ? PRECISE_BRAKE : 1);
  // The motion ODE only depends on speed, so starting at v0 is the tail of the from-rest run.
  let i0 = 0;
  if (v0 > 1e-6) {
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p.v[mid] >= v0) hi = mid;
      else lo = mid;
    }
    i0 = p.v[last] < v0 ? last : hi;
  }
  const vStart = Math.max(v0, p.v[i0]);
  const brakeDist = (v: number) => (v > vEnd ? (v * v - vEnd * vEnd) / (2 * a) : 0);
  // Already too fast to slow down in time: brake the whole way.
  if (brakeDist(vStart) >= d) {
    const vOut = Math.sqrt(Math.max(0, vStart * vStart - 2 * a * d));
    return { time: (vStart - vOut) / a, vOut };
  }
  const x0 = p.x[i0];
  const t0 = p.t[i0];
  const reach = (i: number) => p.x[i] - x0 + brakeDist(p.v[i]);
  if (reach(last) < d) {
    // Still cruising at the end of the sampled run.
    const vl = Math.max(p.v[last], 1e-3);
    const cruise = (d - reach(last)) / vl;
    return { time: p.t[last] - t0 + cruise + (vl > vEnd ? (vl - vEnd) / a : 0), vOut: Math.min(vl, vEnd) };
  }
  let lo = i0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (reach(mid) >= d) hi = mid;
    else lo = mid;
  }
  const s0 = reach(lo);
  const s1 = reach(hi);
  const f = s1 > s0 ? Math.max(0, Math.min(1, (d - s0) / (s1 - s0))) : 0;
  const ti = p.t[lo] + f * (p.t[hi] - p.t[lo]) - t0;
  const vi = p.v[lo] + f * (p.v[hi] - p.v[lo]);
  return { time: ti + (vi > vEnd ? (vi - vEnd) / a : 0), vOut: Math.min(vi, vEnd) };
}

/** Seconds to drive `d` meters from rest to a precise stop in a straight line (no path factor / overhead). */
export function straightTime(dt: Drivetrain, d: number): number {
  return motion(dt, d, 0, 'stop').time;
}

export const dist = (a: FieldPoint, b: FieldPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** One drive leg as the sim drove it, so it can be re-timed with other gear ratios. */
export interface LegRec {
  from: FieldPoint;
  to: FieldPoint;
  /** Straight-line distance, m. */
  d: number;
  arrive: ArriveKind;
  /** Fraction of the previous leg's arrival speed carried into this leg (0 unless the previous leg was 'through'). */
  carry: number;
}

/** Cosine of the turn between two consecutive legs, floored at 0 (only forward momentum carries). */
export function turnCarry(prevFrom: FieldPoint, prevTo: FieldPoint, to: FieldPoint) {
  const ax = prevTo.x - prevFrom.x;
  const ay = prevTo.y - prevFrom.y;
  const bx = to.x - prevTo.x;
  const by = to.y - prevTo.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < 1e-6 || lb < 1e-6) return 0;
  return Math.max(0, (ax * bx + ay * by) / (la * lb));
}

/** Time for one leg (path factor + per-leg overhead included) and the speed it arrives with. */
export function legMotion(dt: Drivetrain, d: number, v0: number, arrive: ArriveKind) {
  if (d < 0.05) return { time: 0, vOut: arrive === 'through' ? v0 : 0 };
  const m = motion(dt, d * Math.max(1, dt.pathFactor), v0, arrive);
  return { time: m.time + Math.max(0, dt.legOverhead), vOut: arrive === 'through' ? m.vOut : 0 };
}

export function driveStats(dt: Drivetrain) {
  const p = profile(dt);
  return { topSpeed: p.topSpeed, maxAccel: p.maxAccel, brake: p.brake };
}

/** Total drive seconds for a recorded sequence of legs (speed carries through 'through' arrivals). */
export function totalDriveTime(dt: Drivetrain, legs: LegRec[]) {
  let s = 0;
  let v = 0;
  for (const l of legs) {
    const m = legMotion(dt, l.d, v * l.carry, l.arrive);
    s += m.time;
    v = m.vOut;
  }
  return s;
}

/** Ratios within this fraction of the fastest count as equally fast; the one with the most torque wins. */
export const RATIO_TIE = 0.0025;

/**
 * Gear ratio (4:1 – 10:1) that minimizes total drive time over these legs. When many ratios are about
 * equally fast (short legs, where the acceleration cap binds), pick the one with the most torque
 * (highest ratio): it pushes harder and draws less current for the same cycle time.
 */
export function bestRatio(dt: Drivetrain, legs: LegRec[]) {
  const runs: { ratio: number; time: number }[] = [];
  for (let r = 4; r <= 10.0001; r += 0.05) {
    const ratio = Math.round(r * 100) / 100;
    runs.push({ ratio, time: totalDriveTime({ ...dt, gearRatio: ratio }, legs) });
  }
  const fastest = Math.min(...runs.map((x) => x.time));
  let best = { ratio: dt.gearRatio, time: Infinity };
  for (const x of runs) if (x.time <= fastest * (1 + RATIO_TIE) + 1e-9) best = x;
  return best;
}

export interface GearOption {
  label: string;
  ratio: number;
  module: { set: X2Set; pinion: number };
  /** Ships in WCP's ratio kits (10–12T pinions). */
  stock: boolean;
}

/** Stock WCP X2 options, plus non-stock pinions (9–14T) on the set the robot already has. */
export function gearOptions(ownedSet: X2Set | null): GearOption[] {
  const out: GearOption[] = [];
  for (const set of Object.keys(X2_SETS) as X2Set[]) {
    const pinions = set === ownedSet ? [9, 10, 11, 12, 13, 14] : STOCK_PINIONS;
    for (const pinion of pinions) {
      out.push({ label: x2Label(set, pinion), ratio: x2Ratio(set, pinion), module: { set, pinion }, stock: STOCK_PINIONS.includes(pinion) });
    }
  }
  return out;
}
