// Fit the 2026 defense delay: defended Einstein alliances' sim teleop points with each delay, relative to the same
// matches with no delay (the defender still doesn't score). Target: 0.90 / 1.15 = 0.78, the measured ratio of defended
// to undefended alliances' teleop fuel against their scorers' division OPR. Writes /tmp/realdata/defense2026.txt.
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { makeState } from '../../src/presets';
import { simulateMatch } from '../../src/sim';
import { buildRealRobot, hubWindows2026, type RealVariant, type RealYearData } from '../../src/realRobots';
import type { GameConfig } from '../../src/types';

it('defense2026', () => {
  const data: RealYearData = JSON.parse(readFileSync('src/data/real/2026.json', 'utf8'));
  const { game } = makeState('2026');
  const out: string[] = [];
  for (const v of ['division', 'tracking'] as RealVariant[]) {
    const teleop = (delay: number) => {
      let sum = 0;
      for (const m of data.matches) {
        const rec = (t: number) => {
          const r = structuredClone(data.recipes.find((x) => x.team === t && x.variant === v)!);
          if (r.role?.defense) r.role.defense.delay = delay;
          return r;
        };
        const isDef = (t: number) => !!rec(t).role?.defense;
        const team = (ts: number[], o: number) => ts.map((t, i) => buildRealRobot(game, rec(t), i + o, ts.filter((x) => x !== t).map(rec)));
        const sideGame = (side: 'red' | 'blue'): GameConfig | undefined => {
          if (!m.activeShifts) return undefined;
          const g = structuredClone(game);
          g.targets[0].activeWindows = hubWindows2026(m.activeShifts[side]);
          return g;
        };
        const res = simulateMatch(game, team(m.red, 0), team(m.blue, 3), { traffic: true, redGame: sideGame('red'), blueGame: sideGame('blue') });
        if (m.blue.some(isDef)) sum += res.red.breakdown.teleop ?? 0;
        if (m.red.some(isDef)) sum += res.blue.breakdown.teleop ?? 0;
      }
      return sum;
    };
    const base = teleop(0);
    out.push(`${v}: ` + [3, 4, 5, 6, 7, 8, 9, 10].map((d) => `delay ${d} s → ${(teleop(d) / base).toFixed(3)}`).join(', '));
  }
  writeFileSync('/tmp/realdata/defense2026.txt', out.join('\n'));
});
