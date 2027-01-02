import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { makeState } from '../../src/presets';
import { simulateMatch } from '../../src/sim';
import { buildRealRobot, type RealYearData } from '../../src/realRobots';
it('breakdown', () => {
  const out: string[] = [];
  const year = Number(process.env.Y ?? 2024);
  const data: RealYearData = JSON.parse(readFileSync(`src/data/real/${year}.json`, 'utf8'));
  const { game } = makeState(String(year));
  for (const v of ['division', 'tracking'] as const) {
    const cat: Record<string, number> = {}; const ev: Record<string, number> = {}; let n = 0; let wait = 0, cyc = 0, dfn = 0;
    for (const m of data.matches) {
      const rec = (t: number) => data.recipes.find((x) => x.team === t && x.variant === v)!;
      const rb = (ts: number[], o: number) => ts.map((t, i) => buildRealRobot(game, rec(t), i + o, ts.filter((x) => x !== t).map(rec)));
      const res = simulateMatch(game, rb(m.red, 0), rb(m.blue, 3), { traffic: true });
      for (const al of [res.red, res.blue]) {
        n++;
        for (const [k, x] of Object.entries(al.breakdown)) cat[k] = (cat[k] ?? 0) + x;
        for (const e of al.events) { const k = `${e.category}:${e.label}:${(e.points / (e.pieces || 1)).toFixed(2)}`; ev[k] = (ev[k] ?? 0) + (e.pieces ?? 1); }
        for (const r of al.robots) { wait += r.idleTime; cyc += r.cycles.filter((c) => !c.defense).length; dfn += r.defenseTime; }
      }
    }
    out.push(`${year} ${v}: ${Object.entries(cat).map(([k, x]) => `${k} ${(x / n).toFixed(1)}`).join(' ')} wait/robot ${(wait / n / 3).toFixed(1)} cycles/robot ${(cyc / n / 3).toFixed(1)} defended/alliance ${(dfn / n).toFixed(1)}s`);
    for (const [k, x] of Object.entries(ev).sort()) out.push(`   ${k} ${(x / n).toFixed(2)}`);
  }
  writeFileSync('/tmp/realdata/breakdown.txt', out.join('\n'));
});
