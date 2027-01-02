import type {
  AppState,
  AutoAction,
  CyclePattern,
  EndgameElement,
  GameConfig,
  GamePieceType,
  PieceSource,
  RankingPointGoal,
  RobotStrategy,
  ScoringMethod,
  ScoringTarget,
  SetBonus,
  BoostWindow,
  ArriveKind,
  FieldConfig,
  Drivetrain,
  MatchSetup,
} from './types';
import { DEFAULT_DRIVETRAIN, x2Ratio } from './physics';
import { buildRealRobot, type RealVariant, type RealYearData } from './realRobots';
import real2023 from './data/real/2023.json';
import real2024 from './data/real/2024.json';
import real2025 from './data/real/2025.json';
import real2026 from './data/real/2026.json';

const REAL_DATA = { 2023: real2023, 2024: real2024, 2025: real2025, 2026: real2026 } as unknown as Record<2023 | 2024 | 2025 | 2026, RealYearData>;

let counter = 0;
export const uid = (prefix = 'id') => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export function newTarget(partial: Partial<ScoringTarget> = {}): ScoringTarget {
  return {
    id: uid('tgt'),
    name: 'New target',
    method: 'place',
    pieceTypeIds: [],
    autoPoints: 3,
    teleopPoints: 2,
    capacity: 9,
    scoreTimeAdjust: 0,
    fillPenalty: 0,
    ...partial,
  };
}

export function newSource(name = 'Source', supply: number | null = null): PieceSource {
  return { id: uid('src'), name, supply };
}

/** sources: [name, supply][]; defaults to one unlimited source. */
export function newPieceType(name = 'Game piece', sources: [string, number | null][] = [['Field / feeder', null]]): GamePieceType {
  return { id: uid('pc'), name, sources: sources.map(([n, s]) => newSource(n, s)) };
}

const t = (
  name: string,
  method: ScoringMethod,
  pieces: GamePieceType | GamePieceType[],
  autoPoints: number,
  teleopPoints: number,
  capacity: number | null,
  extra: Partial<ScoringTarget> = {},
) =>
  newTarget({
    name,
    method,
    pieceTypeIds: (Array.isArray(pieces) ? pieces : [pieces]).map((p) => p.id),
    autoPoints,
    teleopPoints,
    capacity,
    ...extra,
  });

export function newEndgame(
  name = 'New endgame',
  levels: [string, number][] = [['Level 1', 4]],
  piece?: { points: number; type: GamePieceType | null },
): EndgameElement {
  return {
    id: uid('eg'),
    name,
    levels: levels.map(([n, p]) => ({ id: uid('lvl'), name: n, points: p })),
    acceptsPiece: piece != null,
    piecePoints: piece?.points ?? 0,
    pieceTypeId: piece?.type?.id ?? null,
  };
}

export const DEFAULT_FIELD: FieldConfig = { length: 16.54, width: 8.07 };

/** Put a source / target / endgame element on the field map (alliance-relative meters). */
function place<T extends { pos?: unknown; arrive?: ArriveKind }>(item: T, x: number, y: number, arrive: ArriveKind = 'stop'): T {
  item.pos = { x, y };
  item.arrive = arrive;
  return item;
}

/** Split a source into feeder stations that share its supply: [name, x, y, robots at once]. */
function stations(src: PieceSource, arrive: ArriveKind, list: [string, number, number, number][], throwDistance: number | null = null) {
  src.pos = null;
  src.stations = list.map(([name, x, y, lanes]) => ({ id: uid('st'), name, pos: { x, y }, arrive, lanes, throwDistance }));
  return src;
}

/** True if anything in the game has been placed on the field map. */
export function hasFieldSpots(game: GameConfig) {
  return (
    game.pieceTypes.some((p) => p.sources.some((s) => s.pos || s.stations?.some((st) => st.pos))) || game.targets.some((t) => t.pos) || game.endgameElements.some((e) => e.pos)
  );
}

export function newDrivetrain(game: GameConfig, partial: Partial<Drivetrain> = {}): Drivetrain {
  return { ...DEFAULT_DRIVETRAIN, mode: hasFieldSpots(game) ? 'field' : 'manual', ...partial };
}

const action = (name: string, points: number): AutoAction => ({ id: uid('act'), name, points });

export function newPattern(sourceId: string, partial: Partial<CyclePattern> = {}): CyclePattern {
  return {
    id: uid('pat'),
    name: 'Cycle',
    sourceId,
    piecesPerCycle: 1,
    driveToPickup: 4,
    pickupTime: 2,
    driveToScore: 4,
    scoreTime: 2,
    pickupAccuracy: 95,
    scoreAccuracy: 90,
    maxCycles: null,
    ...partial,
  };
}

export function newRobot(game: GameConfig, colorSlot: number, partial: Partial<RobotStrategy> = {}): RobotStrategy {
  const firstEg = game.endgameElements[0];
  const firstSource = game.pieceTypes[0]?.sources[0]?.id ?? '';
  return {
    id: uid('bot'),
    name: `Robot ${colorSlot + 1}`,
    colorSlot,
    visible: true,
    drive: newDrivetrain(game),
    auto: {
      actionIds: game.autoActions.slice(0, 1).map((a) => a.id),
      scores: game.targets[0] ? [{ id: uid('as'), targetId: game.targets[0].id, count: 1, sourceId: null }] : [],
      accuracy: 90,
    },
    teleop: {
      patterns: [newPattern(firstSource)],
      cycleSlowdown: 0,
      capacityShare: 100,
      priorities: game.targets.map((tg) => ({ id: uid('pr'), targetId: tg.id, maxCount: null })),
    },
    endgame: {
      elementId: firstEg?.id ?? null,
      levelId: firstEg?.levels[firstEg.levels.length - 1]?.id ?? null,
      driveTime: 4,
      executeTime: 6,
      successRate: 85,
      leaveAt: null,
      piecesToBring: 0,
      pieceSourceId: null,
      pieceFetchTime: 6,
      pieceFetchAccuracy: 95,
      pieceScoreTime: 3,
      pieceScoreAccuracy: 90,
    },
    ...partial,
  };
}

const pieces = (name: string, targetIds: string[], min: number): RankingPointGoal => ({
  id: uid('rp'),
  name,
  conditions: [{ id: uid('rpc'), type: 'pieces', targetIds, bonusIds: [], min }],
});

// ---------- Presets ----------

interface Preset {
  key: string;
  label: string;
  make: () => GameConfig;
  /** Optional preset-specific example robots; default is two generic contrasting robots. */
  robots?: (game: GameConfig) => RobotStrategy[];
  /** Optional Match-tab lineup for the robots above. */
  match?: (robots: RobotStrategy[]) => MatchSetup;
}

function blank(): GameConfig {
  const gp = newPieceType('Game piece');
  place(gp.sources[0], 15.6, 7.2, 'wall');
  const hi = place(t('High goal', 'place', gp, 6, 5, 9), 1.6, 4.0);
  const lo = place(t('Low goal', 'place', gp, 3, 2, null), 1.6, 4.0, 'wall');
  return {
    name: 'Unknown game',
    field: { ...DEFAULT_FIELD },
    autoLength: 15,
    teleopLength: 135,
    endgameLength: 20,
    endgameRestricted: false,
    pieceTypes: [gp],
    targets: [hi, lo],
    setBonuses: [],
    boosts: [],
    maxPiecesHeld: null,
    endgameElements: [place(newEndgame('Climb', [['Park', 2], ['Low', 6], ['High', 12]]), 4.5, 4.0)],
    autoActions: [action('Leave', 3)],
    rankingPoints: [pieces('Scoring RP', [hi.id, lo.id], 20)],
  };
}

export function newSetBonus(name: string, parts: [ScoringTarget, number][], points: number): SetBonus {
  return { id: uid('set'), name, parts: parts.map(([tg, count]) => ({ targetId: tg.id, count })), points };
}

/**
 * 2023 field (WPILib blue-origin coordinates, from the official drawings; verify before relying on them).
 * Field 16.54 × 8.02 m. Grid along your wall, robots score at x ≈ 1.85; node columns y = 0.51 … 4.98 (0.56 m apart),
 * cube columns at y = 1.07 / 2.75 / 4.42. Charge station center ≈ (3.89, 2.75). Staging marks at x = 7.07,
 * y = 0.92 / 2.14 / 3.36 / 4.58 (cones outside, cubes inside). Loading zone at the far end on the high-y side:
 * double substation face at x ≈ 16.18, y ≈ 6.75; single substation in the side wall at x ≈ 14.22.
 */
function chargedUp2023(): GameConfig {
  const cone = newPieceType('Cone', [
    ['Double substation', null],
    ['Single substation', null],
    ['Staged – bump side', 1],
    ['Staged – loading side', 1],
  ]);
  const cube = newPieceType('Cube', [
    ['Double substation', null],
    ['Single substation', null],
    ['Staged – bump side', 1],
    ['Staged – loading side', 1],
  ]);
  for (const pt of [cone, cube]) {
    place(pt.sources[0], 15.73, 6.75, 'wall'); // bumpers against the double substation shelf
    place(pt.sources[1], 14.22, 7.55, 'wall'); // side-wall chute
  }
  place(cone.sources[2], 7.07, 0.92, 'through');
  place(cube.sources[2], 7.07, 2.14, 'through');
  place(cube.sources[3], 7.07, 3.36, 'through');
  place(cone.sources[3], 7.07, 4.58, 'through');
  // Per alliance: 3 grids × (top: 2 cone + 1 cube nodes, mid: same, hybrid: 3 any) = 6/3, 6/3, 9.
  const fp = { fillPenalty: 0.05 };
  const topCone = t('Top – cone nodes', 'place', cone, 6, 5, 6, { ...fp, scoreTimeAdjust: 1.5 });
  const topCube = t('Top – cube nodes', 'place', cube, 6, 5, 3, { ...fp, scoreTimeAdjust: 0.5 });
  const midCone = t('Mid – cone nodes', 'place', cone, 4, 3, 6, { ...fp, scoreTimeAdjust: 0.75 });
  const midCube = t('Mid – cube nodes', 'place', cube, 4, 3, 3, fp);
  const hybrid = t('Hybrid nodes', 'place', [cone, cube], 3, 2, 9, fp);
  // Substation cyclers score on the loading-side grid (shortest trip); fill penalty covers moving to farther nodes.
  for (const tg of [topCube, midCube, hybrid]) place(tg, 1.85, 4.42); // cube column
  for (const tg of [topCone, midCone]) place(tg, 1.85, 3.87); // nearest cone column
  const links = [
    newSetBonus('Top row link', [
      [topCone, 2],
      [topCube, 1],
    ], 5),
    newSetBonus('Mid row link', [
      [midCone, 2],
      [midCube, 1],
    ], 5),
    newSetBonus('Hybrid row link', [[hybrid, 3]], 5),
  ];
  const charge = place(newEndgame('Charge station', [['Park', 2], ['Docked', 6], ['Engaged', 10]]), 3.89, 2.75);
  return {
    name: '2023-style (cone/cube grid, links)',
    field: { length: 16.54, width: 8.02, symmetry: 'mirror' },
    autoLength: 15,
    teleopLength: 135,
    endgameLength: 30,
    endgameRestricted: false,
    pieceTypes: [cone, cube],
    targets: [topCone, topCube, midCone, midCube, hybrid],
    setBonuses: links,
    boosts: [],
    maxPiecesHeld: 1,
    endgameElements: [charge],
    autoActions: [action('Mobility', 3), action('Auto docked', 8), action('Auto engaged', 12)],
    rankingPoints: [
      {
        id: uid('rp'),
        name: 'Sustainability (5 links)',
        conditions: [{ id: uid('rpc'), type: 'sets', targetIds: [], bonusIds: links.map((b) => b.id), min: 5 }],
      },
      { id: uid('rp'), name: 'Activation (26 charge station pts)', conditions: [{ id: uid('rpc'), type: 'endgamePoints', targetIds: [], bonusIds: [], min: 26 }] },
    ],
  };
}

function robots2023(game: GameConfig): RobotStrategy[] {
  const [coneT, cubeT] = game.pieceTypes;
  const [cone] = coneT.sources.map((x) => x.id);
  const [cube, , cubeStagedBump, cubeStagedLoad] = cubeT.sources.map((x) => x.id);
  const [topCone, topCube, midCone, midCube, hybrid] = game.targets;
  const [mobility, , engaged] = game.autoActions;
  const charge = game.endgameElements[0];
  const prios = (...tg: ScoringTarget[]) => tg.map((x) => ({ id: uid('pr'), targetId: x.id, maxCount: null }));
  const engage = (r: RobotStrategy, executeTime: number, successRate: number) => {
    r.endgame = { ...r.endgame, elementId: charge.id, levelId: charge.levels[2].id, driveTime: 4, executeTime, successRate };
  };
  const as = (targetId: string, sourceId: string | null) => ({ id: uid('as'), targetId, count: 1, sourceId });

  // 2-piece + engage: preloaded cone, then the loading-side staged cube.
  const both = newRobot(game, 0, { name: 'Cone + cube, top & mid rows' });
  both.auto = { actionIds: [mobility.id, engaged.id], accuracy: 90, scores: [as(topCone.id, null), as(topCube.id, cubeStagedLoad)] };
  both.teleop.patterns = [
    newPattern(cube, { name: 'Cubes', piecesPerCycle: 1, driveToPickup: 4, pickupTime: 1, driveToScore: 4, scoreTime: 1, pickupAccuracy: 95, scoreAccuracy: 95, maxCycles: 6 }),
    newPattern(cone, { name: 'Cones', piecesPerCycle: 1, driveToPickup: 4.5, pickupTime: 2, driveToScore: 4.5, scoreTime: 2, pickupAccuracy: 90, scoreAccuracy: 90 }),
  ];
  both.teleop.priorities = prios(topCube, topCone, midCube, midCone, hybrid);
  engage(both, 6, 80);

  // Ground intake: 2-piece auto, then grabs the leftover bump-side staged cube on the move before running the substation.
  const cubesOnly = newRobot(game, 1, { name: 'Cube-only, ground intake' });
  cubesOnly.auto = { actionIds: [mobility.id, engaged.id], accuracy: 95, scores: [as(topCube.id, null), as(topCube.id, cubeStagedLoad)] };
  cubesOnly.teleop.patterns = [
    newPattern(cubeStagedBump, { name: 'Leftover staged cube', piecesPerCycle: 1, driveToPickup: 4, pickupTime: 0.5, driveToScore: 4, scoreTime: 1, pickupAccuracy: 95, scoreAccuracy: 98 }),
    newPattern(cube, { name: 'Cubes from double substation', piecesPerCycle: 1, driveToPickup: 4, pickupTime: 1, driveToScore: 4, scoreTime: 1, pickupAccuracy: 98, scoreAccuracy: 98 }),
  ];
  cubesOnly.teleop.priorities = prios(topCube, midCube, hybrid);
  engage(cubesOnly, 5, 90);

  const conesOnly = newRobot(game, 2, { name: 'Cone-only placer' });
  conesOnly.auto = { actionIds: [mobility.id], accuracy: 85, scores: [as(topCone.id, null)] };
  conesOnly.teleop.patterns = [
    newPattern(cone, { name: 'Cones', piecesPerCycle: 1, driveToPickup: 5, pickupTime: 2.5, driveToScore: 5, scoreTime: 3, pickupAccuracy: 90, scoreAccuracy: 85 }),
  ];
  conesOnly.teleop.priorities = prios(topCone, midCone, hybrid);
  engage(conesOnly, 8, 70);
  return [both, cubesOnly, conesOnly];
}

function crescendo2024(): GameConfig {
  const note = newPieceType('Note', [
    ['Source (human player)', null],
    ['Wing (staged + passed)', 3],
    ['Centerline', 5],
  ]);
  const [hp, wingSrc, center] = note.sources;
  place(hp, 15.6, 0.8, 'wall'); // source is at the far end
  place(wingSrc, 2.9, 5.55, 'through'); // ground intake on the move
  place(center, 8.27, 4.1, 'through');
  const speaker = place(t('Speaker', 'shoot', note, 5, 2, null), 1.4, 5.55, 'wall'); // against the subwoofer
  const amp = place(t('Amp', 'place', note, 2, 1, null), 1.84, 7.7, 'wall');
  const amplify: BoostWindow = {
    id: uid('boost'),
    name: 'Amplified speaker',
    chargeTargetId: amp.id,
    chargeCount: 2,
    boostedTargetId: speaker.id,
    boostedPoints: 5,
    duration: 10,
    maxPieces: 4,
    // The human player presses amplify when a robot is lined up at the speaker, not the moment 2 notes are banked.
    trigger: 'staged',
  };
  return {
    name: '2024-style (speaker/amp, amplify, trap)',
    field: { length: 16.54, width: 8.21, symmetry: 'mirror' },
    autoLength: 15,
    teleopLength: 135,
    endgameLength: 20,
    endgameRestricted: false,
    pieceTypes: [note],
    targets: [speaker, amp],
    setBonuses: [],
    boosts: [amplify],
    maxPiecesHeld: 1,
    endgameElements: [
      place(newEndgame('Stage', [['Park', 1], ['Onstage', 3]]), 4.9, 4.1),
      place(newEndgame('Stage + trap', [['Onstage', 3]], { points: 5, type: note }), 4.9, 4.1),
    ],
    autoActions: [action('Leave', 2)],
    rankingPoints: [pieces('Melody (18 notes)', [speaker.id, amp.id], 18)],
  };
}

function robots2024(game: GameConfig): RobotStrategy[] {
  const [sourceHp, wing] = game.pieceTypes[0].sources;
  const amplify = game.boosts[0];
  const [speaker, amp] = game.targets;
  const [stage, trap] = game.endgameElements;
  const leave = game.autoActions[0];
  const auto4 = (): RobotStrategy['auto'] => ({
    actionIds: [leave.id],
    accuracy: 90,
    scores: [
      { id: uid('as'), targetId: speaker.id, count: 1, sourceId: null },
      { id: uid('as'), targetId: speaker.id, count: 3, sourceId: wing.id },
    ],
  });
  const fromSource = { driveToPickup: 5, pickupTime: 1, driveToScore: 5, pickupAccuracy: 98 };
  // Line up for a banked amplification; otherwise shoot unamplified.
  const speakerPair = (): CyclePattern[] => [
    newPattern(sourceHp.id, { ...fromSource, name: 'Source → speaker (amplified)', scoreTime: 1, scoreAccuracy: 90, targetId: speaker.id, when: { kind: 'boost-active', refId: amplify.id } }),
    newPattern(sourceHp.id, { ...fromSource, name: 'Source → speaker', scoreTime: 1, scoreAccuracy: 90, targetId: speaker.id, when: { kind: 'boost-inactive', refId: amplify.id } }),
  ];

  const a = newRobot(game, 0, { name: 'Speaker-only cycler' });
  a.auto = auto4();
  a.teleop.repeatPatterns = true;
  a.teleop.patterns = speakerPair();
  a.endgame = { ...a.endgame, elementId: stage.id, levelId: stage.levels[1].id, driveTime: 4, executeTime: 5, successRate: 90 };

  const b = newRobot(game, 1, { name: 'Amps 2, then speaker (loop)' });
  b.auto = auto4();
  b.teleop.repeatPatterns = true;
  b.teleop.patterns = [
    newPattern(sourceHp.id, {
      ...fromSource,
      name: 'Amp until amplified',
      driveToScore: 6,
      scoreTime: 1.5,
      scoreAccuracy: 95,
      targetId: amp.id,
      when: { kind: 'boost-inactive', refId: amplify.id },
    }),
    newPattern(sourceHp.id, { ...fromSource, name: 'Speaker (amplified)', scoreTime: 1, scoreAccuracy: 90, targetId: speaker.id, maxCycles: 3, when: { kind: 'boost-active', refId: amplify.id } }),
  ];
  b.endgame = { ...b.endgame, elementId: stage.id, levelId: stage.levels[1].id, driveTime: 4, executeTime: 5, successRate: 90 };

  const c = newRobot(game, 2, { name: 'Speaker + trap' });
  c.auto = auto4();
  c.teleop.repeatPatterns = true;
  c.teleop.patterns = speakerPair();
  c.endgame = {
    ...c.endgame,
    elementId: trap.id,
    levelId: trap.levels[0].id,
    driveTime: 4,
    executeTime: 6,
    successRate: 80,
    piecesToBring: 1,
    pieceSourceId: sourceHp.id,
    pieceFetchTime: 1.5,
    pieceFetchAccuracy: 98,
    pieceScoreTime: 4,
    pieceScoreAccuracy: 85,
  };
  const d = newRobot(game, 3, { name: 'Pass to wing, amp, dump amplified' });
  d.auto = auto4();
  d.teleop.repeatPatterns = true;
  d.teleop.patterns = [
    newPattern(sourceHp.id, {
      name: 'Pass notes to wing',
      passToSourceId: wing.id,
      // Lob from midfield on the way back instead of driving all the way home.
      scoreFrom: 'custom',
      scoreFromPos: { x: 10, y: 1.5 },
      scoreArrive: 'through',
      when: { kind: 'boost-inactive', refId: amplify.id },
      maxCycles: 3,
      driveToPickup: 2,
      pickupTime: 1,
      driveToScore: 2,
      scoreTime: 1,
      pickupAccuracy: 98,
      scoreAccuracy: 90,
    }),
    newPattern(sourceHp.id, {
      ...fromSource,
      name: 'Charge amp',
      targetId: amp.id,
      when: { kind: 'boost-inactive', refId: amplify.id },
      driveToScore: 6,
      scoreTime: 1.5,
      scoreAccuracy: 95,
    }),
    newPattern(wing.id, {
      name: 'Amplified: wing → speaker',
      targetId: speaker.id,
      when: { kind: 'boost-active', refId: amplify.id },
      driveToPickup: 1,
      pickupTime: 0.5,
      driveToScore: 1,
      scoreTime: 0.5,
      pickupAccuracy: 95,
      scoreAccuracy: 90,
    }),
  ];
  d.endgame = { ...d.endgame, elementId: stage.id, levelId: stage.levels[1].id, driveTime: 4, executeTime: 5, successRate: 90 };
  return [a, b, c, d];
}

/** Values from memory of the 2026 manual: verify before relying on them. */
function rebuilt2026(): GameConfig {
  const fuel = newPieceType('Fuel', [
    ['Neutral zone (recycled)', null],
    ['Alliance zone (depot + passed)', 24],
    ['Outpost (human player)', null],
  ]);
  place(fuel.sources[0], 8.27, 2.5, 'through');
  place(fuel.sources[1], 2.2, 2.0, 'through');
  place(fuel.sources[2], 0.4, 0.65, 'wall');
  // Hub shifts, assuming this alliance WON auto (its hub is inactive in shifts 1 and 3).
  // Auto 0–20, transition 20–30, shifts of 25s from 30–130, endgame 130–160.
  const hub = place(t('Hub', 'shoot', fuel, 1, 1, null, {
    activeWindows: [
      { start: 0, end: 30 },
      { start: 55, end: 80 },
      { start: 105, end: 160 },
    ],
    // The other alliance (lost auto): active in shifts 1 and 3. The blue side of a match uses these.
    opponentActiveWindows: [
      { start: 0, end: 55 },
      { start: 80, end: 105 },
      { start: 130, end: 160 },
    ],
  }), 2.8, 4.03);
  return {
    name: '2026-style (fuel, hub shifts, tower)',
    winRankingPoints: 3,
    field: { length: 16.54, width: 8.07, symmetry: 'rotational' },
    autoLength: 20,
    teleopLength: 140,
    endgameLength: 30,
    endgameRestricted: false,
    pieceTypes: [fuel],
    targets: [hub],
    setBonuses: [],
    boosts: [],
    maxPiecesHeld: null,
    endgameElements: [place(newEndgame('Tower', [['Level 1', 10], ['Level 2', 20], ['Level 3', 30]]), 1.1, 3.75)],
    autoActions: [action('Auto tower L1', 15)],
    rankingPoints: [
      pieces('Energized (100 fuel)', [hub.id], 100),
      pieces('Supercharged (360 fuel)', [hub.id], 360),
      { id: uid('rp'), name: 'Traversal (50 tower pts)', conditions: [{ id: uid('rpc'), type: 'endgamePoints', targetIds: [], bonusIds: [], min: 50 }] },
    ],
  };
}

function robots2026(game: GameConfig): RobotStrategy[] {
  const [neutral, allianceZone] = game.pieceTypes[0].sources;
  const depot = allianceZone;
  const [hub] = game.targets;
  const [tower] = game.endgameElements;
  const [autoClimb] = game.autoActions;

  const a = newRobot(game, 0, { name: 'Big hopper (40 fuel)' });
  a.auto = {
    actionIds: [],
    accuracy: 85,
    scores: [
      { id: uid('as'), targetId: hub.id, count: 8, sourceId: null },
      { id: uid('as'), targetId: hub.id, count: 24, sourceId: depot.id },
    ],
  };
  a.teleop.patterns = [
    newPattern(neutral.id, { partialLoads: true, name: 'Sweep neutral zone', piecesPerCycle: 40, driveToPickup: 3, pickupTime: 12, driveToScore: 3, scoreTime: 5, pickupAccuracy: 90, scoreAccuracy: 85 }),
  ];
  a.endgame = { ...a.endgame, elementId: tower.id, levelId: tower.levels[2].id, driveTime: 3, executeTime: 8, successRate: 75 };

  const b = newRobot(game, 1, { name: 'Small hopper (12 fuel), auto climb' });
  b.auto = { actionIds: [autoClimb.id], accuracy: 85, scores: [{ id: uid('as'), targetId: hub.id, count: 8, sourceId: null }] };
  b.teleop.patterns = [
    newPattern(neutral.id, { partialLoads: true, name: 'Quick grabs', piecesPerCycle: 12, driveToPickup: 2, pickupTime: 4, driveToScore: 2, scoreTime: 2, pickupAccuracy: 90, scoreAccuracy: 85 }),
  ];
  b.endgame = { ...b.endgame, elementId: tower.id, levelId: tower.levels[0].id, driveTime: 3, executeTime: 3, successRate: 95 };

  // Uses inactive shifts to pass fuel back to the alliance zone, then has short cycles when the hub is active.
  const c = newRobot(game, 2, { name: 'Passes fuel home when hub inactive' });
  c.auto = structuredClone(a.auto);
  c.auto.scores = c.auto.scores.map((x) => ({ ...x, id: uid('as') }));
  const active = { kind: 'target-active' as const, refId: hub.id };
  c.teleop.repeatPatterns = true;
  c.teleop.patterns = [
    newPattern(allianceZone.id, { partialLoads: true, name: 'Score from alliance zone', when: active, piecesPerCycle: 40, driveToPickup: 1, pickupTime: 6, driveToScore: 1, scoreTime: 5, pickupAccuracy: 95, scoreAccuracy: 85 }),
    newPattern(neutral.id, { partialLoads: true, name: 'Score from neutral zone', when: active, piecesPerCycle: 40, driveToPickup: 3, pickupTime: 12, driveToScore: 3, scoreTime: 5, pickupAccuracy: 90, scoreAccuracy: 85 }),
    newPattern(neutral.id, {
      name: 'Pass to alliance zone',
      partialLoads: true,
      scoreFrom: 'pickup', // shoots it home from the neutral zone
      passToSourceId: allianceZone.id,
      when: { kind: 'target-inactive', refId: hub.id },
      piecesPerCycle: 40,
      driveToPickup: 2,
      pickupTime: 10,
      driveToScore: 1,
      scoreTime: 4,
      pickupAccuracy: 90,
      scoreAccuracy: 90,
    }),
  ];
  c.endgame = structuredClone(a.endgame);
  return [a, b, c];
}

function reefscape2025(): GameConfig {
  const coral = newPieceType('Coral', [
    ['Coral station', null],
    ['Staged marks', 3],
  ]);
  const algae = newPieceType('Algae', [
    ['Reef', 6],
    ['Ground (staged marks)', 3],
  ]);
  coral.maxHeld = 1;
  algae.maxHeld = 1;
  // Two double-wide coral stations in the corners of your wall, sharing the human player's coral.
  // Coral rolls out of the chute onto the floor (up to ~1.5 m), where ground intakes grab it without tying up the station.
  stations(
    coral.sources[0],
    'wall',
    [
      ['Left', 1.2, 7.0, 2],
      ['Right', 1.2, 1.05, 2],
    ],
    1.5,
  );
  place(coral.sources[1], 1.3, 4.03, 'through');
  place(algae.sources[0], 3.3, 4.03);
  place(algae.sources[1], 1.3, 4.03, 'through');
  const l4 = t('Coral L4', 'place', coral, 7, 5, 12, { scoreTimeAdjust: 1 });
  const l3 = t('Coral L3', 'place', coral, 6, 4, 12, { scoreTimeAdjust: 0.5 });
  const l2 = t('Coral L2', 'place', coral, 4, 3, 12);
  const l1 = t('Coral L1 (trough)', 'place', coral, 3, 2, null);
  const net = t('Algae – net (barge)', 'shoot', algae, 4, 4, null);
  // Processor algae goes to the other alliance's human player, who can throw it into their net for 4.
  const processor = place(t('Algae – processor', 'place', algae, 6, 6, null, { opponentPoints: 4 }), 6.0, 0.6, 'wall');
  for (const tg of [l4, l3, l2, l1]) place(tg, 3.3, 4.03);
  place(net, 7.6, 6.2);
  const coralRp: RankingPointGoal = {
    id: uid('rp'),
    name: 'Coral RP (5 on each level)',
    conditions: [l1, l2, l3, l4].map((x) => ({ id: uid('rpc'), type: 'pieces' as const, targetIds: [x.id], bonusIds: [], min: 5 })),
  };
  return {
    name: '2025-style (reef, 1 coral + 1 algae held)',
    winRankingPoints: 3,
    field: { length: 17.55, width: 8.05, symmetry: 'rotational' },
    autoLength: 15,
    teleopLength: 135,
    endgameLength: 20,
    endgameRestricted: false,
    pieceTypes: [coral, algae],
    targets: [l4, l3, l2, l1, net, processor],
    setBonuses: [],
    boosts: [],
    maxPiecesHeld: null,
    endgameElements: [place(newEndgame('Barge', [['Park', 2], ['Shallow cage', 6], ['Deep cage', 12]]), 8.3, 6.2)],
    autoActions: [action('Leave', 3)],
    rankingPoints: [
      coralRp,
      { id: uid('rp'), name: 'Barge RP (14 pts)', conditions: [{ id: uid('rpc'), type: 'endgamePoints', targetIds: [], bonusIds: [], min: 14 }] },
    ],
  };
}

function robots2025(game: GameConfig): RobotStrategy[] {
  const [station, marks] = game.pieceTypes[0].sources;
  const [reef, groundAlgae] = game.pieceTypes[1].sources;
  const [l4, l3, l2, l1, net] = game.targets;
  const leave = game.autoActions[0];
  const barge = game.endgameElements[0];
  const [park, , deep] = barge.levels;
  const coralPrios = [l4, l3, l2, l1, net].map((x) => ({ id: uid('pr'), targetId: x.id, maxCount: null }));

  // Ground intake meets coral rolled / thrown out of the station on the floor, on the move.
  const coralGround: Partial<CyclePattern> = { pickupFromFloor: true, driveToPickup: 4.5, pickupTime: 1, driveToScore: 4.5, scoreTime: 1.5, pickupAccuracy: 95, scoreAccuracy: 92 };
  const coralFeeder: Partial<CyclePattern> = { driveToPickup: 4.5, pickupTime: 2.5, driveToScore: 4.5, scoreTime: 1.5, pickupAccuracy: 98, scoreAccuracy: 92 };
  const toNet = { targetId: net.id, scoreAccuracy: 85 };
  // Right after placing coral the robot is already at the reef, so grabbing that face's algae is quick.
  const algaeAfterCoral: Partial<CyclePattern> = { ...toNet, driveToPickup: 0.5, pickupTime: 1.5, driveToScore: 3.5, scoreTime: 1.5, pickupAccuracy: 95 };
  const algaeFromReef: Partial<CyclePattern> = { ...toNet, driveToPickup: 3, pickupTime: 1.5, driveToScore: 3.5, scoreTime: 1.5, pickupAccuracy: 95 };
  const algaeFromGround: Partial<CyclePattern> = { ...toNet, driveToPickup: 4, pickupTime: 1, driveToScore: 4, scoreTime: 1.5, pickupAccuracy: 90 };

  const autoScores = (...rows: [ScoringTarget, number, string | null][]) => rows.map(([tg, count, sourceId]) => ({ id: uid('as'), targetId: tg.id, count, sourceId }));
  const make = (slot: number, name: string, scores: RobotStrategy['auto']['scores'], patterns: CyclePattern[], loop: boolean, climb: 'deep' | 'park') => {
    const r = newRobot(game, slot, { name });
    r.auto = { actionIds: [leave.id], accuracy: 90, scores };
    r.teleop.patterns = patterns;
    r.teleop.repeatPatterns = loop;
    r.teleop.priorities = coralPrios.map((x) => ({ ...x, id: uid('pr') }));
    r.endgame =
      climb === 'deep'
        ? { ...r.endgame, elementId: barge.id, levelId: deep.id, driveTime: 4, executeTime: 7, successRate: 85 }
        : { ...r.endgame, elementId: barge.id, levelId: park.id, driveTime: 3, executeTime: 0.5, successRate: 98 };
    return r;
  };

  return [
    make(
      0,
      'Coral + algae, ground intake, deep climb',
      autoScores([l4, 1, null], [l4, 2, marks.id]),
      [
        newPattern(station.id, { ...coralGround, name: 'Coral off the floor at station', maxCycles: 2 }),
        newPattern(reef.id, { ...algaeAfterCoral, name: 'Algae off reef → net', maxCycles: 1 }),
        newPattern(groundAlgae.id, { ...algaeFromGround, name: 'Ground algae → net', maxCycles: 1 }),
      ],
      true,
      'deep',
    ),
    make(
      1,
      'Coral + algae, feeder only, deep climb',
      autoScores([l4, 1, null], [l4, 1, station.id]),
      [
        newPattern(station.id, { ...coralFeeder, name: 'Coral from station', maxCycles: 2 }),
        newPattern(reef.id, { ...algaeAfterCoral, name: 'Algae off reef → net', maxCycles: 1 }),
      ],
      true,
      'deep',
    ),
    make(
      2,
      'Algae only, ground intake',
      autoScores([net, 1, reef.id], [net, 2, groundAlgae.id]),
      [
        newPattern(reef.id, { ...algaeFromReef, name: 'Reef → net' }),
        newPattern(groundAlgae.id, { ...algaeFromGround, name: 'Ground → net' }),
      ],
      false,
      'park',
    ),
    make(3, 'Coral only, ground intake', autoScores([l4, 1, null], [l4, 2, marks.id]), [newPattern(station.id, { ...coralGround, name: 'Coral off the floor at station' })], false, 'park'),
    make(4, 'Algae only, reef → barge', autoScores([net, 1, reef.id]), [newPattern(reef.id, { ...algaeFromReef, name: 'Reef → net' })], false, 'park'),
    make(5, 'Coral only, feeder', autoScores([l4, 1, null], [l4, 1, station.id]), [newPattern(station.id, { ...coralFeeder, name: 'Coral from station' })], false, 'park'),
  ];
}

/**
 * 2019 (DESTINATION: DEEP SPACE), built only from the game manual and this repo's measured timings: no 2019 match data.
 * Positions come from the manual's dimensions and figures (4-4, 4-16, 4-21, 5-2). Both halves of the field are
 * symmetric about the midline, so each side has a loading station, a depot and a rocket.
 *
 * A bay needs a hatch panel to hold cargo. Cargo ship staging is the alliance's choice; this assumes null panels in the
 * 4 side bays nearest mid-field, and cargo in the other 4 (the 2 front bays always get cargo). A panel placed on one of
 * those 4 in the sandstorm also keeps its staged cargo (2 + 3 points); once teleop starts, cargo in open bays rolls out.
 * "Upper" = rocket levels 2 and 3. Half the rocket hatches face away from the loading station: +0.4 s on average.
 */
function deepSpace2019(): GameConfig {
  const panel = newPieceType('Hatch panel', [['Loading station', 21]]); // 24 less 3 preloads
  const cargo = newPieceType('Cargo', [
    ['Right depot (floor)', 6],
    ['Left depot (floor)', 6],
    ['Loading station', 12],
  ]);
  const loading: [string, number, number, number][] = [
    ['Right', 0.45, 0.75, 1],
    ['Left', 0.45, 7.48, 1],
  ];
  stations(panel.sources[0], 'wall', loading);
  place(cargo.sources[0], 1.5, 1.75);
  place(cargo.sources[1], 1.5, 6.48);
  stations(cargo.sources[2], 'wall', loading);
  const FAR_SIDE = 0.4; // driving around to the far face, averaged over both faces
  const LIFT = 0.6; // levels 2–3
  const rocket = (side: string, flip: (y: number) => number) => {
    const panelLow = place(t(`${side} rocket panel – low`, 'place', panel, 2, 2, 2, { scoreTimeAdjust: FAR_SIDE }), 4.9, flip(0.75));
    const panelUp = place(t(`${side} rocket panel – upper`, 'place', panel, 2, 2, 4, { scoreTimeAdjust: FAR_SIDE + LIFT }), 4.9, flip(0.75));
    const cargoLow = place(t(`${side} rocket cargo – low`, 'place', cargo, 3, 3, 2, { needs: { targetId: panelLow.id, open: 0 } }), 5.79, flip(1.2));
    const cargoUp = place(t(`${side} rocket cargo – upper`, 'place', cargo, 3, 3, 4, { scoreTimeAdjust: LIFT, needs: { targetId: panelUp.id, open: 0 } }), 5.79, flip(1.2));
    return [panelLow, panelUp, cargoLow, cargoUp];
  };
  const right = rocket('Right', (y) => y);
  const left = rocket('Left', (y) => 8.23 - y);
  const shipPanel = place(t('Cargo ship panel', 'place', panel, 5, 2, 4), 6.4, 2.95);
  // Capacity 8 less the 4 bays whose staged cargo may be kept is handled by `needs`: 4 null bays + teleop panels.
  const shipCargo = place(t('Cargo ship cargo', 'place', cargo, 3, 3, 8, { needs: { targetId: shipPanel.id, open: 4, teleopOnly: true } }), 7.13, 2.95);
  return {
    name: '2019-style (rockets, cargo ship, HAB climb)',
    winRankingPoints: 2,
    field: { length: 16.46, width: 8.23, symmetry: 'rotational' },
    autoLength: 15,
    teleopLength: 135,
    endgameLength: 30,
    endgameRestricted: false,
    pieceTypes: [panel, cargo],
    targets: [...right, ...left, shipPanel, shipCargo],
    setBonuses: [],
    boosts: [],
    maxPiecesHeld: 1,
    endgameElements: [place(newEndgame('HAB platform', [['Level 1', 3], ['Level 2', 6], ['Level 3', 12]]), 1.9, 4.11)],
    autoActions: [action('Leave HAB from level 1', 3), action('Leave HAB from level 2', 6)],
    rankingPoints: [
      {
        // The rule accepts either rocket; the example robots finish the right one.
        id: uid('rp'),
        name: 'Complete rocket (right)',
        conditions: right.map((x) => ({ id: uid('rpc'), type: 'pieces' as const, targetIds: [x.id], bonusIds: [], min: x.capacity! })),
      },
      { id: uid('rp'), name: 'HAB docking (15 pts)', conditions: [{ id: uid('rpc'), type: 'endgamePoints', targetIds: [], bonusIds: [], min: 15 }] },
    ],
  };
}

/**
 * Timings from docs/elite-action-timings.md, by analogy. Elite = medians; solid = about p75.
 *  - Panel pickup: hangs at a fixed height on a wall you drive into → between the 2023 shelf (0.5 s) and 2025 chute (1.3 s).
 *  - Panel placement: one precise placement (1.2 s); upper levels add LIFT, giving the 2025 multi-level 1.8 s.
 *  - Cargo: floor pickup in a corral 0.6 s, scoring like a fixed-spot shot or amp (1 s).
 *  - legOverhead 0.7 s (elite): at the default 0.1 s, 2025-length cycles come out ~1–1.5 s under the measured median. Solid 1.1 s.
 *  - Climb: high climb 5 s, arriving about 6 s before the end. Success: elite ~80% on level 3 (2024–2025 elite climbs
 *    reached 70–80% of matches), solid ~60%.
 *  - Accuracy: elite 100%, because the measured times already include re-aligns and re-grabs (real-robot sims with
 *    measured cycle times run low even at 100%). Solid: pickup × score ≈ 0.87 (non-elite robots turn ~80–85% of cycles
 *    into points at 2023pncmp).
 */
function robots2019(game: GameConfig): RobotStrategy[] {
  const [panelT, cargoT] = game.pieceTypes;
  const [panelSrc] = panelT.sources;
  const [depotRight, depotLeft, cargoStation] = cargoT.sources;
  const [rpl, rpu, rcl, rcu, lpl, lpu, lcl, lcu, shipPanel, shipCargo] = game.targets;
  const [leaveL1, leaveL2] = game.autoActions;
  const hab = game.endgameElements[0];

  const tiers = {
    elite: { overhead: 0.7, panelPick: 0.8, panelScore: 1.2, depotPick: 0.6, stationPick: 1, cargoScore: 1, pick: 100, score: 100, auto: 90 },
    solid: { overhead: 1.1, panelPick: 1.4, panelScore: 2, depotPick: 1, stationPick: 1.7, cargoScore: 1.8, pick: 97, score: 90, auto: 85 },
  };
  type Side = 'Right' | 'Left';
  const make = (slot: number, name: string, tier: keyof typeof tiers, side: Side, autoPanels: [ScoringTarget, number], habStart: AutoAction, level: 0 | 1 | 2, climb: [number, number, number], order: ScoringTarget[]) => {
    const k = tiers[tier];
    const station = (src: PieceSource) => src.stations?.find((s) => s.name === side)?.id ?? null;
    const depot = side === 'Right' ? depotRight : depotLeft;
    const r = newRobot(game, slot, { name });
    r.drive = newDrivetrain(game, { legOverhead: k.overhead });
    const [tg, count] = autoPanels;
    r.auto = {
      actionIds: [habStart.id],
      accuracy: k.auto,
      scores: [
        { id: uid('as'), targetId: tg.id, count: 1, sourceId: null },
        ...(count > 1 ? [{ id: uid('as'), targetId: tg.id, count: count - 1, sourceId: panelSrc.id }] : []),
      ],
    };
    r.teleop.repeatPatterns = true;
    r.teleop.priorities = order.map((x) => ({ id: uid('pr'), targetId: x.id, maxCount: null }));
    const [executeTime, successRate, leaveAt] = climb;
    r.endgame = { ...r.endgame, elementId: hab.id, levelId: hab.levels[level].id, driveTime: 3, executeTime, successRate, leaveAt };
    const panels = (partial: Partial<CyclePattern> = {}) =>
      newPattern(panelSrc.id, { name: 'Panel from loading station', stationId: station(panelSrc), driveToPickup: 2.5, pickupTime: k.panelPick, driveToScore: 2.5, scoreTime: k.panelScore, pickupAccuracy: k.pick, scoreAccuracy: k.score, ...partial });
    const cargo = (src: PieceSource, partial: Partial<CyclePattern> = {}) =>
      newPattern(src.id, {
        name: src === depot ? 'Cargo from depot' : 'Cargo from loading station',
        stationId: station(src),
        driveToPickup: 2.5,
        pickupTime: src === depot ? k.depotPick : k.stationPick,
        driveToScore: 2.5,
        scoreTime: k.cargoScore,
        pickupAccuracy: k.pick,
        scoreAccuracy: k.score,
        ...partial,
      });
    return { r, panels, cargo, depot };
  };
  /** The cargo ship bays on the left side, for robots working that side. */
  const leftShip = { scoreFrom: 'custom' as const, scoreFromPos: { x: 7.13, y: 8.23 - 2.95 } };

  // Panel, cargo, panel, cargo … up the right rocket, then the ship.
  const e1 = make(0, 'Elite: right rocket, L3 climb', 'elite', 'Right', [shipPanel, 2], leaveL2, 2, [5, 80, 9.5], [rpl, rpu, rcl, rcu, shipPanel, shipCargo, lpl, lpu, lcl, lcu]);
  // Alternates depot and station cargo, so the 6 depot balls on this side last.
  e1.r.teleop.patterns = [e1.panels({ maxCycles: 1 }), e1.cargo(e1.depot, { maxCycles: 1 }), e1.panels({ maxCycles: 1 }), e1.cargo(cargoStation, { maxCycles: 1 })];

  // Null-panel bays first (3 points a trip), then the left rocket.
  const e2 = make(1, 'Elite: cargo ship, left rocket, L2 climb', 'elite', 'Left', [shipPanel, 2], leaveL2, 1, [3, 95, 8], [lpl, lpu, lcl, lcu, shipPanel, rpl, rpu, rcl, rcu]);
  e2.r.teleop.patterns = [
    e2.cargo(e2.depot, { name: 'Depot → cargo ship', targetId: shipCargo.id, ...leftShip }),
    e2.panels({ maxCycles: 1 }),
    e2.cargo(e2.depot, { maxCycles: 1 }),
    e2.panels({ maxCycles: 1 }),
    e2.cargo(cargoStation, { maxCycles: 1 }),
  ];

  // No lift: rocket level 1 and the cargo ship only.
  const s1 = make(2, 'Solid: low only, panels + cargo, L2 climb', 'solid', 'Right', [shipPanel, 1], leaveL2, 1, [4, 85, 9.5], [rpl, rcl, shipPanel, shipCargo, lpl, lcl]);
  s1.r.teleop.patterns = [s1.panels({ maxCycles: 1 }), s1.cargo(s1.depot, { maxCycles: 1 }), s1.panels({ maxCycles: 1 }), s1.cargo(cargoStation, { maxCycles: 1 })];

  const s2 = make(3, 'Solid: all levels, left rocket, L3 climb', 'solid', 'Left', [shipPanel, 1], leaveL1, 2, [8, 60, 13], [lpl, lpu, lcl, lcu, shipPanel]);
  s2.r.teleop.patterns = [s2.panels({ maxCycles: 1 }), s2.cargo(s2.depot, { maxCycles: 1 }), s2.panels({ maxCycles: 1 }), s2.cargo(cargoStation, { maxCycles: 1 })];

  // Cargo only: fills null-panel bays, then whatever its partners have opened.
  const s3 = make(4, 'Solid: cargo only (needs partners’ panels), L1 return', 'solid', 'Right', [shipPanel, 1], leaveL1, 0, [1.5, 98, 7], [shipCargo, rcl, rcu, lcl, lcu]);
  s3.r.auto.scores = [{ id: uid('as'), targetId: shipCargo.id, count: 1, sourceId: null }]; // preloads cargo for a null bay
  s3.r.teleop.patterns = [s3.cargo(s3.depot), s3.cargo(cargoStation)];

  // Opens the right rocket, then contests the opponents' right rocket (their panel and cargo faces), clear of their
  // HAB zone and loading zone. Delay = C × L / (1 − L) with the opponents' ~8–10 s cycles and L ≈ 0.22 for defense at
  // the scoring spot (docs/elite-action-timings.md, Defense for a new game) ≈ 2.3–2.8 s.
  const s4 = make(5, 'Solid: panels, then defense, L1 return', 'solid', 'Right', [rpl, 1], leaveL1, 0, [1.5, 98, 9], [rpl, rpu, shipPanel]);
  s4.r.teleop.patterns = [
    s4.panels({ maxCycles: 3 }),
    newPattern(panelSrc.id, { name: 'Defend opponents’ rocket', defense: { pos: { x: 11.1, y: 7.2 }, radius: 1.5, delay: 2.5, duration: null } }),
  ];
  return [e1, e2, s1, s2, s3, s4].map((x) => x.r);
}

function rapidReact2022(): GameConfig {
  const cargo = newPieceType('Cargo', [['Field (recycled)', null]]);
  place(cargo.sources[0], 4.5, 2.0, 'through');
  const upper = place(t('Upper hub', 'shoot', cargo, 4, 2, null), 5.8, 4.1);
  const lower = place(t('Lower hub', 'shoot', cargo, 2, 1, null), 7.0, 4.1, 'wall');
  return {
    name: '2022-style (recycling shooter)',
    field: { length: 16.46, width: 8.23, symmetry: 'rotational' },
    autoLength: 15,
    teleopLength: 135,
    endgameLength: 30,
    endgameRestricted: false,
    pieceTypes: [cargo],
    targets: [upper, lower],
    setBonuses: [],
    boosts: [],
    maxPiecesHeld: null,
    endgameElements: [place(newEndgame('Hangar', [['Low', 4], ['Mid', 6], ['High', 10], ['Traversal', 15]]), 2.6, 6.8)],
    autoActions: [action('Taxi', 2)],
    rankingPoints: [
      pieces('Cargo bonus (20 cargo)', [upper.id, lower.id], 20),
      { id: uid('rp'), name: 'Hangar (16 pts)', conditions: [{ id: uid('rpc'), type: 'endgamePoints', targetIds: [], bonusIds: [], min: 16 }] },
    ],
  };
}

function ultimateAscent2013(): GameConfig {
  const white = newPieceType('White disc', [
    ['Feeder station', 45],
    ['Ground', 6],
  ]);
  const colored = newPieceType('Colored disc', [['Feeder station', 6]]);
  // One double-wide and one single-wide feeder station, all drawing from the same discs.
  const feeders: [string, number, number, number][] = [
    ['Double-wide', 0.5, 7.6, 2],
    ['Single-wide', 0.5, 0.6, 1],
  ];
  stations(white.sources[0], 'wall', feeders);
  place(white.sources[1], 8.2, 4.1, 'through');
  stations(colored.sources[0], 'wall', feeders);
  const both = [white, colored];
  const high = t('High goal', 'shoot', both, 6, 3, null, { scoreTimeAdjust: 0.3 });
  const mid = t('Middle goals', 'shoot', both, 4, 2, null);
  const low = t('Low goal', 'shoot', both, 2, 1, null);
  // Shooting spot: back of your pyramid, near the goals on the far wall.
  for (const tg of [high, mid, low]) place(tg, 12.6, 4.1);
  const levels: [string, number][] = [
    ['Level 1', 10],
    ['Level 2', 20],
    ['Level 3', 30],
  ];
  return {
    name: '2013-style (feeder + ground discs, pyramid)',
    field: { length: 16.46, width: 8.23 },
    autoLength: 15,
    teleopLength: 120,
    endgameLength: 30,
    endgameRestricted: false,
    pieceTypes: both,
    targets: [high, mid, low],
    setBonuses: [],
    boosts: [],
    maxPiecesHeld: null,
    endgameElements: [
      place(newEndgame('Pyramid climb', levels), 13.3, 4.1),
      place(newEndgame('Pyramid climb + goal', levels, { points: 5, type: colored }), 13.3, 4.1),
    ],
    autoActions: [],
    rankingPoints: [],
  };
}

function robots2013(game: GameConfig): RobotStrategy[] {
  const [white, colored] = game.pieceTypes;
  const [feeder, ground] = white.sources;
  const [high] = game.targets;
  const [climb, pyramidGoal] = game.endgameElements;

  const a = newRobot(game, 0, { name: 'Ground intake → feeder shooter' });
  a.auto = {
    actionIds: [],
    accuracy: 90,
    scores: [
      { id: uid('as'), targetId: high.id, count: 3, sourceId: null },
      { id: uid('as'), targetId: high.id, count: 2, sourceId: ground.id },
    ],
  };
  a.teleop.patterns = [
    newPattern(ground.id, { name: 'Ground pickup', piecesPerCycle: 2, driveToPickup: 3, pickupTime: 4, driveToScore: 3, scoreTime: 2, pickupAccuracy: 85, scoreAccuracy: 85 }),
    newPattern(feeder.id, { name: 'Feeder station', piecesPerCycle: 4, driveToPickup: 5, pickupTime: 3, driveToScore: 5, scoreTime: 2, pickupAccuracy: 98, scoreAccuracy: 85 }),
  ];
  a.endgame = { ...a.endgame, elementId: climb.id, levelId: climb.levels[0].id, driveTime: 3, executeTime: 5, successRate: 95 };

  const b = newRobot(game, 1, { name: 'Feeder shooter, L3 climb + 4 colored' });
  b.auto = { actionIds: [], accuracy: 90, scores: [{ id: uid('as'), targetId: high.id, count: 3, sourceId: null }] };
  b.teleop.patterns = [
    newPattern(feeder.id, { name: 'Feeder station', piecesPerCycle: 4, driveToPickup: 5, pickupTime: 3, driveToScore: 5, scoreTime: 2, pickupAccuracy: 98, scoreAccuracy: 85 }),
  ];
  b.endgame = {
    ...b.endgame,
    elementId: pyramidGoal.id,
    levelId: pyramidGoal.levels[2].id,
    driveTime: 3,
    executeTime: 20,
    successRate: 80,
    piecesToBring: 4,
    pieceSourceId: colored.sources[0].id,
    pieceFetchTime: 3,
    pieceFetchAccuracy: 98,
    pieceScoreTime: 4,
    pieceScoreAccuracy: 90,
  };
  const c = newRobot(game, 2, { name: 'Full-court shooter (feeder only)' });
  c.auto = { actionIds: [], accuracy: 90, scores: [{ id: uid('as'), targetId: high.id, count: 3, sourceId: null }] };
  // Parks at the feeder station and shoots the length of the field: almost no driving, lower accuracy.
  c.teleop.patterns = [
    newPattern(feeder.id, { name: 'Feed & shoot from feeder', scoreFrom: 'pickup', piecesPerCycle: 4, driveToPickup: 0, pickupTime: 4, driveToScore: 0, scoreTime: 3, pickupAccuracy: 98, scoreAccuracy: 70 }),
  ];
  c.endgame = { ...c.endgame, elementId: null, levelId: null };
  return [a, b, c];
}

/**
 * Einstein finals with real robots: both versions of each finalist (division = fitted to division component OPRs,
 * tracking = cycle times measured from Einstein video), with the Match tab set to the final, division version.
 * tools/real-robots/ builds the data and checks every Einstein match.
 */
function einsteinFinal(year: 2023 | 2024 | 2025 | 2026, make: () => GameConfig, label: string): Preset {
  const data = REAL_DATA[year];
  const final = data.matches.find((m) => /_f1m1$/.test(m.key)) ?? data.matches[0];
  const teams = [...final.red, ...final.blue];
  const name = (team: number, v: RealVariant) => `${team} · ${v === 'division' ? 'division' : 'Einstein tracking'}`;
  return {
    key: `${year}-einstein`,
    label: `${year} Einstein final — real robots (${label})`,
    make,
    robots: (game) =>
      (['division', 'tracking'] as const).flatMap((v) =>
        teams.map((team, i) => {
          const rec = (t: number) => {
            const r = data.recipes.find((x) => x.team === t && x.variant === v);
            if (!r) throw new Error(`Real robots: no ${v} recipe for ${t} in ${year}`);
            return r;
          };
          // Strategy can depend on the alliance (2024: speaker-only robots wait for a partner's amplification).
          const partners = (i < 3 ? final.red : final.blue).filter((t) => t !== team).map(rec);
          return buildRealRobot(game, rec(team), i + (v === 'tracking' ? 6 : 0), partners);
        }),
      ),
    match: (robots) => {
      const id = (team: number) => robots.find((r) => r.name === name(team, 'division'))?.id ?? null;
      return { red: final.red.map(id), blue: final.blue.map(id), traffic: true };
    },
  };
}

export const PRESETS: Preset[] = [
  { key: 'blank', label: 'Generic starting point', make: blank },
  { key: '2013', label: '2013-style — feeder/ground discs, pyramid goal', make: ultimateAscent2013, robots: robots2013 },
  {
    key: '2019',
    label: '2019-style — rockets, cargo ship, HAB (from the manual)',
    make: deepSpace2019,
    robots: robots2019,
    // Two elite robots + a defender against three solid playoff robots.
    match: (r) => ({ red: [r[0].id, r[1].id, r[5].id], blue: [r[2].id, r[3].id, r[4].id], traffic: true }),
  },
  { key: '2022', label: '2022-style — recycling shooter', make: rapidReact2022 },
  { key: '2023', label: '2023-style — cone/cube grid w/ links', make: chargedUp2023, robots: robots2023 },
  { key: '2024', label: '2024-style — speaker/amp, amplify, trap', make: crescendo2024, robots: robots2024 },
  { key: '2025', label: '2025-style — reef, coral + algae robots', make: reefscape2025, robots: robots2025 },
  { key: '2026', label: '2026-style — fuel, hub shifts (approx.)', make: rebuilt2026, robots: robots2026 },
  einsteinFinal(2023, chargedUp2023, '2 × 6 robots'),
  einsteinFinal(2024, crescendo2024, '2 × 6 robots'),
  einsteinFinal(2025, reefscape2025, '2 × 6 robots'),
  einsteinFinal(2026, rebuilt2026, '2 × 6 robots; one hub schedule for both sides'),
];

/** Builds a preset plus example robots. */
export function makeState(key = 'blank'): AppState {
  const preset = PRESETS.find((p) => p.key === key) ?? PRESETS[0];
  const game = preset.make();
  if (preset.robots) {
    const robots = preset.robots(game);
    return preset.match ? { game, robots, match: preset.match(robots) } : { game, robots };
  }
  const a = newRobot(game, 0, { name: 'Fast single-piece cycler' });
  const b = newRobot(game, 1, { name: 'Slow multi-piece hauler' });
  b.teleop.patterns = [{ ...b.teleop.patterns[0], piecesPerCycle: 3, driveToPickup: 6, pickupTime: 5, driveToScore: 6, scoreTime: 5 }];
  b.endgame = { ...b.endgame, levelId: game.endgameElements[0]?.levels[0]?.id ?? null, executeTime: 2, successRate: 98 };
  b.drive = newDrivetrain(game, { gearRatio: x2Ratio('X1', 10), module: { set: 'X1', pinion: 10 }, massLb: 150 });
  return { game, robots: [a, b] };
}

// ---------- Migration of older saved / exported state ----------

type Legacy = Record<string, unknown>;
const LEGACY_TELEOP_KEYS = new Set(['piecesPerCycle', 'driveToPickup', 'pickupTime', 'driveToScore', 'scoreTime', 'pickupAccuracy', 'scoreAccuracy']);

/** Upgrade saved/imported state from any older format. */
export function migrate(state: AppState): AppState {
  const g = state.game as GameConfig & Legacy;

  // Piece types: v1 had none; v2 had a single `supply` per type instead of sources.
  let pieceTypes: GamePieceType[] = ((g.pieceTypes as (GamePieceType & Legacy)[] | undefined) ?? []).map((p) => {
    const { supply, ...rest } = p;
    if (Array.isArray(p.sources) && p.sources.length) return rest as GamePieceType;
    return { ...rest, sources: [newSource('Field / feeder', (supply as number | null | undefined) ?? null)] } as GamePieceType;
  });
  if (pieceTypes.length === 0) pieceTypes = [newPieceType('Game piece')];
  const typeIds = new Set(pieceTypes.map((p) => p.id));
  const sourceIds = new Set(pieceTypes.flatMap((p) => p.sources.map((s) => s.id)));
  const firstSourceOf = (typeId: string | undefined) => (pieceTypes.find((p) => p.id === typeId) ?? pieceTypes[0]).sources[0].id;

  const setBonuses: SetBonus[] = Array.isArray(g.setBonuses) ? g.setBonuses : [];
  const targets = g.targets.map((tg) => {
    const { kind, pieceTypeId, bonusEvery, bonusPoints, ...rest } = tg as ScoringTarget & Legacy;
    if (!Array.isArray(g.setBonuses) && typeof bonusEvery === 'number' && bonusEvery > 0) {
      setBonuses.push({ id: uid('set'), name: `${rest.name} set`, parts: [{ targetId: rest.id, count: bonusEvery }], points: Number(bonusPoints) || 0 });
    }
    let ids = Array.isArray(rest.pieceTypeIds) ? rest.pieceTypeIds.filter((id) => typeIds.has(id)) : [];
    if (ids.length === 0) ids = [typeIds.has(pieceTypeId as string) ? (pieceTypeId as string) : pieceTypes[0].id];
    const method = rest.method ?? (typeof kind === 'string' && kind.startsWith('shoot') ? 'shoot' : 'place');
    return { ...rest, method, pieceTypeIds: ids } as ScoringTarget;
  });
  const targetType = new Map(targets.map((tg) => [tg.id, tg.pieceTypeIds[0]]));

  const endgameElements = g.endgameElements.map((e) => ({
    ...e,
    pieceTypeId: e.pieceTypeId && typeIds.has(e.pieceTypeId) ? e.pieceTypeId : e.acceptsPiece ? pieceTypes[0].id : null,
  }));

  const robots = state.robots.map((r) => {
    const tp = r.teleop as RobotStrategy['teleop'] & Legacy;
    const eg = r.endgame as RobotStrategy['endgame'] & Legacy;
    const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);

    let patterns = Array.isArray(tp.patterns) ? tp.patterns : null;
    if (!patterns) {
      const firstTarget = tp.priorities?.[0]?.targetId;
      patterns = [
        newPattern(firstSourceOf(targetType.get(firstTarget ?? '')), {
          piecesPerCycle: num(tp.piecesPerCycle, 1),
          driveToPickup: num(tp.driveToPickup, 4),
          pickupTime: num(tp.pickupTime, 2),
          driveToScore: num(tp.driveToScore, 4),
          scoreTime: num(tp.scoreTime, 2),
          pickupAccuracy: num(tp.pickupAccuracy, 95),
          scoreAccuracy: num(tp.scoreAccuracy, 90),
        }),
      ];
    }
    patterns = patterns.map((p) => (sourceIds.has(p.sourceId) ? p : { ...p, sourceId: pieceTypes[0].sources[0].id }));
    // "Plays defense instead" (robot-level) became a defense pattern: first in the list, defending until endgame.
    if (r.defense) patterns = [newPattern(pieceTypes[0].sources[0].id, { name: 'Defense', defense: { ...r.defense, duration: null } }), ...patterns];

    const { holdPiece, ...egRest } = eg;
    const endgame: RobotStrategy['endgame'] = {
      ...egRest,
      piecesToBring: eg.piecesToBring ?? (holdPiece ? 1 : 0),
      pieceSourceId: eg.pieceSourceId && sourceIds.has(eg.pieceSourceId) ? eg.pieceSourceId : null,
      pieceFetchTime: eg.pieceFetchTime ?? num(tp.driveToPickup, 4) + num(tp.pickupTime, 2),
      pieceFetchAccuracy: eg.pieceFetchAccuracy ?? num(tp.pickupAccuracy, 95),
      pieceScoreAccuracy: eg.pieceScoreAccuracy ?? num(tp.scoreAccuracy, 90),
    };

    return {
      ...r,
      ...(r.defense ? { defense: null } : {}),
      drive: r.drive ? { ...DEFAULT_DRIVETRAIN, ...r.drive } : { ...DEFAULT_DRIVETRAIN, mode: 'manual' as const },
      auto: {
        ...r.auto,
        scores: r.auto.scores.map((s) => ({ ...s, sourceId: s.sourceId && sourceIds.has(s.sourceId) ? s.sourceId : null })),
      },
      teleop: {
        // Keep every current field (repeatPatterns etc.); drop only the legacy single-cycle fields.
        ...Object.fromEntries(Object.entries(tp).filter(([k]) => !LEGACY_TELEOP_KEYS.has(k))),
        patterns,
        cycleSlowdown: tp.cycleSlowdown ?? 0,
        capacityShare: tp.capacityShare ?? 100,
        priorities: tp.priorities ?? [],
      } as RobotStrategy['teleop'],
      endgame,
    };
  });

  const rankingPoints = g.rankingPoints.map((rp) => ({ ...rp, conditions: rp.conditions.map((c) => ({ ...c, bonusIds: c.bonusIds ?? [] })) }));
  const boosts = Array.isArray(g.boosts) ? g.boosts : [];
  const maxPiecesHeld = g.maxPiecesHeld === undefined ? null : g.maxPiecesHeld;
  return { ...state, robots, game: { ...g, pieceTypes, targets, setBonuses, boosts, maxPiecesHeld, endgameElements, rankingPoints } };
}
