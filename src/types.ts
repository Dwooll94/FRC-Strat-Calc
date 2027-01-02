// ---------- Game configuration ----------

/** A spot on the field in meters, alliance-relative: x = distance from YOUR alliance wall, y = across the field. */
export interface FieldPoint {
  x: number;
  y: number;
}

/** How a robot finishes a drive leg at a location:
 *  'stop'    – slows down and stops precisely (reef face, grid node)
 *  'wall'    – drives into a wall that stops and aligns it (feeder/loading station)
 *  'through' – doesn't stop (ground pickup on the move, shooting on the move); speed carries into the next leg */
export type ArriveKind = 'stop' | 'wall' | 'through';

export interface FieldConfig {
  /** Wall to wall, meters (≈16.5). */
  length: number;
  /** Side to side, meters (≈8.1). */
  width: number;
  /** How the two alliances' halves relate (for putting opponents on your map): 'mirror' = reflected across
   *  the centre line (2023, 2024), 'rotational' = turned 180° about the field centre (2022, 2025, 2026). Default mirror. */
  symmetry?: 'mirror' | 'rotational';
}

/**
 * Two independent kinds of limit:
 *  - slot-limited: the target only has so many places to score (2023 grid, 2025 reef L2–L4) → ScoringTarget.capacity
 *  - piece-limited: only so many game pieces are available to the alliance (2013 feeder station) → PieceSource.supply
 * Unlimited / recycling games (2022, 2026) leave both blank.
 */

/**
 * One physical feeder station of a source. Stations of the same source share its supply
 * (2025: two coral stations; 2013: a double-wide and a single-wide feeder drawing from the same discs).
 */
export interface FeederStation {
  id: string;
  name: string;
  pos?: FieldPoint | null;
  arrive?: ArriveKind;
  /** Pieces can be thrown / roll out up to this many meters onto the floor. */
  throwDistance?: number | null;
  /** Robots it can serve at once (double-wide = 2). Default 1. */
  lanes?: number;
  /** Whether a robot grabbing a thrown-out piece off the floor still ties up a lane. Default false. */
  throwOccupies?: boolean;
}

/** Where pieces of a type come from: feeder station, ground/center line, etc. */
export interface PieceSource {
  id: string;
  name: string;
  /** Pieces available to one alliance from this source (auto + teleop). null = unlimited or recycled. */
  supply: number | null;
  /** Where robots pick these up (center of the zone for ground pieces). */
  pos?: FieldPoint | null;
  /** Feeder stations only: pieces can be thrown / roll out up to this many meters onto the floor (2025 coral station),
   *  so ground-intake robots can grab them short of the station. */
  throwDistance?: number | null;
  /** How robots usually arrive here. Default 'stop'. */
  arrive?: ArriveKind;
  /** Several stations sharing this source's supply. When set, their spots replace pos/arrive/throwDistance above. */
  stations?: FeederStation[];
}

export interface GamePieceType {
  id: string;
  name: string;
  sources: PieceSource[];
  /** Rule limit on how many of THIS piece a robot may hold at once (2025: 1 coral + 1 algae). null = no limit. */
  maxHeld?: number | null;
}

export type ScoringMethod = 'place' | 'shoot';

export interface ScoringTarget {
  id: string;
  name: string;
  method: ScoringMethod;
  /** Game piece types this target accepts. */
  pieceTypeIds: string[];
  autoPoints: number;
  teleopPoints: number;
  /** Slot limit: max pieces this target can hold for one alliance. null = unlimited. */
  capacity: number | null;
  /** Each piece here needs one already scored in another target (2019: cargo only stays in a bay with a hatch panel).
   *  null/undefined = no prerequisite. */
  needs?: TargetPrerequisite | null;
  /** Extra seconds added to the scoring step for each piece scored here (e.g. a high goal is slower). */
  scoreTimeAdjust: number;
  /** Extra seconds added to each cycle per piece already in this target (open slots get farther away as it fills — 2023). */
  fillPenalty: number;
  /** Points the OTHER alliance can expect per piece scored here (2025 processor → their human player's net shot = 4). */
  opponentPoints?: number;
  /** Match-time windows when scoring here counts (2026 hub shifts). null/empty = always active. */
  activeWindows?: { start: number; end: number }[] | null;
  /** The opposing alliance's active windows for the same target, when they differ (2026: the hub is active in
   *  alternate shifts). Used for "while the opponents' … is active" conditions and for the blue side of a match.
   *  null/undefined = the same as activeWindows. */
  opponentActiveWindows?: { start: number; end: number }[] | null;
  /** Where the robot goes to score (for shooters: the usual shooting spot). */
  pos?: FieldPoint | null;
  /** How robots usually arrive here. Default 'stop'. */
  arrive?: ArriveKind;
}

/** Slots that only open once a piece is scored in another target. */
export interface TargetPrerequisite {
  /** Every piece scored in this target opens one slot. */
  targetId: string;
  /** Slots already open at the start of the match (2019 null hatch panels). */
  open: number;
  /** Auto pieces in the other target don't open a slot (2019 cargo ship: those bays already hold staged cargo). */
  teleopOnly?: boolean;
}

/**
 * Timed boost (2024 amplification): scoring `chargeCount` teleop pieces into the charge target
 * activates a window of `duration` seconds where pieces scored into the boosted target are worth
 * `boostedPoints` each (up to `maxPieces` per window).
 */
export interface BoostWindow {
  id: string;
  name: string;
  chargeTargetId: string;
  chargeCount: number;
  boostedTargetId: string;
  boostedPoints: number;
  duration: number;
  maxPieces: number | null;
  /**
   * When a charged window opens. 'charged' (default): the moment it is charged. 'staged': it is banked until a robot
   * that lines up for it (has a "while boosted" pattern) reaches the boosted target with a piece, and opens as that
   * piece scores: a human player pressing the button (2024 amplify). Charging pauses while banked or open.
   */
  trigger?: 'charged' | 'staged';
}

/**
 * Set / grid bonus defined by a recipe: each completed set awards `points`.
 * Sets completed = min over parts of floor(pieces in target / count).
 * e.g. 2023 top-row link = 2 × top cone + 1 × top cube; hybrid link = 3 × hybrid; 2011 logo = triangle + circle + square.
 */
export interface SetBonus {
  id: string;
  name: string;
  parts: { targetId: string; count: number }[];
  points: number;
}

export interface EndgameLevel {
  id: string;
  name: string;
  points: number;
}

export interface EndgameElement {
  id: string;
  name: string;
  levels: EndgameLevel[];
  /** Climb + game piece (2013 pyramid goal, 2024 trap). */
  acceptsPiece: boolean;
  piecePoints: number;
  /** Which game piece the robot must bring (draws from its supply). */
  pieceTypeId: string | null;
  /** Where the robot goes to do it. */
  pos?: FieldPoint | null;
  /** How robots usually arrive here. Default 'stop'. */
  arrive?: ArriveKind;
}

export interface AutoAction {
  id: string;
  name: string;
  points: number;
}

export type RpConditionType = 'pieces' | 'sets' | 'totalPoints' | 'endgamePoints';

export interface RpCondition {
  id: string;
  type: RpConditionType;
  /** For 'pieces': count pieces scored across these targets (combined). */
  targetIds: string[];
  /** For 'sets': count completed sets across these set bonuses (combined). */
  bonusIds: string[];
  min: number;
}

export interface RankingPointGoal {
  id: string;
  name: string;
  /** All conditions must be met. */
  conditions: RpCondition[];
}

export interface GameConfig {
  name: string;
  autoLength: number;
  teleopLength: number;
  /** Endgame = the final N seconds OF teleop (not added on top). */
  endgameLength: number;
  /** If true, endgame elements can't be started until the endgame period begins. */
  endgameRestricted: boolean;
  pieceTypes: GamePieceType[];
  targets: ScoringTarget[];
  setBonuses: SetBonus[];
  boosts: BoostWindow[];
  /** Max game pieces a robot may hold at once (2024 = 1). null = no rule limit. */
  maxPiecesHeld: number | null;
  endgameElements: EndgameElement[];
  autoActions: AutoAction[];
  rankingPoints: RankingPointGoal[];
  /** Ranking points for winning a match (tie = half). Default 2; 3 from 2025 on. */
  winRankingPoints?: number;
  /** Field size for the map; positions live on sources, targets and endgame elements. */
  field?: FieldConfig;
}

// ---------- Robot strategy ----------

export interface AutoScore {
  id: string;
  targetId: string;
  count: number;
  /** Source the pieces come from (draws on its supply). null = preload / not drawn from any supply. */
  sourceId: string | null;
}

export type PatternWhenKind =
  | 'always'
  | 'target-active'
  | 'target-inactive'
  | 'opp-target-active'
  | 'opp-target-inactive'
  | 'boost-active'
  | 'boost-inactive';

/** When a pattern may run. refId = target id (target-*, opp-target-*: the opponents' copy of it) or boost id (boost-*). */
export interface PatternWhen {
  kind: PatternWhenKind;
  refId?: string;
}

/** One way a robot cycles: pull from one source, then score into targets — or pass the pieces into another source. */
export interface CyclePattern {
  id: string;
  name: string;
  sourceId: string;
  piecesPerCycle: number;
  driveToPickup: number;
  pickupTime: number;
  driveToScore: number;
  scoreTime: number;
  /** 0–100 */
  pickupAccuracy: number;
  /** 0–100 */
  scoreAccuracy: number;
  /** Switch to the next pattern after this many cycles. null = only switch when the source runs out or targets fill. */
  maxCycles: number | null;
  /** Score only into this target. null = use the robot's priority list. */
  targetId?: string | null;
  /** Pass mode: deliver pieces into this source (e.g. stockpile fuel in the alliance zone) instead of scoring. Uses scoreAccuracy as pass accuracy. */
  passToSourceId?: string | null;
  /** Only run while this holds; a cycle only starts if it finishes before the condition changes. */
  when?: PatternWhen;
  /** If a full load won't fit before the deadline (condition change / leaving for endgame), take a smaller one.
   *  Also scales pickup/score time with the pieces actually handled (density-based pickup, e.g. 2026 fuel). */
  partialLoads?: boolean;
  /** Field drive mode: where scoring/passing happens. 'target' = at the target's spot (default),
   *  'pickup' = right where it picked up (full-court shooter, passing from the neutral zone), 'custom' = scoreFromPos. */
  scoreFrom?: 'target' | 'pickup' | 'custom';
  scoreFromPos?: FieldPoint | null;
  /** Use only this station of a multi-station source. null = whichever is fastest (drive + waiting for a free spot). */
  stationId?: string | null;
  /** Grab the piece off the floor after it's thrown / rolled out of the station (needs a ground intake
   *  and a source with throwDistance). The pickup spot moves toward the robot by up to that distance. */
  pickupFromFloor?: boolean;
  /** Override how the robot arrives at the pickup / scoring spot. null/undefined = the location's default. */
  pickupArrive?: ArriveKind | null;
  scoreArrive?: ArriveKind | null;
  /** Defense pattern: instead of cycling, drive to a spot and defend there (field drive mode; slows opponents only
   *  in a Match). Source, target and timing fields are ignored. Each "cycle" is one stint. */
  defense?: PatternDefense | null;
}

/** A stint of defense from a cycle pattern. */
export interface PatternDefense extends Defense {
  /** Seconds to defend after arriving. null = until the pattern's condition ends or the robot leaves for endgame. */
  duration: number | null;
}

export interface TargetPriority {
  id: string;
  targetId: string;
  /** Stop scoring here after this many pieces (useful for RP goals). null = no cap. */
  maxCount: number | null;
}

export type X2Set = 'X1' | 'X2' | 'X3' | 'X4';

/**
 * Robot hardware: always a swerve with 4 × Kraken X60 drive motors (FOC) and 4" wheels.
 * Kept separate from strategy so robot designs can later be reused on alliances.
 */
export interface Drivetrain {
  /** 'field' = drive times from distances on the field map; 'manual' = typed-in drive seconds. */
  mode: 'field' | 'manual';
  /** Drive reduction, motor turns per wheel turn (e.g. 5.89 = WCP X2 X3 set, 11T pinion). */
  gearRatio: number;
  /** WCP Swerve X2 module gearing that produces gearRatio. null = custom ratio typed in. */
  module?: { set: X2Set; pinion: number } | null;
  /** Kraken X60 with Field Oriented Control (Phoenix Pro): more torque, slightly lower free speed. */
  foc?: boolean;
  /** Robot + bumpers + battery, lb. */
  massLb: number;
  /** Stator current limit per drive motor, A. */
  currentLimit: number;
  /** Supply (battery-side) current limit per drive motor, A. Caps power at speed. Default 60. */
  supplyLimit?: number;
  /** Wheel coefficient of friction (traction limit). */
  wheelCof: number;
  /** Real path length ÷ straight line (obstacles, curves). */
  pathFactor: number;
  /** Seconds added to every drive leg: lining up, traffic, driver reaction. */
  legOverhead: number;
  /** Very low and compact in its driving configuration: raises the speed and acceleration caps (less tipping). */
  lowProfile?: boolean;
}

/**
 * Defense: the robot guards a spot where the opponents already have traffic (2024: between a stage leg and their
 * source; 2026: their shooting area, or a trench or bump). Only acts in a full match (field drive mode).
 */
export interface Defense {
  /** Where it plays, in its own alliance's field frame. */
  pos: FieldPoint;
  /** Opposing legs passing within this many meters are slowed. */
  radius: number;
  /** Seconds added to each opposing cycle whose route passes through. */
  delay: number;
}

export interface RobotStrategy {
  id: string;
  name: string;
  colorSlot: number;
  visible: boolean;
  /** Missing on old saves = manual drive times. */
  drive?: Drivetrain;
  /** Old saves: plays defense all teleop. Migrated to a defense pattern (CyclePattern.defense); the sim still accepts it. */
  defense?: Defense | null;
  auto: {
    actionIds: string[];
    scores: AutoScore[];
    /** 0–100 */
    accuracy: number;
  };
  teleop: {
    /** Used in order: the robot moves to the next pattern when the current one can't continue. */
    patterns: CyclePattern[];
    /** After the last pattern, start again from the first (needs max cycles on patterns to alternate). */
    repeatPatterns?: boolean;
    /** Seconds added to each successive cycle (fatigue, defense, traffic). */
    cycleSlowdown: number;
    /** Share of each limited target's slots and each limited piece supply this robot can use, 0–100 (partners use the rest). */
    capacityShare: number;
    priorities: TargetPriority[];
  };
  endgame: {
    elementId: string | null;
    levelId: string | null;
    driveTime: number;
    executeTime: number;
    /** 0–100 */
    successRate: number;
    /** Seconds remaining when robot stops cycling and heads to endgame. null = just in time. */
    leaveAt: number | null;
    /** Game pieces to carry into an endgame element that accepts them (0 = none). Collected in one final pickup. */
    piecesToBring: number;
    /** Where the carried pieces come from. null = first source of the element's piece type. */
    pieceSourceId: string | null;
    /** Time for that final pickup (drive there + pick up all pieces). */
    pieceFetchTime: number;
    /** 0–100, chance each carried piece is picked up successfully. */
    pieceFetchAccuracy: number;
    /** Total time to score all carried pieces during endgame. */
    pieceScoreTime: number;
    /** 0–100, chance each carried piece scores. */
    pieceScoreAccuracy: number;
  };
}

/** Two alliances of up to 3 robots each, by robot id (the same design may appear more than once). */
export interface MatchSetup {
  red: (string | null)[];
  blue: (string | null)[];
  /** Robots slow each other down when their paths cross (field drive mode). Default on. */
  traffic?: boolean;
}

export interface AppState {
  game: GameConfig;
  robots: RobotStrategy[];
  match?: MatchSetup;
}
