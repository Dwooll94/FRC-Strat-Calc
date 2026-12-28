import type { ArriveKind, FieldPoint, GameConfig, PatternWhen, PieceSource, RobotStrategy, ScoringTarget } from './types';
import { dist, legMotion, turnCarry, type LegRec } from './physics';

/**
 * Expected-value simulation. Accuracies are applied as fractions (a 4-piece
 * cycle at 90% pickup and 80% scoring yields 2.88 expected pieces), so the
 * result is the *average* match for a strategy, not one random match.
 *
 * Robots run as an alliance against shared state (slot limits, piece supplies,
 * boosts, set bonuses). Each robot plans its next cycle against the current
 * state; the cycle that finishes first is committed, then everyone re-plans, so
 * contention resolves in time order. A single robot is just a one-robot
 * alliance that only gets its "share of limits".
 */

export type EventCategory = 'auto' | 'teleop' | 'endgame' | 'bonus';

export interface ScoreEvent {
  t: number;
  points: number;
  category: EventCategory;
  label: string;
  targetId?: string;
  pieces?: number;
  bonusId?: string;
  sets?: number;
  /** Index of the robot in the alliance that caused this event. */
  robot?: number;
}

export interface CycleInfo {
  patternId: string;
  start: number;
  end: number;
  pieces: number;
  points: number;
}

export type PatternStop = 'source-empty' | 'targets-full' | 'max-cycles' | 'out-of-time' | 'condition' | 'invalid';

export interface PatternStats {
  patternId: string;
  name: string;
  cycles: number;
  avgCycleTime: number;
  /** Match time the pattern began / ended (null if it never ran). */
  start: number | null;
  end: number | null;
  stop: PatternStop;
  /** Total seconds spent driving in this pattern's cycles. */
  drive: number;
}

export interface RpStatus {
  id: string;
  name: string;
  achieved: boolean;
  time: number | null;
}

export interface SourceInfo extends PieceSource {
  pieceTypeId: string;
  /** e.g. "White disc – Feeder" */
  label: string;
}

export interface SimResult {
  robotId: string;
  events: ScoreEvent[];
  /** Cumulative score after each event: [t, score]; starts at [0, 0]. */
  series: { t: number; score: number }[];
  total: number;
  breakdown: Record<EventCategory, number>;
  piecesByTarget: Record<string, number>;
  /** Pieces drawn from each source (auto + teleop + endgame), keyed by source id. */
  piecesUsed: Record<string, number>;
  /** Pieces passed into each source by this robot, keyed by source id. */
  piecesPassed: Record<string, number>;
  /** Teleop seconds spent waiting because no pattern's condition allowed a cycle. */
  idleTime: number;
  /** Expected points this robot's scoring hands to the other alliance (e.g. 2025 processor). */
  opponentPoints: number;
  cycles: CycleInfo[];
  patterns: PatternStats[];
  /** Boost windows this robot triggered (e.g. 2024 amplification). */
  boostWindows: { boostId: string; name: string; start: number; end: number }[];
  avgCycleTime: number;
  leaveTime: number;
  endgame: { start: number; finish: number; points: number; completed: boolean; label: string } | null;
  rp: RpStatus[];
  warnings: string[];
  /** Drive legs on the field map, in order (field drive mode only). */
  legs: LegRec[];
  /** Total seconds spent driving (cycles + endgame). */
  driveTime: number;
  /** Planned drive time to the endgame element (worst case from where cycling may end). */
  endgameDrive: number;
}

/** A whole alliance's match: totals use everyone's events; `robots` has each robot's own contribution. */
export interface AllianceResult {
  robots: SimResult[];
  events: ScoreEvent[];
  series: { t: number; score: number }[];
  total: number;
  breakdown: Record<EventCategory, number>;
  piecesByTarget: Record<string, number>;
  piecesUsed: Record<string, number>;
  piecesPassed: Record<string, number>;
  /** Set bonuses completed, by set bonus id. */
  sets: Record<string, number>;
  opponentPoints: number;
  boostWindows: SimResult['boostWindows'];
  rp: RpStatus[];
  /** Alliance-wide notes (shared supplies running out, contested pieces). */
  warnings: string[];
}

const EPS = 1e-9;
const pct = (v: number) => Math.max(0, Math.min(100, v)) / 100;

export function matchLength(game: GameConfig) {
  return game.autoLength + game.teleopLength;
}

export function endgameStart(game: GameConfig) {
  return matchLength(game) - Math.min(game.endgameLength, game.teleopLength);
}

/** Flattened list of every piece source in the game. */
export function allSources(game: GameConfig): SourceInfo[] {
  return game.pieceTypes.flatMap((p) =>
    p.sources.map((s) => ({ ...s, pieceTypeId: p.id, label: p.sources.length > 1 ? `${p.name} – ${s.name}` : p.name })),
  );
}

/** One robot on its own, using only its "share of limits" of slots and supplies. */
export function simulate(game: GameConfig, robot: RobotStrategy): SimResult {
  const a = simulateAlliance(game, [robot], { share: pct(robot.teleop.capacityShare), solo: true });
  const r = a.robots[0];
  return { ...r, warnings: [...new Set([...r.warnings, ...a.warnings])] };
}

/** Totals, cumulative series and RP status for a list of events. */
function summarize(game: GameConfig, list: ScoreEvent[]) {
  const events = [...list].sort((a, b) => a.t - b.t);
  const breakdown: Record<EventCategory, number> = { auto: 0, teleop: 0, endgame: 0, bonus: 0 };
  const series = [{ t: 0, score: 0 }];
  const running: Record<string, number> = {};
  const runningSets: Record<string, number> = {};
  let score = 0;
  let egPts = 0;
  const rp: RpStatus[] = game.rankingPoints.map((r) => ({ id: r.id, name: r.name, achieved: false, time: null }));
  const checkRp = (now: number) => {
    game.rankingPoints.forEach((r, i) => {
      if (rp[i].achieved || r.conditions.length === 0) return;
      const ok = r.conditions.every((c) => {
        if (c.type === 'totalPoints') return score >= c.min - EPS;
        if (c.type === 'endgamePoints') return egPts >= c.min - EPS;
        if (c.type === 'sets') return (c.bonusIds ?? []).reduce((s, id) => s + (runningSets[id] ?? 0), 0) >= c.min - EPS;
        const n = c.targetIds.reduce((s, id) => s + (running[id] ?? 0), 0);
        return n >= c.min - 1e-6;
      });
      if (ok) rp[i] = { ...rp[i], achieved: true, time: now };
    });
  };
  checkRp(0);
  for (const e of events) {
    score += e.points;
    breakdown[e.category] += e.points;
    if (e.category === 'endgame') egPts += e.points;
    if (e.targetId && e.pieces) running[e.targetId] = (running[e.targetId] ?? 0) + e.pieces;
    if (e.bonusId && e.sets) runningSets[e.bonusId] = (runningSets[e.bonusId] ?? 0) + e.sets;
    series.push({ t: e.t, score });
    checkRp(e.t);
  }
  return { events, series, total: score, breakdown, rp, piecesByTarget: running, sets: runningSets };
}

export function simulateAlliance(game: GameConfig, robots: RobotStrategy[], opts: { share?: number; solo?: boolean } = {}): AllianceResult {
  const T = matchLength(game);
  const share = opts.share ?? 1;
  const solo = !!opts.solo;
  const targets = new Map(game.targets.map((t) => [t.id, t]));
  const sources = new Map(allSources(game).map((s) => [s.id, s]));
  const allianceWarnings: string[] = [];

  // ---------- Shared limits ----------
  const counts: Record<string, number> = {};
  const capFor = (t: ScoringTarget) => (t.capacity == null ? Infinity : t.capacity * share);
  const room = (t: ScoringTarget, maxCount: number | null = null) => {
    const c = counts[t.id] ?? 0;
    return Math.max(0, Math.min(capFor(t), maxCount ?? Infinity) - c);
  };
  const supplyLeft: Record<string, number> = {};
  for (const s of sources.values()) supplyLeft[s.id] = s.supply == null ? Infinity : s.supply * share;
  const supplyOutAt: Record<string, number> = {};
  const supplyOf = (id: string | null | undefined) => (id && id in supplyLeft ? supplyLeft[id] : Infinity);

  // Set bonuses: completed sets = min over recipe parts of floor(count / needed).
  const bonuses = (game.setBonuses ?? []).filter((b) => b.parts.length > 0 && b.parts.every((p) => targets.has(p.targetId) && p.count > 0));
  const setsDone: Record<string, number> = {};
  const setsOf = (b: (typeof bonuses)[number]) => Math.min(...b.parts.map((p) => Math.floor((counts[p.targetId] ?? 0) / p.count + 1e-6)));

  // Active windows (2026 hub shifts): outside them a target scores nothing.
  const windowsOf = (tg: ScoringTarget) => (tg.activeWindows ?? []).filter((w) => w.end > w.start);
  const isActive = (tg: ScoringTarget, at: number) => {
    const ws = windowsOf(tg);
    return ws.length === 0 || ws.some((w) => at >= w.start - EPS && at <= w.end + EPS);
  };
  /** Earliest time ≥ at when the target is active long enough to finish `dur` seconds of scoring (Infinity if never). */
  const nextActive = (tg: ScoringTarget, at: number, dur = 0) => {
    const ws = windowsOf(tg);
    if (ws.length === 0) return at;
    let best = Infinity;
    for (const w of ws) {
      const st = Math.max(at, w.start);
      if (st + dur <= w.end + EPS) best = Math.min(best, st);
    }
    return best;
  };
  /** Half-open [start, end) window containing `at`, for pattern conditions (so a window "ends" at its end time). */
  const windowAt = (tg: ScoringTarget, at: number) => windowsOf(tg).find((w) => at >= w.start - EPS && at < w.end - EPS);

  // Boost windows (2024 amplification) are alliance-wide.
  const boosts = (game.boosts ?? []).filter((b) => targets.has(b.chargeTargetId) && targets.has(b.boostedTargetId) && b.chargeCount > 0);
  const boostState = new Map(boosts.map((b) => [b.id, { charges: 0, start: -Infinity, end: -Infinity, left: 0 }]));
  const boostWindows: AllianceResult['boostWindows'] = [];
  const boostActive = (id: string | undefined, at: number) => {
    const st = id ? boostState.get(id) : undefined;
    return !!st && at >= st.start - EPS && at < st.end - EPS && st.left > EPS;
  };

  // ---------- Pattern conditions ("when") ----------
  const condOk = (w: PatternWhen | undefined, at: number) => {
    if (!w || w.kind === 'always') return true;
    if (w.kind === 'boost-active') return boostActive(w.refId, at);
    if (w.kind === 'boost-inactive') return !boostActive(w.refId, at);
    const tg = w.refId ? targets.get(w.refId) : undefined;
    if (!tg || windowsOf(tg).length === 0) return w.kind === 'target-active';
    return w.kind === 'target-active' ? !!windowAt(tg, at) : !windowAt(tg, at);
  };
  /** While the condition holds at `at`, the time it stops holding (a cycle must finish by then). */
  const condUntil = (w: PatternWhen | undefined, at: number) => {
    if (!w || w.kind === 'always') return Infinity;
    if (w.kind === 'boost-inactive') {
      // A window a partner already opened later on.
      const st = boostState.get(w.refId ?? '');
      return st && st.start > at + EPS ? st.start : Infinity;
    }
    if (w.kind === 'boost-active') return boostState.get(w.refId ?? '')?.end ?? Infinity;
    const tg = w.refId ? targets.get(w.refId) : undefined;
    if (!tg) return Infinity;
    const ws = windowsOf(tg);
    if (w.kind === 'target-active') return windowAt(tg, at)?.end ?? Infinity;
    const next = ws.filter((x) => x.start > at + EPS).sort((a, b) => a.start - b.start)[0];
    return next ? next.start : Infinity;
  };
  /** While the condition fails at `at`, the next time it may start holding (Infinity if unknown). */
  const condNext = (w: PatternWhen | undefined, at: number) => {
    if (!w || w.kind === 'always') return at;
    const st = boostState.get(w.refId ?? '');
    if (w.kind === 'boost-inactive') return st ? st.end : Infinity;
    if (w.kind === 'boost-active') return st && st.start > at + EPS ? st.start : Infinity; // a window someone already opened
    const tg = w.refId ? targets.get(w.refId) : undefined;
    if (!tg) return at;
    if (w.kind === 'target-active') return nextActive(tg, at);
    return windowAt(tg, at)?.end ?? at;
  };

  // ---------- Robots ----------
  type MoveState = { pos: FieldPoint | null; vel: number; prev: FieldPoint | null };
  type Plan = {
    p: RobotStrategy['teleop']['patterns'][number];
    stats: PatternStats;
    src: SourceInfo;
    /** Pass mode destination; otherwise null and prios are used. */
    dest: SourceInfo | null;
    prios: { targetId: string; maxCount: number | null }[];
    pick: number;
    sacc: number;
    carry: number;
    total: number;
  };
  type Step =
    | { kind: 'cycle'; end: number; apply: () => void }
    | { kind: 'wait'; until: number; apply: () => void }
    | { kind: 'done'; apply: () => void };

  const heldCap = game.maxPiecesHeld ?? Infinity;

  const agents = robots.map((robot, ri) => {
    const events: ScoreEvent[] = [];
    const warnings: string[] = [];
    const piecesUsed: Record<string, number> = {};
    const piecesPassed: Record<string, number> = {};
    const myBoosts: SimResult['boostWindows'] = [];
    let opponentPts = 0;

    const drawSupply = (id: string, n: number, t: number) => {
      if (!(id in supplyLeft) || n <= 0) return;
      piecesUsed[id] = (piecesUsed[id] ?? 0) + n;
      supplyLeft[id] = Math.max(0, supplyLeft[id] - n);
      if (supplyLeft[id] <= 1e-6 && supplyOutAt[id] == null) supplyOutAt[id] = t;
    };

    /** Record scored pieces and any boost / set bonus they unlock. */
    const addPieces = (target: ScoringTarget, n: number, t: number, category: 'auto' | 'teleop', label: string) => {
      if (n <= EPS) return 0;
      counts[target.id] = (counts[target.id] ?? 0) + n;
      const ppp = category === 'auto' ? target.autoPoints : target.teleopPoints;
      const active = isActive(target, t);
      let pts = active ? n * ppp : 0;
      if (active) opponentPts += n * (target.opponentPoints ?? 0);
      if (pts === 0 && ppp !== 0 && !active) warnings.push(`${target.name} scored while inactive (worth 0).`);
      let boosted = 0;
      if (category === 'teleop' && active) {
        for (const b of boosts) {
          const st = boostState.get(b.id)!;
          if (b.boostedTargetId !== target.id || t < st.start - EPS || t > st.end + EPS || st.left <= EPS) continue;
          const bn = Math.min(n - boosted, st.left);
          st.left -= bn;
          boosted += bn;
          pts += bn * (b.boostedPoints - ppp);
        }
      }
      events.push({ t, points: pts, category, label: boosted > EPS ? `${label} (boosted)` : label, targetId: target.id, pieces: n, robot: ri });
      if (category === 'teleop') {
        for (const b of boosts) {
          const st = boostState.get(b.id)!;
          if (b.chargeTargetId !== target.id || (t >= st.start - EPS && t <= st.end + EPS)) continue; // no charging while a window is active
          st.charges += n;
          if (st.charges >= b.chargeCount - 1e-6) {
            st.charges -= b.chargeCount;
            st.start = t;
            st.end = t + Math.max(0, b.duration);
            st.left = b.maxPieces ?? Infinity;
            const w = { boostId: b.id, name: b.name, start: t, end: st.end };
            boostWindows.push(w);
            myBoosts.push(w);
          }
        }
      }
      for (const b of bonuses) {
        if (!b.parts.some((p) => p.targetId === target.id)) continue;
        const now = setsOf(b);
        const gained = now - (setsDone[b.id] ?? 0);
        if (gained > 0) {
          setsDone[b.id] = now;
          const bp = gained * b.points;
          events.push({ t, points: bp, category: 'bonus', label: `${b.name} ×${gained}`, bonusId: b.id, sets: gained, robot: ri });
          pts += bp;
        }
      }
      return pts;
    };

    // ----- Driving (field map + drivetrain physics) -----
    const drv = robot.drive;
    const fieldMode = drv?.mode === 'field';
    let ms: MoveState = { pos: null, vel: 0, prev: null };
    const missingSpots = new Set<string>();
    const legs: LegRec[] = [];
    let driveTotal = 0;
    /** Plan a drive from `st` to `to`. Uses the manual seconds if not in field mode or a spot is missing. */
    const move = (st: MoveState, to: FieldPoint | null | undefined, arrive: ArriveKind, manual: number, name: string) => {
      if (!fieldMode || !drv) return { time: Math.max(0, manual), rec: null as LegRec | null, st: { pos: to ?? null, vel: 0, prev: null } };
      if (!to) {
        missingSpots.add(name);
        return { time: Math.max(0, manual), rec: null, st: { pos: null, vel: 0, prev: null } };
      }
      if (!st.pos) return { time: Math.max(0, manual), rec: null, st: { pos: to, vel: 0, prev: null } };
      const d = dist(st.pos, to);
      const carry = st.vel > 0 && st.prev ? turnCarry(st.prev, st.pos, to) : 0;
      const m = legMotion(drv, d, st.vel * carry, arrive);
      const moved = d >= 0.05;
      return {
        time: m.time,
        rec: moved ? { from: st.pos, to, d, arrive, carry } : null,
        st: { pos: to, vel: m.vOut, prev: moved ? st.pos : st.prev },
      };
    };
    const commitMove = (...list: { time: number; rec: LegRec | null }[]) => {
      for (const m of list) {
        driveTotal += m.time;
        if (m.rec) legs.push(m.rec);
      }
    };

    // ----- Validate cycle patterns -----
    const tp = robot.teleop;
    const priorities = tp.priorities.filter((p) => targets.has(p.targetId));
    const patternStats: PatternStats[] = [];
    const plans: Plan[] = [];
    if (tp.patterns.length === 0) warnings.push('Teleop: no cycle patterns defined.');
    if (priorities.length === 0 && tp.patterns.some((p) => !p.targetId && !p.passToSourceId)) warnings.push('Teleop: no scoring targets selected.');
    for (const p of tp.patterns) {
      const stats: PatternStats = { patternId: p.id, name: p.name, cycles: 0, avgCycleTime: 0, start: null, end: null, stop: 'invalid', drive: 0 };
      patternStats.push(stats);
      const src = sources.get(p.sourceId);
      if (!src) {
        warnings.push(`Teleop: pattern “${p.name}” has no valid source.`);
        continue;
      }
      let prios: Plan['prios'] = [];
      const dest = p.passToSourceId ? (sources.get(p.passToSourceId) ?? null) : null;
      if (p.passToSourceId) {
        if (!dest || dest.id === src.id || dest.pieceTypeId !== src.pieceTypeId) {
          warnings.push(`Teleop: pattern “${p.name}” must pass into a different source of the same game piece.`);
          continue;
        }
        if (dest.supply == null) {
          warnings.push(`Teleop: pattern “${p.name}” passes into ${dest.label}, which is unlimited, so passing has no effect. Give it a starting supply (0 is fine).`);
          continue;
        }
      } else {
        const fixed = p.targetId ? targets.get(p.targetId) : undefined;
        if (fixed) {
          if (!fixed.pieceTypeIds.includes(src.pieceTypeId)) {
            warnings.push(`Teleop: pattern “${p.name}”: ${fixed.name} doesn't accept ${src.label}.`);
            continue;
          }
          prios = [{ targetId: fixed.id, maxCount: priorities.find((pr) => pr.targetId === fixed.id)?.maxCount ?? null }];
        } else {
          prios = priorities.filter((pr) => targets.get(pr.targetId)!.pieceTypeIds.includes(src.pieceTypeId));
          if (prios.length === 0) {
            if (priorities.length) warnings.push(`Teleop: pattern “${p.name}”: no priority targets accept ${src.label}.`);
            continue;
          }
        }
      }
      let carry = Math.max(0, p.piecesPerCycle);
      const typeCap = Math.min(heldCap, game.pieceTypes.find((pt) => pt.id === src.pieceTypeId)?.maxHeld ?? Infinity);
      if (carry > typeCap) {
        warnings.push(`Teleop: pattern “${p.name}” carries ${carry}, but the rules only allow holding ${typeCap} ${src.label.split(' – ')[0]}.`);
        carry = typeCap;
      }
      const pick = pct(p.pickupAccuracy);
      const sacc = pct(p.scoreAccuracy);
      const baseCycle = Math.max(0, p.driveToPickup) + Math.max(0, p.pickupTime) + Math.max(0, p.driveToScore) + Math.max(0, p.scoreTime);
      if (carry * pick * sacc <= EPS || (!fieldMode && baseCycle <= 0.1)) {
        warnings.push(`Teleop: pattern “${p.name}” has zero expected pieces or zero cycle time.`);
        continue;
      }
      plans.push({ p, stats, src, dest, prios, pick, sacc, carry, total: 0 });
    }
    /** Where a pattern scores/passes (field mode) and how it arrives there. */
    const scoreSpot = (pl: Plan, tgtPos: FieldPoint | null, tgtArrive: ArriveKind | undefined, pickPos?: FieldPoint | null) => {
      const { p } = pl;
      if (p.scoreFrom === 'pickup') return { pos: pickPos ?? pl.src.pos ?? null, arrive: (p.scoreArrive ?? 'stop') as ArriveKind, name: pl.src.label };
      if (p.scoreFrom === 'custom') return { pos: p.scoreFromPos ?? null, arrive: (p.scoreArrive ?? 'stop') as ArriveKind, name: `${p.name} scoring spot` };
      return { pos: tgtPos, arrive: (p.scoreArrive ?? tgtArrive ?? 'stop') as ArriveKind, name: '' };
    };

    const agent = {
      robot,
      index: ri,
      t: game.autoLength,
      events,
      warnings,
      plans,
      patternStats,
      cycles: [] as CycleInfo[],
      cycleNo: 0,
      idleTime: 0,
      leaveTime: T,
      reserve: 0,
      endgameDrive: 0,
      endgameInfo: null as SimResult['endgame'],
      finished: false,
      /** Cursor through the pattern list: current pattern, cycles this pass, cycles in the current pattern. */
      cur: { idx: 0, ranPass: 0, ranCur: 0 },
      finalStops: [] as PatternStop[],

      // ----- Autonomous -----
      runAuto() {
        const autoAcc = pct(robot.auto.accuracy);
        const autoPieces: { tgt: ScoringTarget; sourceId: string | null }[] = [];
        for (const s of robot.auto.scores) {
          const tgt = targets.get(s.targetId);
          if (!tgt) continue;
          const sourceId = s.sourceId && sources.has(s.sourceId) ? s.sourceId : null;
          for (let i = 0; i < Math.max(0, Math.floor(s.count)); i++) autoPieces.push({ tgt, sourceId });
        }
        autoPieces.forEach(({ tgt, sourceId }, i) => {
          const t = (game.autoLength * (i + 1)) / (autoPieces.length + 1);
          // Each auto piece from a source uses one piece of its supply; preloads use none.
          const got = Math.min(1, supplyOf(sourceId));
          if (got < 1 - 1e-6) {
            warnings.push(
              solo || robots.length === 1
                ? `Auto: ran out of ${sources.get(sourceId!)?.label} during auto.`
                : `Auto: ${sources.get(sourceId!)?.label} was already taken by a partner.`,
            );
          }
          if (sourceId) drawSupply(sourceId, got, t);
          const n = Math.min(got * autoAcc, room(tgt));
          if (n < got * autoAcc - EPS) warnings.push(`Auto: ${tgt.name} is full; some auto pieces had nowhere to go.`);
          addPieces(tgt, n, t, 'auto', `Auto: ${tgt.name}`);
        });
        // Teleop starts where the last auto piece was scored.
        if (autoPieces.length) ms = { pos: autoPieces[autoPieces.length - 1].tgt.pos ?? null, vel: 0, prev: null };
        for (const id of robot.auto.actionIds) {
          const a = game.autoActions.find((x) => x.id === id);
          if (a) events.push({ t: game.autoLength, points: a.points, category: 'auto', label: `Auto: ${a.name}`, robot: ri });
        }
      },

      // ----- Endgame timing (needs the patterns and where auto ended) -----
      planEndgame() {
        const eg = robot.endgame;
        const element = eg.elementId ? game.endgameElements.find((e) => e.id === eg.elementId) : undefined;
        const bring = this.bringInfo();
        const typeSources = element ? [...sources.values()].filter((s) => s.pieceTypeId === element.pieceTypeId) : [];
        const fetchSrc = typeSources.find((s) => s.id === eg.pieceSourceId) ?? typeSources[0];
        // Every spot cycling could end at (worst case is used to plan when to leave).
        const endSpots: FieldPoint[] = [];
        if (ms.pos) endSpots.push(ms.pos);
        for (const pl of plans) {
          const tgs = pl.dest ? [null] : pl.prios.map((pr) => targets.get(pr.targetId)!);
          for (const tg of tgs) {
            const sp = scoreSpot(pl, tg ? (tg.pos ?? null) : (pl.dest!.pos ?? null), 'stop').pos;
            if (sp) endSpots.push(sp);
          }
        }
        const worstDrive = (to: FieldPoint | null | undefined, arrive: ArriveKind, manual: number, name: string) => {
          if (!fieldMode || !to || endSpots.length === 0) return move(ms, to, arrive, manual, name).time;
          return Math.max(...endSpots.map((sp) => move({ pos: sp, vel: 0, prev: null }, to, arrive, manual, name).time));
        };
        const fetchArrive: ArriveKind = fetchSrc?.arrive ?? 'stop';
        const egArrive: ArriveKind = element?.arrive ?? 'stop';
        // Field mode: "fetch time" is just the pickup; the drive to the source is added from the map.
        const fetchDrive = bring.bringing && fieldMode && fetchSrc?.pos ? worstDrive(fetchSrc.pos, fetchArrive, 0, fetchSrc.label) : 0;
        const fetchTime = bring.bringing ? fetchDrive + Math.max(0, eg.pieceFetchTime ?? 0) : 0;
        const pieceTime = bring.bringing ? Math.max(0, eg.pieceScoreTime) : 0;
        const egDrive = !element
          ? 0
          : bring.bringing && fieldMode && fetchSrc?.pos
            ? move({ pos: fetchSrc.pos, vel: 0, prev: null }, element.pos, egArrive, eg.driveTime, element.name).time
            : worstDrive(element.pos, egArrive, eg.driveTime, element.name);
        const egNeed = egDrive + Math.max(0, eg.executeTime) + pieceTime;
        if (element) {
          const leaveAt = eg.leaveAt ?? egNeed;
          this.leaveTime = Math.max(game.autoLength, Math.min(T, T - leaveAt));
        }
        this.reserve = fetchTime; // time held back for the final endgame pickup
        this.endgameDrive = egDrive;
        if (!ms.pos && plans.length) ms = { pos: plans[0].src.pos ?? null, vel: 0, prev: null };
      },

      bringInfo() {
        const eg = robot.endgame;
        const element = eg.elementId ? game.endgameElements.find((e) => e.id === eg.elementId) : undefined;
        let piecesToBring = element?.acceptsPiece ? Math.max(0, eg.piecesToBring ?? 0) : 0;
        const egCap = Math.min(heldCap, game.pieceTypes.find((pt) => pt.id === element?.pieceTypeId)?.maxHeld ?? Infinity);
        let capped = false;
        if (piecesToBring > egCap) {
          piecesToBring = egCap;
          capped = true;
        }
        return { piecesToBring, bringing: piecesToBring > 0, egCap, capped };
      },

      // ----- Teleop: plan one step without changing anything until apply() -----
      tryCycle(pl: Plan, ranCur: number): { stop: PatternStop } | { end: number; commit: () => void } {
        const { p, src, dest, prios, pick, sacc, carry } = pl;
        const t = this.t;
        if (p.maxCycles != null && ranCur >= p.maxCycles) return { stop: 'max-cycles' };
        if (!condOk(p.when, t)) return { stop: 'condition' };
        // Less than half a piece left (an expected-value crumb after missed pickups): not worth a full cycle.
        if (!p.partialLoads && supplyLeft[src.id] < 0.5 && supplyLeft[src.id] < carry * pick - 1e-6) return { stop: 'source-empty' };
        const until = condUntil(p.when, t);
        const deadline = Math.min(until, this.leaveTime - this.reserve);
        const slowdown = Math.max(0, tp.cycleSlowdown) * this.cycleNo;
        const pickupT = Math.max(0, p.pickupTime);
        const scoreT = Math.max(0, p.scoreTime);
        // Thrown / rolled out of the station: meet the piece on the floor, up to throwDistance toward the robot.
        const floor = p.pickupFromFloor && (src.throwDistance ?? 0) > 0 && src.pos;
        const pickPos = floor && ms.pos ? floorPickup(src.pos!, ms.pos, src.throwDistance!) : src.pos;
        const pickArrive: ArriveKind = p.pickupArrive ?? (floor ? 'through' : (src.arrive ?? 'stop'));
        const toPickup = move(ms, pickPos, pickArrive, p.driveToPickup, src.label);
        /** Drive from the pickup to where the robot scores/passes. */
        const toScore = (tgtPos: FieldPoint | null, tgtArrive: ArriveKind | undefined, tgtName: string) => {
          const sp = scoreSpot(pl, tgtPos, tgtArrive, pickPos);
          return move(toPickup.st, sp.pos, sp.arrive, p.driveToScore, sp.name || tgtName);
        };
        const commitCycle = (end: number, pieces: number, points: number, leg2: ReturnType<typeof toScore>) => {
          commitMove(toPickup, leg2);
          ms = leg2.st;
          const drive = toPickup.time + leg2.time;
          pl.stats.drive += drive;
          this.cycles.push({ patternId: p.id, start: t, end, pieces, points });
          if (pl.stats.start == null) pl.stats.start = t;
          pl.stats.end = end;
          pl.stats.cycles++;
          pl.total += end - t;
          this.cycleNo++;
          this.t = end;
        };

        type Attempt = { empty: PatternStop } | { end: number; fixed: number; varTime: number; commit: () => void };
        /** Plan a cycle carrying `frac` of a full load. With partial loads, pickup/score time scale with the pieces actually handled. */
        const attempt = (frac: number): Attempt => {
          const want = carry * frac * pick; // pieces we try to pick up
          if (dest) {
            // ----- Pass mode: pick up, then pass/deliver into another source. -----
            const picked = Math.min(want, supplyLeft[src.id]);
            if (picked <= EPS) return { empty: 'source-empty' };
            const scale = p.partialLoads ? picked / (carry * pick) : 1;
            const varTime = (pickupT + scoreT) * scale;
            const leg2 = toScore(dest.pos ?? null, dest.arrive, dest.label);
            const drives = toPickup.time + leg2.time + slowdown;
            const end = t + Math.max(0.1, drives + varTime);
            return {
              end,
              fixed: drives,
              varTime,
              commit: () => {
                drawSupply(src.id, picked, t + toPickup.time + pickupT * scale);
                const delivered = picked * sacc;
                supplyLeft[dest.id] += delivered;
                piecesPassed[dest.id] = (piecesPassed[dest.id] ?? 0) + delivered;
                commitCycle(end, delivered, 0, leg2);
              },
            };
          }
          // ----- Score mode: allocate expected pieces down the priority list, limited by slots and by supply. -----
          const perCycle = want * sacc;
          let left = perCycle;
          let srcLeft = supplyLeft[src.id] * sacc; // expected scorable pieces the source can still provide
          const alloc: { tgt: ScoringTarget; n: number }[] = [];
          for (const pr of prios) {
            if (left <= EPS || srcLeft <= EPS) break;
            const tgt = targets.get(pr.targetId)!;
            const n = Math.min(left, srcLeft, room(tgt, pr.maxCount));
            if (n > EPS) {
              alloc.push({ tgt, n });
              left -= n;
              srcLeft -= n;
            }
          }
          const allocated = perCycle - left;
          if (allocated <= EPS) return { empty: supplyLeft[src.id] <= 1e-6 ? 'source-empty' : 'targets-full' };
          const scale = p.partialLoads ? allocated / (carry * pick * sacc) : 1;
          let travelExtra = 0;
          let scoreExtra = 0;
          for (const { tgt, n } of alloc) {
            scoreExtra += (n / sacc) * tgt.scoreTimeAdjust; // adjust applies to every attempted piece
            travelExtra += tgt.fillPenalty * (counts[tgt.id] ?? 0) * (n / allocated);
          }
          const scoreDur = scoreT * scale + scoreExtra;
          const leg2 = toScore(alloc[0].tgt.pos ?? null, alloc[0].tgt.arrive, alloc[0].tgt.name);
          const drives = toPickup.time + leg2.time + slowdown;
          const arrive = t + Math.max(0.1, drives + travelExtra + pickupT * scale);
          // If the target is inactive when the robot arrives (or would close mid-score), it holds its pieces and waits.
          const scoreStart = nextActive(alloc[0].tgt, arrive, scoreDur);
          const end = scoreStart + scoreDur;
          return {
            end,
            fixed: drives + travelExtra + scoreExtra + (scoreStart - arrive),
            varTime: (pickupT + scoreT) * scale,
            commit: () => {
              // Pieces picked up = scored / scoring accuracy: misses still use up supply.
              drawSupply(src.id, allocated / sacc, t + toPickup.time + pickupT * scale);
              let pts = 0;
              for (const { tgt, n } of alloc) pts += addPieces(tgt, n, end, 'teleop', `Teleop: ${tgt.name}`);
              commitCycle(end, allocated, pts, leg2);
            },
          };
        };

        let a = attempt(1);
        if ('empty' in a) return { stop: a.empty };
        if (a.end > deadline + EPS && p.partialLoads && a.varTime > EPS) {
          // Take a smaller load that still finishes in time.
          const f = (deadline - t - a.fixed) / a.varTime;
          if (f >= 0.2) {
            const b = attempt(Math.min(1, f * (a.varTime / (pickupT + scoreT || 1))));
            if (!('empty' in b)) a = b;
          }
        }
        if (a.end > deadline + EPS) return { stop: a.end > until + EPS ? 'condition' : 'out-of-time' };
        return { end: a.end, commit: a.commit };
      },

      planStep(): Step {
        let { idx, ranPass, ranCur } = this.cur;
        // Stop reasons are written as soon as they're seen (pl.stats.stop below); the latest check wins.
        if (plans.length === 0) return { kind: 'done', apply: () => (this.finished = true) };
        for (let guard = 0; guard < plans.length * 2 + 3; guard++) {
          if (idx >= plans.length) {
            if (!tp.repeatPatterns) {
              return {
                kind: 'done',
                apply: () => {
                  this.finalStops = plans.map((pl) => pl.stats.stop);
                  this.finished = true;
                },
              };
            }
            if (ranPass === 0) {
              // Nothing could run: wait for the next time a pattern's condition may change.
              const next = Math.min(...plans.map((pl) => condNext(pl.p.when, this.t)).filter((x) => x > this.t + EPS));
              if (Number.isFinite(next) && next + this.reserve >= this.leaveTime) {
                return {
                  kind: 'done',
                  apply: () => {
                      this.finalStops = plans.map((pl) => pl.stats.stop);
                    this.finished = true;
                  },
                };
              }
              return {
                kind: 'wait',
                until: next,
                apply: () => {
                  this.finalStops = plans.map((pl) => pl.stats.stop);
                  this.wake(next);
                },
              };
            }
            idx = 0;
            ranPass = 0;
            ranCur = 0;
            continue;
          }
          const pl = plans[idx];
          const r = this.tryCycle(pl, ranCur);
          if ('end' in r) {
            const [i2, rp2, rc2] = [idx, ranPass, ranCur];
            return {
              kind: 'cycle',
              end: r.end,
              apply: () => {
                r.commit();
                this.cur = { idx: i2, ranPass: rp2 + 1, ranCur: rc2 + 1 };
              },
            };
          }
          pl.stats.stop = r.stop;
          idx++;
          ranCur = 0;
        }
        return { kind: 'done', apply: () => (this.finished = true) };
      },

      /** Idle until `at` (a condition change, or a partner changed shared state), then re-check the list from the top. */
      wake(at: number) {
        if (at > this.t) this.idleTime += at - this.t;
        this.t = Math.max(this.t, at);
        this.cur = { idx: 0, ranPass: 0, ranCur: 0 };
      },

      // ----- Endgame -----
      runEndgame() {
        const eg = robot.endgame;
        const element = eg.elementId ? game.endgameElements.find((e) => e.id === eg.elementId) : undefined;
        const level = element ? (element.levels.find((l) => l.id === eg.levelId) ?? element.levels[0]) : undefined;
        if (!element || !level) return;
        const bring = this.bringInfo();
        if (bring.capped) warnings.push(`Endgame: the rules only allow holding ${bring.egCap} piece(s); bringing ${bring.egCap}.`);
        const typeSources = [...sources.values()].filter((s) => s.pieceTypeId === element.pieceTypeId);
        const fetchSrc = typeSources.find((s) => s.id === eg.pieceSourceId) ?? typeSources[0];
        const fetchAcc = pct(eg.pieceFetchAccuracy ?? 100);
        const scoreAcc = pct(eg.pieceScoreAccuracy ?? 100);
        const pieceTime = bring.bringing ? Math.max(0, eg.pieceScoreTime) : 0;
        const leaveTime = this.leaveTime;
        // Expected pieces actually in the robot when it leaves (one final pickup for all of them).
        let carried = bring.piecesToBring * fetchAcc;
        if (bring.bringing && this.t + this.reserve > leaveTime + EPS) {
          carried = 0;
          warnings.push('Endgame: not enough time to grab game pieces before leaving for endgame.');
        }
        if (carried > EPS && fetchSrc) {
          const avail = supplyOf(fetchSrc.id);
          if (avail < carried - 1e-6) {
            warnings.push(`Endgame: only ${avail.toFixed(1)} ${fetchSrc.label} left to bring (wanted ${carried.toFixed(1)}).`);
            carried = avail;
          }
          drawSupply(fetchSrc.id, carried, leaveTime);
          if (fieldMode && fetchSrc.pos) {
            const f = move(ms, fetchSrc.pos, fetchSrc.arrive ?? 'stop', 0, fetchSrc.label);
            commitMove(f);
            ms = f.st;
          }
        }
        const finalLeg = move(ms, element.pos, element.arrive ?? 'stop', eg.driveTime, element.name);
        commitMove(finalLeg);
        const arrive = leaveTime + finalLeg.time;
        const execStart = game.endgameRestricted ? Math.max(arrive, endgameStart(game)) : arrive;
        const finish = execStart + Math.max(0, eg.executeTime) + pieceTime;
        const completed = finish <= T + EPS;
        const success = pct(eg.successRate);
        let points = 0;
        const label = `${element.name}${element.levels.length > 1 ? ` – ${level.name}` : ''}`;
        if (completed) {
          points = level.points * success;
          events.push({ t: finish, points, category: 'endgame', label: `Endgame: ${label}`, robot: ri });
          if (carried > EPS) {
            const pp = element.piecePoints * carried * scoreAcc * success;
            events.push({ t: finish, points: pp, category: 'endgame', label: `Endgame: ${element.name} ×${bring.piecesToBring} ${fetchSrc?.label ?? 'pieces'}`, robot: ri });
            points += pp;
          }
        } else {
          warnings.push(`Endgame: ${label} would finish at ${fmtTime(finish)}, after the match ends (${fmtTime(T)}). No endgame points.`);
        }
        this.endgameInfo = { start: leaveTime, finish, points, completed, label };
      },

      result(): SimResult {
        for (const pl of plans) pl.stats.avgCycleTime = pl.stats.cycles ? pl.total / pl.stats.cycles : 0;
        const idle = this.leaveTime - this.reserve - this.t;
        if (plans.length && !this.finalStops.includes('out-of-time') && idle > 1) {
          warnings.push(`Teleop: no pattern can continue after ${fmtTime(this.t)}, so the robot idles ~${idle.toFixed(0)}s. Add another pattern or source?`);
        }
        if (fieldMode && missingSpots.size) {
          warnings.push(`Field map: no spot set for ${[...missingSpots].join(', ')}, so those legs use the manual drive seconds.`);
        }
        const s = summarize(game, events);
        const cycles = this.cycles;
        return {
          robotId: robot.id,
          events: s.events,
          series: s.series,
          total: s.total,
          breakdown: s.breakdown,
          piecesByTarget: s.piecesByTarget,
          piecesUsed,
          piecesPassed,
          idleTime: this.idleTime,
          opponentPoints: opponentPts,
          cycles,
          patterns: patternStats,
          boostWindows: myBoosts,
          avgCycleTime: cycles.length ? cycles.reduce((x, c) => x + (c.end - c.start), 0) / cycles.length : 0,
          leaveTime: this.leaveTime,
          endgame: this.endgameInfo,
          rp: s.rp,
          warnings: [...new Set(warnings)],
          legs,
          driveTime: driveTotal,
          endgameDrive: this.endgameDrive,
        };
      },
    };
    return agent;
  });

  // ---------- Run the match ----------
  for (const a of agents) a.runAuto();
  for (const a of agents) a.planEndgame();

  for (let guard = 0; guard < 20000; guard++) {
    const live = agents.filter((a) => !a.finished);
    if (live.length === 0) break;
    const steps = live.map((a) => ({ a, s: a.planStep() }));
    for (const { s } of steps) if (s.kind === 'done') s.apply();
    // Commit whatever happens first: a cycle finishing, or a robot's wait ending.
    let best: { a: (typeof agents)[number]; s: Step; at: number } | null = null;
    for (const { a, s } of steps) {
      const at = s.kind === 'cycle' ? s.end : s.kind === 'wait' ? s.until : Infinity;
      if (Number.isFinite(at) && (!best || at < best.at - EPS)) best = { a, s, at };
    }
    if (!best) break; // everyone is done or waiting on something that will never happen
    best.s.apply();
    if (best.s.kind === 'cycle') {
      // Partners waiting on "nothing to do" re-check now that shared state changed.
      for (const { a, s } of steps) if (a !== best.a && s.kind === 'wait' && !Number.isFinite(s.until)) a.wake(best.at);
    }
  }
  for (const a of agents) if (!a.finished) a.finalStops = a.plans.map((pl) => pl.stats.stop);
  for (const a of [...agents].sort((x, y) => x.leaveTime - y.leaveTime)) a.runEndgame();

  // ---------- Shared supply notes ----------
  const allPatterns = robots.flatMap((r) => r.teleop.patterns);
  for (const [id, at] of Object.entries(supplyOutAt)) {
    if (at <= game.autoLength + EPS && !allPatterns.some((p) => p.sourceId === id)) continue; // pre-staged pieces used up in auto: expected
    // Every robot that cycles from this source moved on to another source afterwards (leftover staged pieces, then the substation): expected.
    const users = agents.filter((a) => a.robot.teleop.patterns.some((p) => p.sourceId === id));
    const movedOn = (a: (typeof agents)[number]) =>
      a.cycles.some((c) => c.start >= at - EPS && a.robot.teleop.patterns.find((p) => p.id === c.patternId)?.sourceId !== id);
    if (users.length && users.every(movedOn)) continue;
    const label = sources.get(id)?.label ?? 'game pieces';
    allianceWarnings.push(solo ? `Supply: this robot's share of ${label} ran out at ${fmtTime(at)}.` : `Supply: the alliance's ${label} ran out at ${fmtTime(at)}.`);
  }

  const results = agents.map((a) => a.result());
  const all = summarize(game, results.flatMap((r) => r.events));
  const sum = (key: 'piecesUsed' | 'piecesPassed') => {
    const out: Record<string, number> = {};
    for (const r of results) for (const [k, v] of Object.entries(r[key])) out[k] = (out[k] ?? 0) + v;
    return out;
  };
  return {
    robots: results,
    events: all.events,
    series: all.series,
    total: all.total,
    breakdown: all.breakdown,
    piecesByTarget: all.piecesByTarget,
    piecesUsed: sum('piecesUsed'),
    piecesPassed: sum('piecesPassed'),
    sets: all.sets,
    opponentPoints: results.reduce((s, r) => s + r.opponentPoints, 0),
    boostWindows: [...boostWindows].sort((a, b) => a.start - b.start),
    rp: all.rp,
    warnings: [...new Set(allianceWarnings)],
  };
}

/** Points an alliance's scoring hands the other alliance (e.g. 2025 processor → their net), as events on the receiving side. */
export function opponentEvents(game: GameConfig, from: AllianceResult): ScoreEvent[] {
  const byId = new Map(game.targets.map((t) => [t.id, t]));
  return from.events
    .filter((e) => e.targetId && e.pieces && (byId.get(e.targetId)?.opponentPoints ?? 0) > 0 && e.points > 0)
    .map((e) => ({
      t: e.t,
      points: e.pieces! * byId.get(e.targetId!)!.opponentPoints!,
      category: 'teleop' as const,
      label: `From opponent's ${byId.get(e.targetId!)!.name}`,
    }));
}

/** Score series + RP for a list of events (e.g. an alliance plus points the opponent handed it). */
export function summarizeEvents(game: GameConfig, events: ScoreEvent[]) {
  return summarize(game, events);
}

/** Cumulative score at match time t. */
export function scoreAt(result: { series: { t: number; score: number }[] }, t: number): number {
  const s = result.series;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].t <= t + EPS) lo = mid;
    else hi = mid - 1;
  }
  return s[lo].score;
}

/** Where a robot coming from `from` meets a piece thrown up to `reach` meters out of a station at `station`. */
export function floorPickup(station: FieldPoint, from: FieldPoint, reach: number): FieldPoint {
  const d = dist(station, from);
  if (d < 1e-6) return station;
  const k = Math.min(reach, d) / d;
  return { x: station.x + (from.x - station.x) * k, y: station.y + (from.y - station.y) * k };
}

export function fmtTime(t: number) {
  return `${t.toFixed(1)}s`;
}
