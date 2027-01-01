// Simulate every Einstein match 2023–2026 with the real-robot recipes and compare with actual scores (less fouls)
// and with the division-OPR baseline. Writes /tmp/realdata/correlate.json and prints a summary to correlate.txt.
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { makeState } from '../../src/presets';
import { opponentEvents, simulateMatch, summarizeEvents } from '../../src/sim';
import { buildRealRobot, hubWindows2026, type RealVariant, type RealYearData } from '../../src/realRobots';
import type { GameConfig } from '../../src/types';

type Row = { year: number; key: string; side: 'red' | 'blue'; actual: number; opr: number; div: number; divNoTraffic: number; trk: number };

const stats = (pred: number[], act: number[]) => {
  const n = pred.length;
  const mp = pred.reduce((a, b) => a + b, 0) / n, ma = act.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (pred[i] - mp) * (act[i] - ma); sxx += (pred[i] - mp) ** 2; syy += (act[i] - ma) ** 2; }
  const mae = pred.reduce((s, p, i) => s + Math.abs(p - act[i]), 0) / n;
  const bias = mp - ma;
  return { r: sxy / Math.sqrt(sxx * syy), mae, bias, maeAfterBias: pred.reduce((s, p, i) => s + Math.abs(p - bias - act[i]), 0) / n };
};

it('correlate', () => {
  const rows: Row[] = [];
  for (const year of [2023, 2024, 2025, 2026]) {
    const data: RealYearData = JSON.parse(readFileSync(`src/data/real/${year}.json`, 'utf8'));
    const { game } = makeState(String(year));
    const recipe = (team: number, v: RealVariant) => {
      const r = data.recipes.find((x) => x.team === team && x.variant === v);
      if (!r) throw new Error(`no recipe ${year} ${team} ${v}`);
      return r;
    };
    const alliance = (teams: number[], v: RealVariant, first: number) =>
      teams.map((t, i) => buildRealRobot(game, recipe(t, v), first + i, teams.filter((x) => x !== t).map((x) => recipe(x, v))));
    for (const m of data.matches) {
      const sideGame = (side: 'red' | 'blue'): GameConfig | undefined => {
        if (year !== 2026 || !m.activeShifts) return undefined;
        const g = structuredClone(game);
        g.targets[0].activeWindows = hubWindows2026(m.activeShifts[side]);
        return g;
      };
      const run = (v: RealVariant, traffic: boolean) => {
        const res = simulateMatch(game, alliance(m.red, v, 0), alliance(m.blue, v, 3), { traffic, redGame: sideGame('red'), blueGame: sideGame('blue') });
        return {
          red: summarizeEvents(game, [...res.red.events, ...opponentEvents(game, res.blue)]).total,
          blue: summarizeEvents(game, [...res.blue.events, ...opponentEvents(game, res.red)]).total,
        };
      };
      const div = run('division', true), divNo = run('division', false), trk = run('tracking', true);
      for (const side of ['red', 'blue'] as const) {
        rows.push({
          year, key: m.key, side, actual: m.actual[side],
          opr: m[side].reduce((s, t) => s + (data.opr[String(t)] ?? 0), 0),
          div: div[side], divNoTraffic: divNo[side], trk: trk[side],
        });
      }
    }
  }
  const out: string[] = [];
  const models = ['opr', 'div', 'divNoTraffic', 'trk'] as const;
  const label = { opr: 'Sum of division OPRs (baseline)', div: 'Sim, division robots, traffic', divNoTraffic: 'Sim, division robots, no traffic', trk: 'Sim, tracking robots, traffic' };
  for (const year of [2023, 2024, 2025, 2026, 0]) {
    const R = rows.filter((r) => !year || r.year === year);
    out.push(`\n== ${year || 'all years (per-year z-scores for r)'}: ${R.length} alliance scores, actual mean ${(R.reduce((s, r) => s + r.actual, 0) / R.length).toFixed(1)}`);
    for (const k of models) {
      if (year) {
        const s = stats(R.map((r) => r[k]), R.map((r) => r.actual));
        // Winner: compare the two sides of each match.
        let right = 0, n = 0;
        const mr: number[] = [], ma: number[] = [];
        for (let i = 0; i < R.length; i += 2) {
          const a = R[i], b = R[i + 1];
          if (a.actual === b.actual) continue;
          n++;
          if (Math.sign(a[k] - b[k]) === Math.sign(a.actual - b.actual)) right++;
          mr.push(a[k] - b[k]); ma.push(a.actual - b.actual);
        }
        const margin = stats(mr, ma);
        out.push(`  ${label[k].padEnd(36)} r ${s.r.toFixed(2)}  MAE ${s.mae.toFixed(1)}  bias ${s.bias >= 0 ? '+' : ''}${s.bias.toFixed(1)}  MAE after bias ${s.maeAfterBias.toFixed(1)}  winner ${right}/${n}  margin r ${margin.r.toFixed(2)}`);
      } else {
        const z = (yr: number, key: 'actual' | typeof k) => {
          const v = rows.filter((r) => r.year === yr).map((r) => r[key]);
          const m = v.reduce((a, b) => a + b, 0) / v.length;
          const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
          return v.map((x) => (x - m) / sd);
        };
        const pz = [2023, 2024, 2025, 2026].flatMap((y) => z(y, k));
        const az = [2023, 2024, 2025, 2026].flatMap((y) => z(y, 'actual'));
        out.push(`  ${label[k].padEnd(36)} r ${stats(pz, az).r.toFixed(2)}`);
      }
    }
  }
  writeFileSync('/tmp/realdata/correlate.txt', out.join('\n'));
  writeFileSync('/tmp/realdata/correlate.json', JSON.stringify(rows, null, 1));
});
