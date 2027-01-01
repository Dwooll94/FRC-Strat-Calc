import { readFileSync } from 'node:fs';
const phys = await import(process.argv[3]);
const z = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const r2 = (x: number) => Math.round(x * 100) / 100;
const ratio = (50 / 18) * (16 / 28) * (45 / 15); // MK4i L3 stages with 18T pinion
const freeFalcon = (6380 / ratio / 60) * Math.PI * 0.1016; // m/s, 4" wheel
console.log('ratio', r2(ratio), 'Falcon free', r2(freeFalcon), 'm/s =', r2(freeFalcon / 0.3048), 'ft/s');
// Falcon approximated as Kraken non-FOC with the same wheel free speed
const dt = { ...phys.DEFAULT_DRIVETRAIN, module: null, foc: false, gearRatio: (ratio * 6000) / 6380, massLb: 135 };
const l3 = { ...dt, gearRatio: (6.12 * 6000) / 6380 };
for (const [n, d] of [['2910 18T L3 (23 ft/s)', dt], ['stock L3 6.12 (≈17.5 ft/s)', l3]] as const) {
  const s = phys.driveStats(d);
  console.log(n, 'model top', r2(s.topSpeed), 'accel', r2(s.maxAccel), 'leg 12.7m', r2(phys.legMotion(d, 12.7, 0, 'stop').time), 'leg 13.5m', r2(phys.legMotion(d, 13.5, 0, 'stop').time));
}
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); const k = (s.length - 1) * p, f = Math.floor(k), c = Math.min(f + 1, s.length - 1); return s[f] + (s[c] - s[f]) * (k - f); };
const L = z.legs.filter((l: any) => l.team === 2910 && /substation->grid|grid->.*substation/.test(`${l.from}->${l.to}`));
console.log('2910 long legs n', L.length, 't p10/p25/med', [.1, .25, .5].map((p) => r2(q(L.map((l: any) => l.t), p))), 'd med', r2(q(L.map((l: any) => l.d), .5)),
  'vmax med/max', r2(q(L.map((l: any) => l.vmax), .5)), r2(Math.max(...L.map((l: any) => l.vmax))));
