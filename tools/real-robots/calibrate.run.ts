// Build and calibrate real-robot recipes from build_specs.py output (REAL_SPECS, default /tmp/realdata/specs)
// into src/data/real/<year>.json.
import { it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { makeState } from '../../src/presets';
import { simulate } from '../../src/sim';
import { buildRealRobot, type RealRecipe, type RealYearData } from '../../src/realRobots';
import { recipeFor, teleopTarget, type TeamSpec } from './recipes';

const SPECS = process.env.REAL_SPECS ?? '/tmp/realdata/specs';
/** Tracked cycle times above this come from too few captured cycles to trust; use the division calibration. */
const MAX_TRACKED_CYCLE: Record<number, number> = { 2023: 30, 2024: 30, 2025: 30, 2026: 60 };
const LO = -20, HI = 60;

/** sup{e in [LO, HI] : pred(e)} for a predicate that's true below some threshold. */
function edge(pred: (e: number) => boolean) {
  if (!pred(LO)) return -Infinity;
  if (pred(HI)) return HI;
  let lo = LO, hi = HI;
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2;
    if (pred(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

it('calibrate', () => {
  const log: string[] = [];
  for (const year of (process.env.REAL_YEARS ?? '2023,2024,2025,2026').split(',').map(Number)) {
    const spec = JSON.parse(readFileSync(`${SPECS}/${year}.json`, 'utf8'));
    const { game } = makeState(String(year));
    // Einstein roles (roles<year>.json from roles2024.py), if any.
    const rolesFile = `${SPECS}/roles${year}.json`;
    const roles = existsSync(rolesFile) ? JSON.parse(readFileSync(rolesFile, 'utf8')) : {};
    for (const s of spec.teams as TeamSpec[]) if (roles[String(s.team)]) s.role = roles[String(s.team)];
    // Wing cyclers are fitted with an endless wing (in a match, partners' passes fill it).
    const endlessWing = structuredClone(game);
    for (const pt of endlessWing.pieceTypes) for (const src of pt.sources) if (src.name.startsWith('Wing')) src.supply = null;
    const recipes: RealRecipe[] = [];
    for (const s of spec.teams as TeamSpec[]) {
      for (const variant of ['division', 'tracking'] as const) {
        const r = recipeFor(year, s, variant);
        const sim = (extra: number) => simulate(game, buildRealRobot(game, { ...r, extra }, 0));
        const pieces = (e: number) => sim(e).cycles.reduce((x, c) => x + c.pieces, 0);
        const cycleTime = (e: number) => sim(e).avgCycleTime || Infinity;
        // 2026 tracking version: measured fuel per trip × measured trips per match (roles2026.py), i.e. its Einstein
        // fuel. The median complete-cycle time alone assumes nonstop cycling (real robots manage ~4 trips a match).
        const trkGoal = year === 2026 && variant === 'tracking' && s.role?.load && s.role?.trips ? s.role.load * s.role.trips : null;
        let tracked = variant === 'tracking' && trkGoal == null ? s.tracking?.cycle ?? null : null;
        if (tracked != null && tracked > MAX_TRACKED_CYCLE[year]) {
          r.note = `tracked cycle ${tracked.toFixed(1)}s from too few cycles; division calibration used`;
          tracked = null;
        }
        if (variant === 'tracking' && tracked == null && trkGoal == null && !r.note) r.note = 'no tracked cycles; division calibration used';
        let result = '';
        if (!r.teleop.loop.length) {
          result = 'no teleop scoring';
        } else if (tracked != null) {
          // Tracking version: match the tracked cycle time (cycle time grows with extra time).
          const e = edge((x) => cycleTime(x) <= tracked!);
          if (e === -Infinity) { r.extra = LO; r.note = `tracked ${tracked.toFixed(1)}s cycle is faster than this preset allows`; }
          else r.extra = Math.round(e * 100) / 100;
          result = `cycle ${tracked.toFixed(2)} -> ${cycleTime(r.extra).toFixed(2)}`;
        } else {
          // Division version: the step of the (stepwise) piece count that first reaches the goal, in the middle of its
          // timing band, with accuracy making up the fraction.
          const goal = trkGoal ?? teleopTarget(year, s);
          const e1 = edge((x) => pieces(x) >= goal - 1e-6);
          if (e1 === -Infinity) {
            r.extra = LO;
            const p = pieces(LO);
            r.teleop.accuracy = 1;
            r.note = `division goal ${goal.toFixed(1)} pieces out of reach (${p.toFixed(1)} at fastest)`;
          } else {
            const step = pieces(e1);
            const e0 = edge((x) => pieces(x) > step + 1e-6);
            const e = e0 === -Infinity ? Math.max(LO, e1 - 2) : (e0 + e1) / 2;
            r.extra = Math.round(e * 100) / 100;
            r.teleop.accuracy = Math.round((goal / pieces(r.extra)) * 1000) / 1000;
          }
          const got = pieces(r.extra); // already includes the fitted accuracy
          result = `pieces ${goal.toFixed(2)} -> ${got.toFixed(2)}`;
        }
        // Tracking version of a feeder / wing robot: fit its role's loop time (source-visit / scoring-visit gap).
        const role = r.role;
        const gap = role?.kind === 'feeder' ? s.role?.source_gap : role?.kind === 'wing' ? s.role?.score_gap : null;
        if (variant === 'tracking' && role && gap != null) {
          const g = role.kind === 'wing' ? endlessWing : game;
          const roleCycle = (e: number) => simulate(g, buildRealRobot(g, { ...r, role: { ...role, extra: e } }, 0, undefined, { role: true })).avgCycleTime || Infinity;
          const e = edge((x) => roleCycle(x) <= gap);
          role.extra = e === -Infinity ? LO : Math.round(e * 100) / 100;
          result += `; ${role.kind} loop ${gap.toFixed(2)} -> ${roleCycle(role.extra).toFixed(2)}${e === -Infinity ? ' (fastest this preset allows)' : ''}`;
        }
        log.push(`${year} ${s.team} ${variant}${role ? ` (${role.kind})` : ''}: ${result}, extra ${r.extra.toFixed(2)}s, acc ${r.teleop.accuracy}${r.note ? ` [${r.note}]` : ''}`);
        recipes.push(r);
      }
    }
    const data: RealYearData = {
      year,
      recipes,
      matches: spec.matches.map((m: RealYearData['matches'][number]) => ({ key: m.key, red: m.red, blue: m.blue, actual: m.actual, ...(m.activeShifts ? { activeShifts: m.activeShifts } : {}) })),
      opr: Object.fromEntries((spec.teams as TeamSpec[]).map((s) => [String(s.team), s.opr])),
    };
    writeFileSync(`src/data/real/${year}.json`, JSON.stringify(data, null, 1));
  }
  writeFileSync('/tmp/realdata/calibration.log', log.join('\n'));
});
