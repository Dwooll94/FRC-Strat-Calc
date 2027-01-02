import type { ArriveKind, BoostWindow, CyclePattern, Defense, FieldPoint, GameConfig, PatternDefense, PatternWhen, PieceSource, RobotStrategy, ScoringTarget } from './types';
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
 *
 * Traffic (field drive mode): every committed cycle is recorded as timed path
 * segments. A drive leg that passes within TRAFFIC.radius of another robot at
 * the same time costs both robots a measured delay (2023 Zebra tracking). In
 * simulateMatch both alliances run in one event loop, so opponents count too,
 * using the game's field symmetry to put them in each alliance's frame.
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
  /** Station used, for multi-station sources (e.g. "Coral – Coral station (Left)"). */
  station?: string;
  /** When the robot occupied the pickup spot [start, end]. */
  pickup?: [number, number];
  /** A defense stint (start = leaving for the spot, end = stint over). */
  defense?: boolean;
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
  /** Teleop seconds lost to traffic (robots passing close by), included in cycle times. */
  trafficTime: number;
  /** Teleop seconds lost to opposing defense (choke points on this robot's routes), included in cycle times. */
  defenseTime: number;
  /** Teleop seconds this robot spent defending (defense patterns). */
  defendingTime: number;
  /** Robots met on this robot's teleop legs (seen when planning, or charged later by the robot that met it). */
  trafficMeets: number;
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

/**
 * Traffic cost, measured on 1,913 substation ↔ grid legs at 2023pncmp (Zebra, all six robots tracked):
 * each other robot that passes within 1.5 m during a leg adds ≈0.28 s (partner) / 0.34 s (opponent),
 * relative to that team's own typical leg. Real legs met 1.7 robots on average (0.98 partners, 0.71 opponents).
 * Simulated robots drive zero-width lines between identical spots, so their paths cross more often; meetChance
 * scales the cost so the 2023 preset match reproduces the measured ≈0.5 s of traffic per leg.
 * See tools/action-timings/traffic2023.py.
 */
export const TRAFFIC = { radius: 1.5, partner: 0.28, opponent: 0.34, meetChance: 0.6 };

/** Distance from point q to segment a–b. */
function segDist(q: FieldPoint, a: FieldPoint, b: FieldPoint) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const dd = dx * dx + dy * dy;
  const f = dd > EPS ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / dd)) : 0;
  return Math.hypot(a.x + dx * f - q.x, a.y + dy * f - q.y);
}

/** A robot's position over [t0, t1], moving linearly from a to b (a = b while parked), in its own alliance frame. */
type TrackPiece = { t0: number; t1: number; a: FieldPoint; b: FieldPoint };

/** Shared record of where every robot is, for traffic between partners and (in simulateMatch) opponents. */
class TrafficRegistry {
  private tracks = new Map<string, { side: number; pieces: TrackPiece[]; debt: number; defDebt: number; meets: number }>();
  private defenders: { side: number; pos: FieldPoint; radius: number; delay: number; t0: number; t1: number }[] = [];
  constructor(
    private game: GameConfig,
    readonly enabled: boolean,
  ) {}
  private toSide(p: FieldPoint, from: number, to: number): FieldPoint {
    if (from === to) return p;
    const L = this.game.field?.length ?? 16.54;
    const W = this.game.field?.width ?? 8.07;
    return (this.game.field?.symmetry ?? 'mirror') === 'rotational' ? { x: L - p.x, y: W - p.y } : { x: L - p.x, y: p.y };
  }
  register(key: string, side: number) {
    this.tracks.set(key, { side, pieces: [], debt: 0, defDebt: 0, meets: 0 });
  }
  /** A robot guarding a spot from t0 to t1 (defense works whether or not traffic is on). */
  addDefender(side: number, d: Defense, t0: number, t1: number) {
    if (d.radius > 0 && d.delay > 0 && t1 > t0 + EPS) this.defenders.push({ side, pos: d.pos, radius: d.radius, delay: d.delay, t0, t1 });
  }
  /** Delay opposing defenders add to a cycle whose legs (a → b, driven from t0 to t1) pass their spot while they defend. */
  defenseCost(side: number, legs: { a: FieldPoint; b: FieldPoint; t0: number; t1: number }[]) {
    let cost = 0;
    for (const d of this.defenders) {
      if (d.side === side) continue;
      const q = this.toSide(d.pos, d.side, side);
      if (legs.some((l) => l.t1 > d.t0 - EPS && l.t0 < d.t1 + EPS && segDist(q, l.a, l.b) < d.radius)) cost += d.delay;
    }
    return cost;
  }
  /** Other robots whose track comes within the radius of a leg from a to b over [t0, t1]. */
  encounters(key: string, side: number, a: FieldPoint, b: FieldPoint, t0: number, t1: number): { key: string; cost: number }[] {
    if (!this.enabled) return [];
    const out: { key: string; cost: number }[] = [];
    const span = Math.max(t1 - t0, EPS);
    const at = (u: number) => ({ x: a.x + ((b.x - a.x) * (u - t0)) / span, y: a.y + ((b.y - a.y) * (u - t0)) / span });
    const R2 = TRAFFIC.radius * TRAFFIC.radius;
    for (const [k, tr] of this.tracks) {
      if (k === key) continue;
      for (const pc of tr.pieces) {
        // A robot parked at this leg's own start or end spot is sharing a station or target: station lanes and
        // target fill penalties cover that, and real robots spread across a target's width (grid nodes, reef faces).
        if (dist(pc.a, pc.b) < EPS) {
          const q = this.toSide(pc.a, tr.side, side);
          if (dist(q, a) < TRAFFIC.radius || dist(q, b) < TRAFFIC.radius) continue;
        }
        const u0 = Math.max(t0, pc.t0);
        const u1 = Math.min(t1, pc.t1);
        if (u1 < u0 - EPS) continue;
        const ps = Math.max(pc.t1 - pc.t0, EPS);
        const oAt = (u: number) => this.toSide({ x: pc.a.x + ((pc.b.x - pc.a.x) * (u - pc.t0)) / ps, y: pc.a.y + ((pc.b.y - pc.a.y) * (u - pc.t0)) / ps }, tr.side, side);
        // Relative position is linear over the overlap: closest approach of a segment to the origin.
        const p0 = at(u0), q0 = oAt(u0), p1 = at(u1), q1 = oAt(u1);
        const rx = p0.x - q0.x, ry = p0.y - q0.y;
        const dx = p1.x - q1.x - rx, dy = p1.y - q1.y - ry;
        const dd = dx * dx + dy * dy;
        const f = dd > EPS ? Math.max(0, Math.min(1, -(rx * dx + ry * dy) / dd)) : 0;
        if ((rx + dx * f) ** 2 + (ry + dy * f) ** 2 < R2) {
          out.push({ key: k, cost: TRAFFIC.meetChance * (tr.side === side ? TRAFFIC.partner : TRAFFIC.opponent) });
          break;
        }
      }
    }
    return out;
  }
  /** Delay owed from the last cycle: traffic + defense. */
  debt(key: string) {
    const tr = this.tracks.get(key);
    return tr ? tr.debt + tr.defDebt : 0;
  }
  defenseDebt(key: string) {
    return this.tracks.get(key)?.defDebt ?? 0;
  }
  meets(key: string) {
    return this.tracks.get(key)?.meets ?? 0;
  }
  /**
   * Commit a cycle: record its path, clear the delay it just paid, and charge every meeting to both robots.
   * Both pay at the start of their next cycle, so the outcome doesn't depend on which robot committed first.
   */
  commit(key: string, pieces: TrackPiece[], met: { key: string; cost: number }[], defense = 0) {
    const tr = this.tracks.get(key);
    if (!tr) return;
    tr.pieces.push(...pieces.filter((p) => p.t1 > p.t0 + EPS));
    tr.debt = 0;
    tr.defDebt = defense;
    for (const m of met) {
      const o = this.tracks.get(m.key);
      if (!o) continue;
      tr.debt += m.cost;
      tr.meets++;
      o.debt += m.cost;
      o.meets++;
    }
  }
}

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

/** The game as the opposing alliance sees it: each target's opponentActiveWindows swapped with its activeWindows. */
export function opponentView(game: GameConfig): GameConfig {
  if (!game.targets.some((t) => t.opponentActiveWindows != null)) return game;
  return {
    ...game,
    targets: game.targets.map((t) => (t.opponentActiveWindows == null ? t : { ...t, activeWindows: t.opponentActiveWindows, opponentActiveWindows: t.activeWindows ?? null })),
  };
}

export function simulateAlliance(game: GameConfig, robots: RobotStrategy[], opts: { share?: number; solo?: boolean; traffic?: boolean } = {}): AllianceResult {
  const traffic = new TrafficRegistry(game, opts.traffic !== false);
  const al = setupAlliance(game, robots, { ...opts, oppGame: opponentView(game) }, traffic, 0);
  runMatch([al]);
  return al.finish();
}

/**
 * Both alliances in one event loop, so their robots' traffic affects each other. Red is side 0, blue side 1;
 * each alliance keeps its own slot limits, supplies, boosts and set bonuses.
 */
export function simulateMatch(
  game: GameConfig,
  red: RobotStrategy[],
  blue: RobotStrategy[],
  opts: { traffic?: boolean; redGame?: GameConfig; blueGame?: GameConfig } = {},
): { red: AllianceResult; blue: AllianceResult } {
  // Per-alliance games (same ids and field) let rules differ by side, e.g. 2026 hub shifts. The game as written is
  // red's view; blue gets the opponents' windows where a target has them.
  const traffic = new TrafficRegistry(game, opts.traffic !== false);
  const redGame = opts.redGame ?? game;
  const blueGame = opts.blueGame ?? opponentView(game);
  const r = setupAlliance(redGame, red, { oppGame: blueGame }, traffic, 0);
  const b = setupAlliance(blueGame, blue, { oppGame: redGame }, traffic, 1);
  runMatch([r, b]);
  return { red: r.finish(), blue: b.finish() };
}

type AllianceRun = ReturnType<typeof setupAlliance>;

/** Auto, then teleop cycles for every robot of every alliance in time order, then endgame. */
function runMatch(alliances: AllianceRun[]) {
  const agents = alliances.flatMap((al) => al.agents);
  for (const a of agents) a.runAuto();
  for (const a of agents) a.planEndgame();
  for (let guard = 0; guard < 40000; guard++) {
    const live = agents.filter((a) => !a.finished);
    if (live.length === 0) break;
    const steps = live.map((a) => ({ a, s: a.planStep() }));
    for (const { s } of steps) if (s.kind === 'done') s.apply();
    // Commit whatever happens first: a cycle finishing, or a robot's wait ending.
    let best: { a: (typeof agents)[number]; s: (typeof steps)[number]['s']; at: number } | null = null;
    for (const { a, s } of steps) {
      const at = s.kind === 'cycle' ? s.end : s.kind === 'wait' ? s.until : Infinity;
      if (Number.isFinite(at) && (!best || at < best.at - EPS)) best = { a, s, at };
    }
    if (!best) break; // everyone is done or waiting on something that will never happen
    best.s.apply();
    if (best.s.kind === 'cycle') {
      // Partners waiting on "nothing to do" re-check now that shared state changed.
      for (const { a, s } of steps) if (a !== best.a && a.side === best.a.side && s.kind === 'wait' && !Number.isFinite(s.until)) a.wake(best.at);
    }
  }
  for (const a of agents) if (!a.finished) a.finalStops = a.plans.map((pl) => pl.stats.stop);
  for (const al of alliances) for (const a of [...al.agents].sort((x, y) => x.leaveTime - y.leaveTime)) a.runEndgame();
}

function setupAlliance(game: GameConfig, robots: RobotStrategy[], opts: { share?: number; solo?: boolean; oppGame?: GameConfig }, traffic: TrafficRegistry, side: number) {
  const T = matchLength(game);
  /** The opponents' copy of each target (for "while the opponents' … is active" conditions). */
  const oppTargets = new Map((opts.oppGame ?? opponentView(game)).targets.map((t) => [t.id, t]));
  const share = opts.share ?? 1;
  const solo = !!opts.solo;
  const targets = new Map(game.targets.map((t) => [t.id, t]));
  const sources = new Map(allSources(game).map((s) => [s.id, s]));
  const allianceWarnings: string[] = [];

  // ---------- Shared limits ----------
  const counts: Record<string, number> = {};
  const autoCounts: Record<string, number> = {};
  const capFor = (t: ScoringTarget) => (t.capacity == null ? Infinity : t.capacity * share);
  const room = (t: ScoringTarget, maxCount: number | null = null) => {
    const c = counts[t.id] ?? 0;
    const left = Math.max(0, Math.min(capFor(t), maxCount ?? Infinity) - c);
    const need = t.needs && targets.get(t.needs.targetId);
    if (!t.needs || !need) return left;
    // Prerequisite (2019 cargo needs a hatch panel): only slots a piece in the other target has opened.
    const opened = t.needs.open * share + (counts[need.id] ?? 0) - (t.needs.teleopOnly ? (autoCounts[need.id] ?? 0) : 0) - c;
    if (opened >= left - EPS) return left;
    // Less than half a slot open (an expected-value crumb) isn't worth a trip: wait for the next one to open.
    return opened < 0.5 ? 0 : opened;
  };
  const supplyLeft: Record<string, number> = {};
  for (const s of sources.values()) supplyLeft[s.id] = s.supply == null ? Infinity : s.supply * share;
  const supplyOutAt: Record<string, number> = {};
  const supplyOf = (id: string | null | undefined) => (id && id in supplyLeft ? supplyLeft[id] : Infinity);

  // ---------- Pickup spots (feeder stations) ----------
  /** The physical spots of a source. Several stations share the source's supply; each has its own lanes. */
  type Spot = { key: string; id: string | null; name: string; pos: FieldPoint | null; arrive?: ArriveKind; throwDistance: number; lanes: number; throwOccupies: boolean };
  const spotsOf = (src: SourceInfo): Spot[] =>
    src.stations?.length
      ? src.stations.map((st) => ({
          key: `${src.id}/${st.id}`,
          id: st.id,
          name: `${src.label} (${st.name})`,
          pos: st.pos ?? null,
          arrive: st.arrive,
          throwDistance: st.throwDistance ?? 0,
          lanes: Math.max(1, st.lanes ?? 1),
          throwOccupies: !!st.throwOccupies,
        }))
      : [{ key: src.id, id: null, name: src.label, pos: src.pos ?? null, arrive: src.arrive, throwDistance: src.throwDistance ?? 0, lanes: Infinity, throwOccupies: false }];
  /** Pickup intervals robots have committed at each spot. */
  const busy: Record<string, [number, number][]> = {};
  /** Earliest start ≥ at when a lane is free for `dur` seconds. */
  const laneStart = (spot: Spot, at: number, dur: number) => {
    const list = busy[spot.key];
    if (!list || !Number.isFinite(spot.lanes)) return at;
    const starts = [at, ...list.map((b) => b[1]).filter((e) => e > at)].sort((a, b) => a - b);
    for (const s of starts) {
      const overlap = list.filter((b) => b[0] < s + dur - EPS && b[1] > s + EPS).length;
      if (overlap < spot.lanes) return s;
    }
    return starts[starts.length - 1];
  };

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
  const boostState = new Map(boosts.map((b) => [b.id, { charges: 0, start: -Infinity, end: -Infinity, left: 0, armed: false, armedAt: -Infinity }]));
  const boostWindows: AllianceResult['boostWindows'] = [];
  const boostActive = (id: string | undefined, at: number) => {
    const st = id ? boostState.get(id) : undefined;
    return !!st && at >= st.start - EPS && at < st.end - EPS && st.left > EPS;
  };
  /** A staged boost that is charged and waiting for a robot to line up. */
  const boostArmed = (id: string | undefined, at = -Infinity) => {
    const st = id ? boostState.get(id) : undefined;
    if (!st) return false;
    // Banked, or a staged window a partner opens after `at` (this robot can still line up for it).
    return st.armed || (st.start > at + EPS && st.left > EPS && boosts.find((b) => b.id === id)?.trigger === 'staged');
  };

  // ---------- Pattern conditions ("when") ----------
  /** "While the opponents' target is (in)active" = the same check on the opponents' copy of the target. */
  const oppCond = (w: PatternWhen): [PatternWhen, ScoringTarget | undefined] => [
    { kind: w.kind === 'opp-target-active' ? 'target-active' : 'target-inactive', refId: w.refId },
    w.refId ? oppTargets.get(w.refId) : undefined,
  ];
  const isOpp = (w: PatternWhen | undefined) => w?.kind === 'opp-target-active' || w?.kind === 'opp-target-inactive';
  const condOk = (w: PatternWhen | undefined, at: number): boolean => {
    if (!w || w.kind === 'always') return true;
    if (isOpp(w)) return targetCondOk(...oppCond(w), at);
    if (w.kind === 'boost-active') return boostActive(w.refId, at) || boostArmed(w.refId, at);
    if (w.kind === 'boost-inactive') return !boostActive(w.refId, at) && !boostState.get(w.refId ?? '')?.armed;
    return targetCondOk(w, w.refId ? targets.get(w.refId) : undefined, at);
  };
  function targetCondOk(w: PatternWhen, tg: ScoringTarget | undefined, at: number) {
    if (!tg || windowsOf(tg).length === 0) return w.kind === 'target-active';
    return w.kind === 'target-active' ? !!windowAt(tg, at) : !windowAt(tg, at);
  }
  /** While the condition holds at `at`, the time it stops holding (a cycle must finish by then). */
  const condUntil = (w: PatternWhen | undefined, at: number): number => {
    if (!w || w.kind === 'always') return Infinity;
    if (isOpp(w)) return targetCondUntil(...oppCond(w), at);
    if (w.kind === 'boost-inactive') {
      // A window a partner already opened later on.
      const st = boostState.get(w.refId ?? '');
      return st && st.start > at + EPS ? st.start : Infinity;
    }
    if (w.kind === 'boost-active') {
      // Banked and not yet open: the window opens when this robot (or a partner) lines up.
      // Staged (human-player) boosts: a robot that set out for the window scores when it gets there, boosted or not
      // (it lines up for the next bank if one is waiting).
      if (boosts.find((b) => b.id === w.refId)?.trigger === 'staged') return Infinity;
      return boostState.get(w.refId ?? '')?.end ?? Infinity;
    }
    return targetCondUntil(w, w.refId ? targets.get(w.refId) : undefined, at);
  };
  function targetCondUntil(w: PatternWhen, tg: ScoringTarget | undefined, at: number) {
    if (!tg) return Infinity;
    const ws = windowsOf(tg);
    if (w.kind === 'target-active') return windowAt(tg, at)?.end ?? Infinity;
    const next = ws.filter((x) => x.start > at + EPS).sort((a, b) => a.start - b.start)[0];
    return next ? next.start : Infinity;
  }
  /** While the condition fails at `at`, the next time it may start holding (Infinity if unknown). */
  const condNext = (w: PatternWhen | undefined, at: number): number => {
    if (!w || w.kind === 'always') return at;
    if (isOpp(w)) {
      const [tw, tg] = oppCond(w);
      if (!tg) return at;
      return tw.kind === 'target-active' ? nextActive(tg, at) : (windowAt(tg, at)?.end ?? at);
    }
    const st = boostState.get(w.refId ?? '');
    if (w.kind === 'boost-inactive') return st?.armed ? Infinity : st ? st.end : Infinity; // banked: a partner will open it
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
    /** Defense patterns have no source (a placeholder: never used for them). */
    src: SourceInfo;
    /** Defense pattern: where and how it defends. */
    def: PatternDefense | null;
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
    /** Boosts this robot lines up for (it has a "while boosted" pattern for them). */
    const stagesFor = new Set(robot.teleop.patterns.flatMap((p) => (p.when?.kind === 'boost-active' && p.when.refId ? [p.when.refId] : [])));
    let opponentPts = 0;

    const drawSupply = (id: string, n: number, t: number) => {
      if (!(id in supplyLeft) || n <= 0) return;
      piecesUsed[id] = (piecesUsed[id] ?? 0) + n;
      supplyLeft[id] = Math.max(0, supplyLeft[id] - n);
      if (supplyLeft[id] <= 1e-6 && supplyOutAt[id] == null) supplyOutAt[id] = t;
    };

    /** Record scored pieces and any boost / set bonus they unlock. */
    const openBoost = (b: BoostWindow, t: number) => {
      const st = boostState.get(b.id)!;
      st.armed = false;
      st.start = t;
      st.end = t + Math.max(0, b.duration);
      st.left = b.maxPieces ?? Infinity;
      const w = { boostId: b.id, name: b.name, start: t, end: st.end };
      boostWindows.push(w);
      myBoosts.push(w);
    };
    /** `opens`: a banked (staged) boost this score opens, because the robot lined up for it. */
    const addPieces = (target: ScoringTarget, n: number, t: number, category: 'auto' | 'teleop', label: string, opens?: BoostWindow) => {
      if (n <= EPS) return 0;
      if (opens && category === 'teleop' && boostState.get(opens.id)?.armed) openBoost(opens, t);
      counts[target.id] = (counts[target.id] ?? 0) + n;
      if (category === 'auto') autoCounts[target.id] = (autoCounts[target.id] ?? 0) + n;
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
          if (b.chargeTargetId !== target.id || st.armed || (t >= st.start - EPS && t <= st.end + EPS)) continue; // no charging while a window is active or banked
          st.charges += n;
          if (st.charges >= b.chargeCount - 1e-6) {
            // Expected-value surplus carries over (it is the chance an earlier piece was the one that missed).
            st.charges -= b.chargeCount;
            if (b.trigger === 'staged') {
              st.armed = true;
              st.armedAt = t;
            }
            else openBoost(b, t);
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
    // Old saves: "plays defense instead" = one defense pattern for all of teleop (the cycle patterns are ignored).
    const patternsIn: CyclePattern[] = robot.defense
      ? [{ id: `${robot.id}-defense`, name: 'Defense', sourceId: '', piecesPerCycle: 0, driveToPickup: 0, pickupTime: 0, driveToScore: 0, scoreTime: 0, pickupAccuracy: 100, scoreAccuracy: 100, maxCycles: null, defense: { ...robot.defense, duration: null } }]
      : tp.patterns;
    const cycling = patternsIn.filter((p) => !p.defense);
    if (patternsIn.length === 0) warnings.push('Teleop: no cycle patterns defined.');
    if (priorities.length === 0 && cycling.some((p) => !p.targetId && !p.passToSourceId)) warnings.push('Teleop: no scoring targets selected.');
    for (const p of patternsIn) {
      const stats: PatternStats = { patternId: p.id, name: p.name, cycles: 0, avgCycleTime: 0, start: null, end: null, stop: 'invalid', drive: 0 };
      patternStats.push(stats);
      if (p.defense) {
        // Defense needs positions (field drive mode). Without a match opponent it just holds the spot.
        if (!fieldMode) {
          warnings.push(`Teleop: defense pattern “${p.name}” needs field drive mode.`);
          continue;
        }
        plans.push({ p, stats, src: undefined as unknown as SourceInfo, def: p.defense, dest: null, prios: [], pick: 1, sacc: 1, carry: 0, total: 0 });
        continue;
      }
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
      plans.push({ p, stats, src, def: null, dest, prios, pick, sacc, carry, total: 0 });
    }
    /** Where a pattern scores/passes (field mode) and how it arrives there. */
    const scoreSpot = (pl: Plan, tgtPos: FieldPoint | null, tgtArrive: ArriveKind | undefined, pickPos?: FieldPoint | null) => {
      const { p } = pl;
      if (p.scoreFrom === 'pickup') return { pos: pickPos ?? pl.src.pos ?? null, arrive: (p.scoreArrive ?? 'stop') as ArriveKind, name: pl.src.label };
      if (p.scoreFrom === 'custom') return { pos: p.scoreFromPos ?? null, arrive: (p.scoreArrive ?? 'stop') as ArriveKind, name: `${p.name} scoring spot` };
      return { pos: tgtPos, arrive: (p.scoreArrive ?? tgtArrive ?? 'stop') as ArriveKind, name: '' };
    };

    const key = `${side}:${ri}`;
    traffic.register(key, side);
    const agent = {
      robot,
      index: ri,
      side,
      trafficTime: 0,
      defenseTime: 0,
      /** Teleop seconds this robot spent defending (at its spot). */
      defendingTime: 0,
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
      fetchSpot: null as Spot | null,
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
          if (pl.def) {
            endSpots.push(pl.def.pos);
            continue;
          }
          if (pl.p.scoreFrom === 'pickup') {
            for (const sp of spotsOf(pl.src)) if (sp.pos) endSpots.push(sp.pos);
            continue;
          }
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
        const egArrive: ArriveKind = element?.arrive ?? 'stop';
        // Fetch from whichever station makes the whole trip (there, then to the endgame element) shortest.
        let fetchSpot: Spot | null = null;
        let fetchDrive = 0;
        if (bring.bringing && fetchSrc) {
          const options = spotsOf(fetchSrc).map((sp) => {
            const there = fieldMode && sp.pos ? worstDrive(sp.pos, sp.arrive ?? 'stop', 0, sp.name) : 0;
            const after = element && sp.pos ? move({ pos: sp.pos, vel: 0, prev: null }, element.pos, egArrive, eg.driveTime, element.name).time : 0;
            return { sp, there, total: there + after };
          });
          const pickBest = options.reduce((a, b) => (b.total < a.total - EPS ? b : a));
          fetchSpot = pickBest.sp;
          fetchDrive = pickBest.there;
        }
        this.fetchSpot = fetchSpot;
        // Field mode: "fetch time" is just the pickup; the drive to the source is added from the map.
        const fetchTime = bring.bringing ? fetchDrive + Math.max(0, eg.pieceFetchTime ?? 0) : 0;
        const pieceTime = bring.bringing ? Math.max(0, eg.pieceScoreTime) : 0;
        const egDrive = !element
          ? 0
          : bring.bringing && fieldMode && fetchSpot?.pos
            ? move({ pos: fetchSpot.pos, vel: 0, prev: null }, element.pos, egArrive, eg.driveTime, element.name).time
            : worstDrive(element.pos, egArrive, eg.driveTime, element.name);
        const egNeed = egDrive + Math.max(0, eg.executeTime) + pieceTime;
        if (element) {
          const leaveAt = eg.leaveAt ?? egNeed;
          this.leaveTime = Math.max(game.autoLength, Math.min(T, T - leaveAt));
        }
        this.reserve = fetchTime; // time held back for the final endgame pickup
        this.endgameDrive = egDrive;
        if (!ms.pos && plans.length) ms = { pos: plans[0].def ? plans[0].def.pos : spotsOf(plans[0].src)[0].pos, vel: 0, prev: null };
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
        const { p, src, pick, carry } = pl;
        const t = this.t;
        // A defense pattern runs one stint per pass through the list unless given more.
        const cap = pl.def ? (p.maxCycles ?? 1) : p.maxCycles;
        if (cap != null && ranCur >= cap) return { stop: 'max-cycles' };
        if (!condOk(p.when, t)) return { stop: 'condition' };
        if (pl.def) return this.tryDefense(pl, pl.def);
        // Less than half a piece left (an expected-value crumb after missed pickups): not worth a full cycle.
        if (!p.partialLoads && supplyLeft[src.id] < 0.5 && supplyLeft[src.id] < carry * pick - 1e-6) return { stop: 'source-empty' };
        const until = condUntil(p.when, t);
        const deadline = Math.min(until, this.leaveTime - this.reserve);
        const slowdown = Math.max(0, tp.cycleSlowdown) * this.cycleNo;
        const pickupT = Math.max(0, p.pickupTime);
        const scoreT = Math.max(0, p.scoreTime);
        const allSpots = spotsOf(src);
        const pinned = allSpots.filter((sp) => sp.id && sp.id === p.stationId);
        const candidates = pinned.length ? pinned : allSpots;
        // Plan the cycle via each candidate station; the one that finishes first wins.
        let best: { stop: PatternStop } | { end: number; commit: () => void } | null = null;
        for (const spot of candidates) {
          const r = this.planAt(pl, spot, { t, until, deadline, slowdown, pickupT, scoreT });
          if ('end' in r ? !best || !('end' in best) || r.end < best.end - EPS : !best) best = r;
        }
        return best ?? { stop: 'source-empty' };
      },

      /**
       * One stint of defense: drive to the spot, then defend until the duration is up, the condition ends, or it's time
       * to leave for endgame. The step commits on arrival (so opponents' later cycles see the defender), then the robot
       * is busy until the stint ends.
       */
      tryDefense(pl: Plan, def: PatternDefense): { stop: PatternStop } | { end: number; commit: () => void } {
        const t = this.t;
        const until = condUntil(pl.p.when, t);
        const deadline = Math.min(until, this.leaveTime - this.reserve, T);
        const d1 = traffic.debt(key);
        const there = move(ms, def.pos, 'stop', 0, `${pl.p.name} spot`);
        const arrive = t + d1 + there.time;
        const stintEnd = Math.min(deadline, def.duration != null ? arrive + Math.max(0, def.duration) : Infinity);
        if (stintEnd < arrive + 1) return { stop: stintEnd >= until - EPS ? 'condition' : 'out-of-time' };
        return {
          end: arrive,
          commit: () => {
            const paidDefense = traffic.defenseDebt(key);
            this.defenseTime += paidDefense;
            this.trafficTime += d1 - paidDefense;
            // Drive there (traffic with others on the way); parked, it slows opponents through the defense delay only.
            const from = ms.pos;
            const pieces: TrackPiece[] = from && there.rec ? [{ t0: t, t1: arrive, a: from, b: def.pos }] : [];
            const met = there.rec ? traffic.encounters(key, side, there.rec.from, there.rec.to, t, arrive) : [];
            const legs = there.rec ? [{ a: there.rec.from, b: there.rec.to, t0: t, t1: arrive }] : [];
            traffic.commit(key, pieces, met, traffic.defenseCost(side, legs));
            traffic.addDefender(side, def, arrive, stintEnd);
            commitMove(there);
            ms = there.st;
            pl.stats.drive += there.time;
            this.cycles.push({ patternId: pl.p.id, start: t, end: stintEnd, pieces: 0, points: 0, defense: true });
            if (pl.stats.start == null) pl.stats.start = t;
            pl.stats.end = stintEnd;
            pl.stats.cycles++;
            pl.total += stintEnd - t;
            this.defendingTime += stintEnd - arrive;
            this.t = stintEnd;
          },
        };
      },

      /** Plan one cycle of a pattern picking up at a specific spot (station). */
      planAt(
        pl: Plan,
        spot: Spot,
        c: { t: number; until: number; deadline: number; slowdown: number; pickupT: number; scoreT: number },
      ): { stop: PatternStop } | { end: number; commit: () => void } {
        const { p, src, dest, prios, pick, sacc, carry } = pl;
        const { t, until, deadline, slowdown, pickupT, scoreT } = c;
        // Thrown / rolled out of the station: meet the piece on the floor, up to throwDistance toward the robot.
        const floor = p.pickupFromFloor && spot.throwDistance > 0 && spot.pos;
        const pickPos = floor && ms.pos ? floorPickup(spot.pos!, ms.pos, spot.throwDistance) : spot.pos;
        const pickArrive: ArriveKind = p.pickupArrive ?? (floor ? 'through' : (spot.arrive ?? 'stop'));
        const toPickup = move(ms, pickPos, pickArrive, p.driveToPickup, spot.name);
        // Does this pickup tie up one of the station's lanes? (Grabbing a thrown-out piece off the floor may not.)
        const occupies = !floor || spot.throwOccupies;
        // Scoring right where it picked up (full-court shooter at the feeder) keeps the spot for the whole stay.
        const staysAtStation = p.scoreFrom === 'pickup';
        // Traffic: delay owed from robots met on earlier cycles, paid on the way to this pickup.
        const d1 = fieldMode ? traffic.debt(key) : 0;
        /** Record the cycle's path, and charge any robots it meets (both sides pay on their next cycle). */
        const commitTraffic = (pickStart: number, pickEnd: number, holdEnd: number, leg2: { time: number; rec: LegRec | null; st: MoveState }, end: number) => {
          if (!fieldMode) return;
          const paidDefense = traffic.defenseDebt(key);
          this.defenseTime += paidDefense;
          this.trafficTime += d1 - paidDefense;
          const met1 = toPickup.rec ? traffic.encounters(key, side, toPickup.rec.from, toPickup.rec.to, t, t + toPickup.time + d1) : [];
          const met2 = leg2.rec ? traffic.encounters(key, side, leg2.rec.from, leg2.rec.to, pickEnd, pickEnd + leg2.time) : [];
          const pieces: TrackPiece[] = [];
          const from = ms.pos;
          const leg1End = t + toPickup.time + d1;
          if (from && pickPos) pieces.push({ t0: t, t1: leg1End, a: from, b: pickPos });
          if (pickPos) pieces.push({ t0: leg1End, t1: Math.max(pickStart, holdEnd), a: pickPos, b: pickPos });
          const sp = leg2.st.pos;
          const leg2End = pickEnd + leg2.time;
          if (pickPos && sp) pieces.push({ t0: pickEnd, t1: leg2End, a: pickPos, b: sp });
          if (sp) pieces.push({ t0: leg2End, t1: end, a: sp, b: sp });
          const legs: { a: FieldPoint; b: FieldPoint; t0: number; t1: number }[] = [];
          if (toPickup.rec) legs.push({ a: toPickup.rec.from, b: toPickup.rec.to, t0: t, t1: leg1End });
          if (leg2.rec) legs.push({ a: leg2.rec.from, b: leg2.rec.to, t0: pickEnd, t1: leg2End });
          traffic.commit(key, pieces, [...met1, ...met2], traffic.defenseCost(side, legs));
        };
        /** Wait for a free lane: returns [pickup start, wait]. */
        const lane = (dur: number): [number, number] => {
          const at = t + toPickup.time + slowdown + d1;
          const s = occupies ? laneStart(spot, at, dur) : at;
          return [s, s - at];
        };
        const reserveLane = (s: number, dur: number) => {
          if (occupies && Number.isFinite(spot.lanes)) (busy[spot.key] ??= []).push([s, s + dur]);
        };
        /** Drive from the pickup to where the robot scores/passes. */
        const toScore = (tgtPos: FieldPoint | null, tgtArrive: ArriveKind | undefined, tgtName: string) => {
          const sp = scoreSpot(pl, tgtPos, tgtArrive, pickPos);
          return move(toPickup.st, sp.pos, sp.arrive, p.driveToScore, sp.name || tgtName);
        };
        const commitCycle = (end: number, pieces: number, points: number, leg2: ReturnType<typeof toScore>, pickup: [number, number]) => {
          commitMove(toPickup, leg2);
          ms = leg2.st;
          const drive = toPickup.time + leg2.time;
          pl.stats.drive += drive;
          this.cycles.push({ patternId: p.id, start: t, end, pieces, points, station: spot.id ? spot.name : undefined, pickup });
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
            const pickDur = pickupT * scale;
            const holdDur = pickDur + (staysAtStation ? scoreT * scale : 0);
            const [pickStart, wait] = lane(holdDur);
            const drives = toPickup.time + leg2.time + slowdown + wait + d1;
            const end = t + Math.max(0.1, drives + varTime);
            return {
              end,
              fixed: drives,
              varTime,
              commit: () => {
                commitTraffic(pickStart, pickStart + pickDur, pickStart + holdDur, leg2, end);
                reserveLane(pickStart, holdDur);
                drawSupply(src.id, picked, pickStart + pickDur);
                const delivered = picked * sacc;
                supplyLeft[dest.id] += delivered;
                piecesPassed[dest.id] = (piecesPassed[dest.id] ?? 0) + delivered;
                commitCycle(end, delivered, 0, leg2, [pickStart, pickStart + pickDur]);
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
          const pickDur = pickupT * scale;
          const holdDur = pickDur + (staysAtStation ? scoreDur : 0);
          const [pickStart, wait] = lane(holdDur);
          const drives = toPickup.time + leg2.time + slowdown + wait + d1;
          const arrive = t + Math.max(0.1, drives + travelExtra + pickDur);
          // If the target is inactive when the robot arrives (or would close mid-score), it holds its pieces and waits.
          let scoreStart = nextActive(alloc[0].tgt, arrive, scoreDur);
          // Staged boost (2024 amplify): a "while boosted" robot lines up and holds until the window opens.
          // Any robot that lines up for this boost also holds a note that arrives while it is banked or about to open.
          const stagedBoost = boosts.find((b) => b.trigger === 'staged' && b.boostedTargetId === alloc[0].tgt.id && stagesFor.has(b.id));
          let opens: BoostWindow | undefined;
          if (stagedBoost && !boostActive(stagedBoost.id, scoreStart)) {
            const st = boostState.get(stagedBoost.id)!;
            if (st.start > scoreStart + EPS && st.left > EPS) scoreStart = nextActive(alloc[0].tgt, st.start, scoreDur); // a partner opens it while we wait
            else if (st.armed) {
              scoreStart = nextActive(alloc[0].tgt, Math.max(scoreStart, st.armedAt), scoreDur);
              opens = stagedBoost;
            }
          }
          const end = scoreStart + scoreDur;
          return {
            end,
            fixed: drives + travelExtra + scoreExtra + (scoreStart - arrive),
            varTime: (pickupT + scoreT) * scale,
            commit: () => {
              commitTraffic(pickStart, pickStart + pickDur, pickStart + holdDur, leg2, end);
              // Pieces picked up = scored / scoring accuracy: misses still use up supply.
              reserveLane(pickStart, holdDur);
              drawSupply(src.id, allocated / sacc, pickStart + pickDur);
              let pts = 0;
              for (const { tgt, n } of alloc) pts += addPieces(tgt, n, end, 'teleop', `Teleop: ${tgt.name}`, tgt === alloc[0].tgt ? opens : undefined);
              commitCycle(end, allocated, pts, leg2, [pickStart, pickStart + pickDur]);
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
          const spot = this.fetchSpot ?? spotsOf(fetchSrc)[0];
          if (fieldMode && spot.pos) {
            const f = move(ms, spot.pos, spot.arrive ?? 'stop', 0, spot.name);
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
          trafficTime: this.trafficTime,
          defenseTime: this.defenseTime,
          defendingTime: this.defendingTime,
          trafficMeets: traffic.meets(key),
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

  const finish = (): AllianceResult => {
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
  };
  return { agents, finish };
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
