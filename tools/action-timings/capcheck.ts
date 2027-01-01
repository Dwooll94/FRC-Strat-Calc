// Capped drive model vs measured legs (2026 elite short moves, 2023 Zebra elite long legs).
import { readFileSync } from 'node:fs';
const [, , physPath, fullPath, zPath] = process.argv;
const phys = await import(physPath);
const f26 = JSON.parse(readFileSync(fullPath, 'utf8')).moves_elite.filter((m: any) => !m.crossesBarrier);
const z = JSON.parse(readFileSync(zPath, 'utf8')).legs;
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); const k = (s.length - 1) * p, f = Math.floor(k), c = Math.min(f + 1, s.length - 1); return s[f] + (s[c] - s[f]) * (k - f); };
const r2 = (x: number) => x.toFixed(2);
const D = phys.DEFAULT_DRIVETRAIN;
const d254 = { ...D, module: null, gearRatio: 8.1, massLb: 150 };
const dL3 = { ...D, module: null, foc: false, gearRatio: (6.12 * 6000) / 6380, massLb: 150 };
const d2910 = { ...D, module: null, foc: true, gearRatio: (4.76 * 5800) / 6080, massLb: 150, supplyLimit: 70 };
const show = (name: string, dt: any, legs: [number, number][], edges: number[][]) => {
  for (const [lo, hi] of edges) {
    const b = legs.filter(([d]) => d >= lo && d < hi); if (b.length < 4) continue;
    const dm = q(b.map((x) => x[0]), 0.5), ts = b.map((x) => x[1]);
    const m = phys.legMotion(dt, dm, 0, 'stop').time, mLow = phys.legMotion({ ...dt, lowProfile: true }, dm, 0, 'stop').time;
    console.log(`${name} d ${r2(dm)} n ${b.length}: measured p25/med ${r2(q(ts, .25))}/${r2(q(ts, .5))}  model ${r2(m)}  low-profile ${r2(mLow)}`);
  }
};
show('2026 254-like', d254, f26.map((m: any) => [m.d, m.dur]), [[1, 2], [2, 3.5], [3.5, 6]]);
const sel = (l: any) => /grid/.test(l.from + l.to) && /substation/.test(l.from + l.to) && l.d / l.path >= 0.85;
show('2023 L3-equiv', dL3, z.filter((l: any) => l.elite && l.team !== 2910 && sel(l)).map((l: any) => [l.d, l.t]), [[11, 12.5], [12.5, 13.5], [13.5, 15]]);
show('2023 all elite legs (unfiltered) L3', dL3, z.filter((l: any) => l.elite && l.team !== 2910 && /grid/.test(l.from + l.to) && /substation/.test(l.from + l.to)).map((l: any) => [l.d, l.t]), [[11, 12.5], [12.5, 13.5], [13.5, 15]]);
show('2023 2910 (low)', { ...d2910, lowProfile: true }, z.filter((l: any) => l.team === 2910 && sel(l)).map((l: any) => [l.d, l.t]), [[11, 15]]);
for (const [n, dt] of [['254-like', d254], ['L3-equiv', dL3], ['default X3 11T FOC', D]] as const) {
  const s = phys.driveStats(dt), sl = phys.driveStats({ ...dt, lowProfile: true });
  const free = phys.freeSpeedFps(dt.gearRatio, dt.foc !== false) * 0.3048;
  console.log(`${n}: free ${r2(free)} m/s; top ${r2(s.topSpeed)} (${Math.round(100 * s.topSpeed / free)}%), accel ${r2(s.maxAccel)}, brake ${r2(s.brake)} | low: top ${r2(sl.topSpeed)} accel ${r2(sl.maxAccel)}`);
}
