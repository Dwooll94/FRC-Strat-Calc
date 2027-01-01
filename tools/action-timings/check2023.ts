// 2023 Zebra legs vs the app drive model, and bestRatio flatness 2023 vs 2026.
// usage: node check2023.ts <zebra2023_stops.json> <full.json (2026 analysis)> <physics.ts>
import { readFileSync } from 'node:fs';
const [, , zPath, p26Path, physPath] = process.argv;
const phys = await import(physPath);
const z = JSON.parse(readFileSync(zPath, 'utf8'));
const a26 = JSON.parse(readFileSync(p26Path, 'utf8'));
const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return NaN;
  const k = (s.length - 1) * p, f = Math.floor(k), c = Math.min(f + 1, s.length - 1);
  return s[f] + (s[c] - s[f]) * (k - f);
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const dt = { ...phys.DEFAULT_DRIVETRAIN };
// 2023-era Falcon L3-class drive approximated by Kraken non-FOC at the same free speed (Falcon 6380 rpm, 6.12:1, 4")
const falconL3 = { ...phys.DEFAULT_DRIVETRAIN, module: null, foc: false, gearRatio: (6.12 * 6000) / 6380, massLb: 150 };

const long = z.legs.filter((l: any) => /substation->grid|grid->.*substation/.test(`${l.from}->${l.to}`));
console.log(`2023pncmp Zebra substation<->grid legs n=${long.length}`);
console.log('  d bin     n  measured p10/p25/med   straightness(d/path) med   model leg (X3 11T FOC)   model leg (Falcon L3-equiv)');
for (const [lo, hi] of [[9, 11], [11, 13], [13, 15], [15, 18]]) {
  const b = long.filter((l: any) => l.d >= lo && l.d < hi);
  if (b.length < 5) continue;
  const dm = q(b.map((l: any) => l.d), 0.5);
  const ts = b.map((l: any) => l.t);
  console.log(`  ${lo}-${hi} m ${String(b.length).padStart(4)}  ${r2(q(ts, .1))}/${r2(q(ts, .25))}/${r2(q(ts, .5))} s` +
    `   ${r2(q(b.map((l: any) => l.d / l.path), .5))}` +
    `   ${r2(phys.legMotion(dt, dm, 0, 'stop').time)} s @${r2(dm)}m   ${r2(phys.legMotion(falconL3, dm, 0, 'stop').time)} s`);
}
for (const [name, d] of [['X3 11T FOC', dt], ['Falcon L3-equiv', falconL3]] as const) {
  const s = phys.driveStats(d);
  console.log(`  ${name}: ratio ${r2(d.gearRatio)} top ${r2(s.topSpeed)} m/s accel ${r2(s.maxAccel)}`);
}

// bestRatio flatness: total drive time vs ratio, relative to the optimum, per year's leg set
const asLegs = (ds: number[]) => ds.map((d) => ({ from: { x: 0, y: 0 }, to: { x: d, y: 0 }, d, arrive: 'stop', carry: 0 }));
const sets: [string, number[]][] = [
  ['2023 Zebra all legs >=1 m', z.legs.filter((l: any) => l.d >= 1).map((l: any) => l.d)],
  ['2023 Zebra substation<->grid only', long.map((l: any) => l.d)],
  ['2026 Parallax elite rest-to-rest', (a26.moves_elite ?? []).map((m: any) => m.d)],
];
const ratios = [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9];
console.log(`\nTotal drive time vs ratio, % over best (Kraken FOC, 140 lb):  ${ratios.join('   ')}`);
for (const [name, ds] of sets) {
  if (!ds.length) continue;
  const legs = asLegs(ds);
  const best = phys.bestRatio(dt, legs);
  const row = ratios.map((r) => ((phys.totalDriveTime({ ...dt, gearRatio: r }, legs) / best.time - 1) * 100).toFixed(1).padStart(5));
  console.log(`  ${name} (n=${ds.length}, median d ${r2(q(ds, .5))} m): best ${best.ratio}:1 (${r2(phys.freeSpeedFps(best.ratio, true))} ft/s)  ${row.join(' ')}`);
}
