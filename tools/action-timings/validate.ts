// Compare measured rest-to-rest move times with the app's drive model.
// Usage: node validate.ts <analysis.json> <project physics.ts path>
import { readFileSync } from 'node:fs';

const [, , analysisPath, physicsPath] = process.argv;
const phys = await import(physicsPath);
const a = JSON.parse(readFileSync(analysisPath, 'utf8'));

type Move = { team: number; d: number; dur: number; vmax: number; auto: boolean };

// SDS MK5n R1 11T: 254 quote ~12.5 ft/s free speed (Kraken X60). Solve the ratio from that quote.
const ratioFor = (fps: number, foc: boolean) => ((foc ? 5800 : 6000) * Math.PI * 4) / 12 / 60 / fps;
const configs: Record<string, any> = {
  '254 (12.5 ft/s, FOC, 150 lb)': { ...phys.DEFAULT_DRIVETRAIN, module: null, gearRatio: ratioFor(12.5, true), foc: true, massLb: 150 },
  '254 (12.5 ft/s, non-FOC, 150 lb)': { ...phys.DEFAULT_DRIVETRAIN, module: null, gearRatio: ratioFor(12.5, false), foc: false, massLb: 150 },
  'App default (X3 11T, FOC, 140 lb)': { ...phys.DEFAULT_DRIVETRAIN },
};

const quant = (xs: number[], p: number) => {
  const s = [...xs].sort((x, y) => x - y);
  if (!s.length) return NaN;
  const k = (s.length - 1) * p;
  const f = Math.floor(k);
  const c = Math.min(f + 1, s.length - 1);
  return s[f] + (s[c] - s[f]) * (k - f);
};
const r2 = (x: number) => Math.round(x * 100) / 100;

for (const [name, dt] of Object.entries(configs)) {
  const st = phys.driveStats(dt);
  console.log(`\n== ${name}: ratio ${r2(dt.gearRatio)}:1, top ${r2(st.topSpeed)} m/s, accel ${r2(st.maxAccel)} m/s², brake ${r2(st.brake)}`);
  for (const [label, moves] of [['254', a.moves_254], ['elite', a.moves_elite]] as [string, Move[]][]) {
    if (!moves.length) continue;
    const rows = moves.map((m) => {
      const pure = phys.straightTime(dt, m.d);
      const leg = phys.legMotion(dt, m.d, 0, 'stop').time; // path factor + overhead
      return { ...m, pure, leg, ratioPure: m.dur / pure, ratioLeg: m.dur / leg, extra: m.dur - pure };
    });
    // the fastest quartile of moves is the "trying hard" envelope
    const bins: [number, number][] = [[1, 2], [2, 3.5], [3.5, 6], [6, 12]];
    console.log(`  ${label}: n=${rows.length}`);
    console.log('    d bin   n  measured p25/med   model pure   model leg(+1.15 path, +0.4s)   measured - pure (p25/med)');
    for (const [lo, hi] of bins) {
      const b = rows.filter((r) => r.d >= lo && r.d < hi);
      if (!b.length) continue;
      const dm = quant(b.map((r) => r.d), 0.5);
      console.log(
        `    ${lo}-${hi} m ${String(b.length).padStart(3)}  ${r2(quant(b.map((r) => r.dur), 0.25))}/${r2(quant(b.map((r) => r.dur), 0.5))} s` +
          `   ${r2(phys.straightTime(dt, dm))} s @${r2(dm)}m   ${r2(phys.legMotion(dt, dm, 0, 'stop').time)} s` +
          `   ${r2(quant(b.map((r) => r.extra), 0.25))}/${r2(quant(b.map((r) => r.extra), 0.5))} s`,
      );
    }
    // best-fit constant overhead for pure motion (median of residuals)
    console.log(`    median(measured - pure) = ${r2(quant(rows.map((r) => r.extra), 0.5))} s; p25 = ${r2(quant(rows.map((r) => r.extra), 0.25))} s`);
  }
}

// Does bestRatio, fed 254-like 2026 legs, pick "low speed, high acceleration"? Use the elite move distances.
const legs = (a.moves_elite as Move[]).map((m) => ({ from: { x: 0, y: 0 }, to: { x: m.d, y: 0 }, d: m.d, arrive: 'stop', carry: 0 }));
if (legs.length) {
  const dt = configs['254 (12.5 ft/s, FOC, 150 lb)'];
  const best = phys.bestRatio(dt, legs);
  console.log(`\nbestRatio over ${legs.length} elite rest-to-rest legs: ${best.ratio}:1 (${r2(phys.freeSpeedFps(best.ratio, true))} ft/s FOC); 254 ran ~${r2(dt.gearRatio)}:1`);
}
