import type { CyclePattern, Defense, FieldPoint, GameConfig, RobotStrategy } from './types';
import { DEFAULT_DRIVETRAIN } from './physics';
import { newPattern, newRobot, uid } from './presets';

/**
 * Real Einstein robots (2023–2026) as recipes that refer to the year preset's targets, sources, auto actions and
 * endgame elements by name. Built by tools/real-robots (TBA division data + Einstein tracking), then calibrated.
 *
 * Two versions per team:
 *  - 'division': pieces per match by target from the team's Championship division (component OPR); the time per
 *    cycle is calibrated so a solo sim of the robot scores that many teleop pieces.
 *  - 'tracking': pickup/score dwell from the team's own Einstein tracking; the time per cycle is calibrated so its
 *    simulated cycle time matches its tracked Einstein cycle time. Target mix still comes from division data.
 */
export type RealVariant = 'division' | 'tracking';

/** One teleop loop entry: a pattern with a fixed target, or a pass into another source. */
export interface RealLoopEntry {
  /** Target name (ignored for passes). */
  target: string;
  source: [string, string];
  cycles: number;
  when?: 'boost-active' | 'boost-inactive';
  /** Pass the pieces into this source instead of scoring (2024 feeders lobbing notes into the wing). */
  passTo?: [string, string];
  /** Score / pass from here (own frame) on the move, instead of at the target. */
  from?: FieldPoint;
  /** Dropped in an alliance where a partner charges the boost, or feeds (passes into a source). */
  dropIf?: 'partner-charges' | 'partner-feeds';
}

/** What the robot actually did on Einstein (2024): replaces the qualification loop when it plays in an alliance. */
export interface RealRole {
  kind: 'feeder' | 'wing' | 'hybrid' | 'defense';
  loop?: RealLoopEntry[];
  defense?: Defense;
  /** Tracking version: extra time fitted to this role's measured loop time (default: the recipe's). */
  extra?: number;
}

export interface RealRecipe {
  team: number;
  variant: RealVariant;
  drive: { gearRatio?: number; foc?: boolean; lowProfile?: boolean };
  auto: { actions: string[]; pieces: { target: string; source: [string, string] | null; count: number }[] };
  teleop: {
    /** Repeated in order (the qualification-style loop the calibration fits). */
    loop: RealLoopEntry[];
    piecesPerCycle: number;
    partialLoads?: boolean;
    pickupTime: number;
    scoreTime: number;
    /** Fraction of cycles that score (division version: makes up the fraction of a cycle the calibration can't). */
    accuracy: number;
  };
  endgame: null | {
    element: string;
    level: string;
    success: number;
    executeTime: number;
    /** Seconds before the end the robot leaves for the endgame (null = just in time). */
    leaveAt: number | null;
    piece?: { source: [string, string]; accuracy: number };
  };
  /** Calibrated seconds added (or, if negative, removed) per cycle. */
  extra: number;
  /** Calibration note, e.g. the goal was out of reach. */
  note?: string;
  /** Einstein role, used when the robot plays in an alliance. */
  role?: RealRole;
}

export interface RealMatch {
  key: string;
  red: number[];
  blue: number[];
  /** Actual score less foul points. */
  actual: { red: number; blue: number };
  /** 2026: hub shifts (1–4) each alliance had active. */
  activeShifts?: { red: number[]; blue: number[] };
}

export interface RealYearData {
  year: number;
  recipes: RealRecipe[];
  matches: RealMatch[];
  /** Division OPR of score less fouls, by team (the baseline to beat). */
  opr: Record<string, number>;
}

const find = <T extends { name: string }>(list: T[], name: string, what: string) => {
  const x = list.find((i) => i.name === name);
  if (!x) throw new Error(`Real robots: no ${what} “${name}” in this game`);
  return x;
};
const sourceId = (game: GameConfig, [type, name]: [string, string]) => {
  const pt = game.pieceTypes.find((p) => p.name === type);
  const s = pt?.sources.find((x) => x.name === name);
  if (!s) throw new Error(`Real robots: no source “${type} / ${name}”`);
  return s.id;
};

/** Split the calibrated extra time: positive goes on the two legs of a cycle, negative comes off pickup/score time. */
export function applyExtra(r: RealRecipe) {
  const base = r.teleop.pickupTime + r.teleop.scoreTime;
  let overhead = DEFAULT_DRIVETRAIN.legOverhead;
  let scale = 1;
  if (r.extra >= 0) overhead += r.extra / 2;
  else {
    const cut = -r.extra;
    const fromOverhead = Math.min(cut, overhead * 2);
    overhead -= fromOverhead / 2;
    const rest = cut - fromOverhead;
    scale = base > 0 ? Math.max(0.15, (base - rest) / base) : 1;
  }
  return { overhead, pickupTime: r.teleop.pickupTime * scale, scoreTime: r.teleop.scoreTime * scale };
}

/** The loop a recipe plays with: its Einstein role's when in an alliance. */
const loopOf = (r: RealRecipe, useRole: boolean) => (useRole && r.role?.loop) || r.teleop.loop;

/**
 * `partners`: the rest of the alliance. Given (even empty) = the robot plays its Einstein role; omitted = its
 * qualification loop (what the calibration fits). `opts.role` overrides.
 */
export function buildRealRobot(game: GameConfig, r: RealRecipe, slot: number, partners?: RealRecipe[], opts: { role?: boolean } = {}): RobotStrategy {
  const useRole = opts.role ?? partners !== undefined;
  const role = useRole ? r.role : undefined;
  const mates = partners ?? [];
  const boost = game.boosts[0];
  const chargeName = boost && game.targets.find((t) => t.id === boost.chargeTargetId)?.name;
  const partnerCharges = !!chargeName && mates.some((x) => loopOf(x, useRole).some((l) => !l.passTo && l.target === chargeName));
  const partnerFeeds = mates.some((x) => loopOf(x, useRole).some((l) => l.passTo));
  const robot = newRobot(game, slot, { name: `${r.team} · ${r.variant === 'division' ? 'division' : 'Einstein tracking'}` });
  const { overhead, pickupTime, scoreTime } = applyExtra({ ...r, extra: role?.extra ?? r.extra });
  robot.drive = { ...DEFAULT_DRIVETRAIN, mode: 'field', legOverhead: overhead, ...r.drive, module: r.drive.gearRatio ? null : DEFAULT_DRIVETRAIN.module };
  // Auto: whole pieces, with the fractional part carried as accuracy.
  const pieces = r.auto.pieces.filter((p) => p.count > 0.05);
  const whole = pieces.map((p) => Math.max(1, Math.ceil(p.count - 1e-6)));
  const expected = pieces.reduce((s, p) => s + p.count, 0);
  const slots = whole.reduce((s, n) => s + n, 0);
  robot.auto = {
    actionIds: r.auto.actions.map((n) => find(game.autoActions, n, 'auto action').id),
    accuracy: slots ? Math.round((1000 * expected) / slots) / 10 : 100,
    scores: pieces.map((p, i) => ({ id: uid('as'), targetId: find(game.targets, p.target, 'target').id, count: whole[i], sourceId: p.source ? sourceId(game, p.source) : null })),
  };
  robot.teleop.repeatPatterns = true;
  robot.teleop.priorities = [];
  const dropped = (l: RealLoopEntry) => (l.dropIf === 'partner-charges' && partnerCharges) || (l.dropIf === 'partner-feeds' && partnerFeeds);
  // A defender defends all teleop (one stint, until it leaves for endgame) instead of cycling.
  const defense = role?.defense;
  robot.teleop.patterns = defense
    ? [newPattern(game.pieceTypes[0]?.sources[0]?.id ?? '', { name: 'Defense', defense: { ...defense, duration: null } })]
    : loopOf(r, useRole).filter((l) => !dropped(l)).map(
    (l): CyclePattern =>
      newPattern(sourceId(game, l.source), {
        name: l.passTo ? `Pass to ${l.passTo[1]}` : `${l.target} ×${l.cycles}`,
        targetId: l.passTo ? null : find(game.targets, l.target, 'target').id,
        ...(l.passTo ? { passToSourceId: sourceId(game, l.passTo) } : {}),
        ...(l.from ? { scoreFrom: 'custom' as const, scoreFromPos: l.from, scoreArrive: 'through' as const } : {}),
        maxCycles: l.cycles,
        ...(l.when && game.boosts[0] ? { when: { kind: l.when, refId: game.boosts[0].id } } : {}),
        piecesPerCycle: r.teleop.piecesPerCycle,
        partialLoads: r.teleop.partialLoads,
        pickupTime,
        scoreTime,
        pickupAccuracy: 100,
        scoreAccuracy: Math.round(r.teleop.accuracy * 1000) / 10,
      }),
  );
  const eg = r.endgame;
  if (eg) {
    const el = find(game.endgameElements, eg.element, 'endgame element');
    robot.endgame = {
      ...robot.endgame,
      elementId: el.id,
      levelId: find(el.levels, eg.level, 'endgame level').id,
      executeTime: eg.executeTime,
      successRate: Math.round(eg.success * 1000) / 10,
      leaveAt: eg.leaveAt,
      piecesToBring: eg.piece ? 1 : 0,
      pieceSourceId: eg.piece ? sourceId(game, eg.piece.source) : null,
      pieceFetchTime: 1.5,
      pieceFetchAccuracy: 100,
      pieceScoreTime: 3,
      pieceScoreAccuracy: eg.piece ? Math.round(eg.piece.accuracy * 1000) / 10 : 100,
    };
  } else {
    robot.endgame = { ...robot.endgame, elementId: null, levelId: null };
  }
  return robot;
}

/** 2026: hub active windows for an alliance whose active shifts (1–4) are given. Auto + transition and endgame are always active. */
export function hubWindows2026(active: number[]) {
  const w = [{ start: 0, end: 30 }];
  for (const s of active) w.push({ start: 30 + 25 * (s - 1), end: 55 + 25 * (s - 1) });
  w.push({ start: 130, end: 160 });
  return w;
}
