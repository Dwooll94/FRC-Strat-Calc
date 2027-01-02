import { describe, expect, it } from 'vitest';
import { makeState as makeStateRaw, migrate, newPattern, newRobot as newRobotRaw } from './presets';
import { floorPickup, opponentEvents, opponentView, scoreAt, simulate, simulateAlliance, simulateMatch } from './sim';
import type { AppState, CyclePattern, GameConfig, RobotStrategy, X2Set } from './types';
import { DEFAULT_DRIVETRAIN, DRIVE_CAPS, bestRatio, driveStats, freeSpeedFps, motion, turnCarry, x2Ratio, type LegRec } from './physics';

// The mechanics tests below were written against typed-in drive seconds; field-mode tests use the raw helpers.
const manualDrive = (r: RobotStrategy): RobotStrategy => ({ ...r, drive: { ...r.drive!, mode: 'manual' } });
const makeState = (key: string): AppState => {
  const s = makeStateRaw(key);
  return { ...s, robots: s.robots.map(manualDrive) };
};
const newRobot = (game: GameConfig, slot: number, partial: Partial<RobotStrategy> = {}) => manualDrive(newRobotRaw(game, slot, partial));

const sourceId = (game: GameConfig, type = 0, src = 0) => game.pieceTypes[type].sources[src].id;
const perfect = (p: Partial<CyclePattern> = {}) => ({ pickupAccuracy: 100, scoreAccuracy: 100, ...p });
const setPattern = (r: RobotStrategy, game: GameConfig, p: Partial<CyclePattern>) => {
  r.teleop.patterns = [newPattern(sourceId(game), p)];
};

describe('simulate', () => {
  it('runs cycles that fit before endgame and awards endgame points', () => {
    const { game } = makeState('blank');
    const r = newRobot(game, 0);
    r.auto = { actionIds: [game.autoActions[0].id], scores: [], accuracy: 100 };
    setPattern(r, game, perfect({ piecesPerCycle: 1, driveToPickup: 5, pickupTime: 0, driveToScore: 5, scoreTime: 0 }));
    r.endgame = { ...r.endgame, driveTime: 5, executeTime: 5, successRate: 100, leaveAt: null };
    const res = simulate(game, r);
    // Teleop 15..150, leave at 140 => 12 cycles of 10s (15..135), 9 into high goal (slot limit) and 3 low.
    expect(res.cycles.length).toBe(12);
    expect(res.piecesByTarget[game.targets[0].id]).toBe(9);
    expect(res.breakdown.teleop).toBe(9 * 5 + 3 * 2);
    expect(res.breakdown.endgame).toBe(12);
    expect(res.breakdown.auto).toBe(3);
    expect(res.total).toBe(3 + 51 + 12);
    expect(scoreAt(res, 150)).toBe(res.total);
    expect(scoreAt(res, 15)).toBe(3);
  });

  it('applies accuracy as expected value and respects share of slot limits', () => {
    const { game } = makeState('blank');
    const r = newRobot(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    setPattern(r, game, { pickupAccuracy: 50, scoreAccuracy: 100, piecesPerCycle: 2 });
    r.teleop = { ...r.teleop, capacityShare: 50, priorities: [r.teleop.priorities[0]] };
    r.endgame = { ...r.endgame, elementId: null };
    const res = simulate(game, r);
    expect(res.piecesByTarget[game.targets[0].id]).toBeCloseTo(4.5);
    expect(res.warnings.some((w) => w.includes('idles'))).toBe(true);
  });

  it('reserves a pickup for a climb + game piece and reports RP', () => {
    const { game } = makeState('2024');
    const r = newRobot(game, 0);
    const trap = game.endgameElements[1];
    r.endgame = { ...r.endgame, elementId: trap.id, levelId: trap.levels[0].id, piecesToBring: 1, successRate: 100, pieceFetchAccuracy: 100, pieceScoreAccuracy: 100, pieceFetchTime: 6 };
    setPattern(r, game, perfect());
    const res = simulate(game, r);
    expect(res.endgame?.completed).toBe(true);
    expect(res.breakdown.endgame).toBe(3 + 5);
    expect(res.leaveTime - res.cycles[res.cycles.length - 1].end).toBeGreaterThanOrEqual(6 - 1e-9);
    expect(res.rp[0].achieved).toBe(false);
  });

  it('awards recipe set bonuses (2023 links need cone + cube + cone)', () => {
    const { game, robots } = makeState('2023');
    const [both, cubesOnly] = robots;
    for (const r of [both, cubesOnly]) {
      r.auto = { actionIds: [], scores: [], accuracy: 100 };
      r.teleop.patterns = r.teleop.patterns.map((p) => ({ ...p, pickupAccuracy: 100, scoreAccuracy: 100 }));
      r.endgame = { ...r.endgame, elementId: null };
    }
    const [topCone, topCube, midCone, midCube, hybrid] = game.targets;
    // Cube-only (fast enough to fill every cube-legal node): only hybrid rows can link.
    cubesOnly.teleop.patterns = cubesOnly.teleop.patterns.map((p) => ({ ...p, driveToPickup: 2, driveToScore: 2 }));
    const c = simulate(game, cubesOnly);
    expect(c.piecesByTarget[topCube.id]).toBe(3);
    expect(c.piecesByTarget[midCube.id]).toBe(3);
    expect(c.piecesByTarget[hybrid.id]).toBe(9);
    expect(c.piecesByTarget[topCone.id] ?? 0).toBe(0);
    expect(c.breakdown.bonus).toBe(3 * 5);
    expect(c.rp[0].achieved).toBe(false); // 3 links < 5
    expect(c.warnings.some((w) => w.includes('idles'))).toBe(true);
    // Both pieces: cubes first, then cones, so top-row links complete as cones arrive.
    const b = simulate(game, both);
    const links = Math.min(Math.floor((b.piecesByTarget[topCone.id] ?? 0) / 2), b.piecesByTarget[topCube.id] ?? 0)
      + Math.min(Math.floor((b.piecesByTarget[midCone.id] ?? 0) / 2), b.piecesByTarget[midCube.id] ?? 0)
      + Math.floor((b.piecesByTarget[hybrid.id] ?? 0) / 3);
    expect(links).toBeGreaterThanOrEqual(2);
    expect(b.breakdown.bonus).toBe(links * 5);
    expect(b.rp[0].achieved).toBe(links >= 5);
  });

  it('models a full-court shooter draining the feeder (2013)', () => {
    const { game, robots } = makeState('2013');
    const r = robots[2];
    const res = simulate(game, r);
    expect(res.patterns[0].stop).toBe('source-empty');
    expect(res.piecesUsed[sourceId(game)]).toBeCloseTo(45);
    expect(res.patterns[0].end!).toBeLessThan(125); // empties the feeder well before the match ends
    expect(res.warnings.some((w) => w.includes('idles'))).toBe(true);
  });

  it('stops when a source runs out, counting misses against it', () => {
    const { game } = makeState('2013');
    const r = newRobot(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    setPattern(r, game, { piecesPerCycle: 4, driveToPickup: 2, pickupTime: 1, driveToScore: 2, scoreTime: 1, pickupAccuracy: 100, scoreAccuracy: 50 });
    r.endgame = { ...r.endgame, elementId: null };
    const res = simulate(game, r);
    const feeder = sourceId(game);
    expect(res.piecesUsed[feeder]).toBeCloseTo(45);
    const scored = Object.values(res.piecesByTarget).reduce((a, b) => a + b, 0);
    expect(scored).toBeCloseTo(22.5);
    expect(res.patterns[0].stop).toBe('source-empty');
    expect(res.warnings.some((w) => w.includes('ran out'))).toBe(true);
  });

  it('applies the share of limits to supply', () => {
    const { game } = makeState('2013');
    const r = newRobot(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    setPattern(r, game, perfect({ driveToPickup: 1, driveToScore: 1, pickupTime: 0.5, scoreTime: 0.5 }));
    r.teleop.capacityShare = 50;
    r.endgame = { ...r.endgame, elementId: null };
    expect(simulate(game, r).piecesUsed[sourceId(game)]).toBeCloseTo(22.5);
  });

  it('switches from ground pickup to feeder when the ground is cleared', () => {
    const { game } = makeState('2013');
    const ground = sourceId(game, 0, 1);
    const feeder = sourceId(game, 0, 0);
    const r = newRobot(game, 0);
    // 2 ground discs used in auto, leaving 4 on the ground for teleop.
    r.auto = { actionIds: [], accuracy: 100, scores: [{ id: 'a', targetId: game.targets[0].id, count: 2, sourceId: ground }] };
    r.teleop.patterns = [
      newPattern(ground, perfect({ name: 'Ground', piecesPerCycle: 2, driveToPickup: 2, pickupTime: 2, driveToScore: 2, scoreTime: 2 })),
      newPattern(feeder, perfect({ name: 'Feeder', piecesPerCycle: 4, driveToPickup: 5, pickupTime: 3, driveToScore: 5, scoreTime: 2 })),
    ];
    r.endgame = { ...r.endgame, elementId: null };
    const res = simulate(game, r);
    expect(res.piecesUsed[ground]).toBeCloseTo(6);
    // High goal adds 0.3s scoring time per disc: ground cycle = 8 + 2×0.3, feeder cycle = 15 + 4×0.3.
    expect(res.patterns[0]).toMatchObject({ cycles: 2, stop: 'source-empty', start: 15 });
    expect(res.patterns[0].end).toBeCloseTo(15 + 2 * 8.6);
    expect(res.patterns[1].start).toBeCloseTo(32.2);
    expect(res.patterns[1].cycles).toBe(Math.floor((135 - 32.2) / 16.2));
  });

  it('a pattern only scores into targets that accept its piece, with an optional cycle cap', () => {
    const { game } = makeState('2025');
    const r = newRobot(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    r.teleop.patterns = [
      newPattern(sourceId(game, 1), perfect({ name: 'Algae', maxCycles: 2 })),
      newPattern(sourceId(game, 0), perfect({ name: 'Coral' })),
    ];
    r.endgame = { ...r.endgame, elementId: null };
    const res = simulate(game, r);
    const net = game.targets.find((t) => t.name.includes('net'))!;
    expect(res.piecesByTarget[net.id]).toBe(2);
    expect(res.patterns[0].stop).toBe('max-cycles');
    expect(res.patterns[1].cycles).toBeGreaterThan(0);
  });

  it('brings several pieces from a chosen source to a climb (2013 pyramid goal)', () => {
    const { game, robots } = makeState('2013');
    const r = robots[1]; // L3 climb + 4 colored discs
    r.endgame = { ...r.endgame, successRate: 100, pieceFetchAccuracy: 100, pieceScoreAccuracy: 75 };
    const res = simulate(game, r);
    expect(res.breakdown.endgame).toBe(30 + 4 * 0.75 * 5);
    expect(res.piecesUsed[sourceId(game, 1)]).toBeCloseTo(4);
  });

  it('brings only what is left when the source is short', () => {
    const { game } = makeState('2013');
    game.pieceTypes[1].sources[0].supply = 2;
    const r = newRobot(game, 0);
    const pyr = game.endgameElements[1];
    r.teleop.priorities = [];
    r.endgame = { ...r.endgame, elementId: pyr.id, levelId: pyr.levels[0].id, piecesToBring: 4, successRate: 100, pieceFetchAccuracy: 100, pieceScoreAccuracy: 100 };
    const res = simulate(game, r);
    expect(res.breakdown.endgame).toBe(10 + 2 * 5);
    expect(res.warnings.some((w) => w.includes('only 2.0'))).toBe(true);
  });

  it('auto pieces from a source use its supply; preloads do not', () => {
    const { game } = makeState('2013');
    const ground = sourceId(game, 0, 1);
    const r = newRobot(game, 0);
    r.auto = {
      actionIds: [],
      accuracy: 100,
      scores: [
        { id: 'a', targetId: game.targets[0].id, count: 3, sourceId: null },
        { id: 'b', targetId: game.targets[0].id, count: 8, sourceId: ground },
      ],
    };
    r.teleop.priorities = [];
    r.endgame = { ...r.endgame, elementId: null };
    const res = simulate(game, r);
    expect(res.piecesUsed[ground]).toBeCloseTo(6);
    expect(res.piecesByTarget[game.targets[0].id]).toBeCloseTo(9);
    expect(res.warnings.some((w) => w.includes('during auto'))).toBe(true);
  });
});

describe('migrate', () => {
  it('upgrades v1 state (target kinds, single teleop cycle, holdPiece)', () => {
    const v1 = {
      game: {
        name: 'old',
        autoLength: 15,
        teleopLength: 135,
        endgameLength: 20,
        endgameRestricted: false,
        targets: [{ id: 't1', name: 'Goal', kind: 'shoot-recycling', autoPoints: 4, teleopPoints: 2, capacity: null, scoreTimeAdjust: 0, fillPenalty: 0, bonusEvery: 3, bonusPoints: 5 }],
        endgameElements: [{ id: 'e1', name: 'Trap', levels: [{ id: 'l1', name: 'On', points: 3 }], acceptsPiece: true, piecePoints: 5 }],
        autoActions: [],
        rankingPoints: [],
      },
      robots: [
        {
          id: 'r1',
          name: 'Bot',
          colorSlot: 0,
          visible: true,
          auto: { actionIds: [], scores: [{ id: 's', targetId: 't1', count: 1 }], accuracy: 100 },
          teleop: {
            piecesPerCycle: 2, driveToPickup: 3, pickupTime: 1, driveToScore: 3, scoreTime: 1,
            pickupAccuracy: 90, scoreAccuracy: 80, cycleSlowdown: 0, capacityShare: 100,
            priorities: [{ id: 'p', targetId: 't1', maxCount: null }],
          },
          endgame: { elementId: 'e1', levelId: 'l1', driveTime: 3, executeTime: 3, successRate: 100, leaveAt: null, holdPiece: true, pieceScoreTime: 2 },
        },
      ],
    };
    const m = migrate(v1 as unknown as AppState);
    const g = m.game;
    expect(g.pieceTypes).toHaveLength(1);
    expect(g.pieceTypes[0].sources).toHaveLength(1);
    expect(g.targets[0]).toMatchObject({ method: 'shoot', pieceTypeIds: [g.pieceTypes[0].id] });
    expect('kind' in g.targets[0]).toBe(false);
    expect('bonusEvery' in g.targets[0]).toBe(false);
    expect(g.setBonuses).toEqual([expect.objectContaining({ parts: [{ targetId: 't1', count: 3 }], points: 5 })]);
    const r = m.robots[0];
    expect(r.teleop.patterns).toHaveLength(1);
    expect(r.teleop.patterns[0]).toMatchObject({ piecesPerCycle: 2, pickupAccuracy: 90, scoreAccuracy: 80, sourceId: g.pieceTypes[0].sources[0].id });
    expect(r.endgame).toMatchObject({ piecesToBring: 1, pieceFetchTime: 4, pieceFetchAccuracy: 90, pieceScoreAccuracy: 80 });
    expect(r.auto.scores[0].sourceId).toBeNull();
    expect(simulate(g, r).total).toBeGreaterThan(0);
  });

  it('upgrades v2 piece types (single supply) to sources', () => {
    const { game, robots } = makeState('blank');
    const v2 = JSON.parse(JSON.stringify({ game, robots }));
    v2.game.pieceTypes = [{ id: 'pc', name: 'Disc', supply: 30 }];
    v2.game.targets = v2.game.targets.map((t: Record<string, unknown>) => {
      const { pieceTypeIds: _ids, ...rest } = t;
      return { ...rest, pieceTypeId: 'pc' };
    });
    const m = migrate(v2 as AppState);
    expect(m.game.pieceTypes[0].sources[0].supply).toBe(30);
    expect(m.game.targets.every((t) => t.pieceTypeIds[0] === 'pc')).toBe(true);
    expect(m.robots[0].teleop.patterns[0].sourceId).toBe(m.game.pieceTypes[0].sources[0].id);
  });

  it('leaves current-format state unchanged in meaning', () => {
    const s = makeState('2013');
    const m = migrate(JSON.parse(JSON.stringify(s)));
    expect(simulate(m.game, m.robots[1]).total).toBeCloseTo(simulate(s.game, s.robots[1]).total);
  });
});

describe('2024/2026 mechanics', () => {
  it('caps pieces per cycle and carried pieces at the held limit', () => {
    const { game } = makeState('2024');
    const r = newRobot(game, 0);
    r.teleop.patterns = [newPattern(sourceId(game), perfect({ piecesPerCycle: 3 }))];
    const trap = game.endgameElements[1];
    r.endgame = { ...r.endgame, elementId: trap.id, levelId: trap.levels[0].id, piecesToBring: 2, successRate: 100, pieceFetchAccuracy: 100, pieceScoreAccuracy: 100 };
    const res = simulate(game, r);
    expect(res.cycles.every((c) => c.pieces <= 1 + 1e-9)).toBe(true);
    expect(res.breakdown.endgame).toBe(3 + 5);
    expect(res.warnings.filter((w) => w.includes('only allow holding'))).toHaveLength(2);
  });

  it('loops amp → speaker patterns and boosts speaker notes inside the window', () => {
    const { game } = makeState('2024');
    game.boosts[0] = { ...game.boosts[0], trigger: 'charged' }; // opens the moment it is charged
    const [speaker, amp] = game.targets;
    const src = sourceId(game);
    const r = newRobot(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    r.endgame = { ...r.endgame, elementId: null };
    r.teleop.repeatPatterns = true;
    // 4s cycles: 2 amp notes trigger a 10s window; the next 2 speaker notes land inside it (5 pts), the 3rd after it (2 pts).
    const quick = perfect({ piecesPerCycle: 1, driveToPickup: 2, pickupTime: 0, driveToScore: 2, scoreTime: 0 });
    r.teleop.patterns = [newPattern(src, { ...quick, targetId: amp.id, maxCycles: 2 }), newPattern(src, { ...quick, targetId: speaker.id, maxCycles: 3 })];
    const res = simulate(game, r);
    const loops = Math.floor(135 / 20); // 5 cycles × 4s per loop
    expect(res.boostWindows.length).toBe(loops + 1); // a partial final loop still reaches the 2nd amp note
    const firstLoopSpeaker = res.events.filter((e) => e.targetId === speaker.id && e.t <= 35 + 1e-9);
    expect(firstLoopSpeaker.map((e) => e.points)).toEqual([5, 5, 2]);
    expect(res.piecesByTarget[amp.id]).toBeGreaterThan(res.piecesByTarget[speaker.id] * 0.5);
  });

  it('staged amplify: banks until a robot lines up, then opens as it scores; partners join the window', () => {
    const { game } = makeState('2024');
    const [speaker, amp] = game.targets;
    const boost = game.boosts[0];
    expect(boost.trigger).toBe('staged');
    const src = sourceId(game);
    const quick = perfect({ piecesPerCycle: 1, driveToPickup: 2, pickupTime: 0, driveToScore: 2, scoreTime: 0 });
    const bare = (slot: number) => {
      const r = newRobot(game, slot);
      r.auto = { actionIds: [], scores: [], accuracy: 100 };
      r.endgame = { ...r.endgame, elementId: null };
      r.teleop.repeatPatterns = true;
      return r;
    };
    // An unconditioned speaker shooter never opens a banked window.
    const plain = bare(0);
    plain.teleop.patterns = [newPattern(src, { ...quick, targetId: amp.id, maxCycles: 2 }), newPattern(src, { ...quick, targetId: speaker.id, maxCycles: 3 })];
    const p = simulate(game, plain);
    expect(p.boostWindows).toHaveLength(0);
    expect(p.piecesByTarget[amp.id]).toBeGreaterThan(2); // extra amp notes still score, they just don't charge
    // Amp 2, then line up: the window opens as the robot's note scores.
    const amper = bare(0);
    amper.teleop.patterns = [
      newPattern(src, { ...quick, targetId: amp.id, maxCycles: 2, when: { kind: 'boost-inactive', refId: boost.id } }),
      newPattern(src, { ...quick, targetId: speaker.id, maxCycles: 4, when: { kind: 'boost-active', refId: boost.id } }),
    ];
    const a = simulate(game, amper);
    const w0 = a.boostWindows[0];
    expect(w0.start).toBeCloseTo(game.autoLength + 8 + 4);
    expect(a.events.filter((e) => e.targetId === speaker.id && e.t <= w0.end + 1e-9).every((e) => e.label.includes('(boosted)'))).toBe(true);
    // A partner that only shoots while amplified joins the window the amper opens (it never opens one itself).
    const shooter = bare(1);
    shooter.teleop.patterns = [newPattern(src, { ...quick, driveToPickup: 3, driveToScore: 3, targetId: speaker.id, when: { kind: 'boost-active', refId: boost.id } })];
    const al = simulateAlliance(game, [amper, shooter], { traffic: false });
    const boostedBy = (ri: number) => al.events.filter((e) => e.robot === ri && e.label.includes('(boosted)')).reduce((s, e) => s + (e.pieces ?? 0), 0);
    expect(boostedBy(1)).toBeGreaterThan(0);
    const all = al.events.filter((e) => e.targetId === speaker.id);
    expect(all.every((e) => e.label.includes('(boosted)'))).toBe(true);
  });

  it('waits for an inactive target to reopen before scoring (2026 hub shifts)', () => {
    const { game } = makeState('2026');
    const hub = game.targets[0];
    const r = newRobot(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    r.endgame = { ...r.endgame, elementId: null };
    r.teleop.patterns = [newPattern(sourceId(game), perfect({ piecesPerCycle: 10, driveToPickup: 5, pickupTime: 5, driveToScore: 5, scoreTime: 5 }))];
    const res = simulate(game, r);
    const inactive = (t: number) => (t > 30 && t < 55) || (t > 80 && t < 105);
    const hubEvents = res.events.filter((e) => e.targetId === hub.id);
    expect(hubEvents.length).toBeGreaterThan(0);
    // Scoring finishes 5s after the robot is allowed to start, so no event may land strictly inside an inactive stretch + 5s.
    expect(hubEvents.every((e) => !inactive(e.t - 5 + 1e-6))).toBe(true);
    expect(hubEvents.every((e) => e.points > 0)).toBe(true);
    expect(res.cycles.some((c) => c.end - c.start > 20 + 1e-9)).toBe(true); // a cycle that waited
  });

  it('2026 preset robots produce sensible totals', () => {
    const { game, robots } = makeState('2026');
    for (const r of robots) {
      const res = simulate(game, r);
      expect(res.total).toBeGreaterThan(50);
      expect(res.endgame?.completed).toBe(true);
    }
  });
});

describe('passing, conditions and partial loads', () => {
  it('2026: passes fuel home only while the hub is inactive, then scores it while active', () => {
    const { game, robots } = makeState('2026');
    const r = robots[2];
    const res = simulate(game, r);
    const zone = sourceId(game, 0, 1);
    const [scoreZone, , pass] = r.teleop.patterns;
    const inactive = (a: number, b: number) => (a >= 30 - 1e-6 && b <= 55 + 1e-6) || (a >= 80 - 1e-6 && b <= 105 + 1e-6);
    expect(res.piecesPassed[zone]).toBeGreaterThan(0);
    const passCycles = res.cycles.filter((c) => c.patternId === pass.id);
    expect(passCycles.length).toBeGreaterThan(0);
    expect(passCycles.every((c) => inactive(c.start, c.end))).toBe(true);
    const zoneCycles = res.cycles.filter((c) => c.patternId === scoreZone.id);
    expect(zoneCycles.length).toBeGreaterThan(0);
    expect(zoneCycles.every((c) => !inactive(c.start + 1e-3, c.end - 1e-3) && c.points > 0)).toBe(true);
    expect(res.events.filter((e) => e.targetId).every((e) => e.points > 0)).toBe(true);
  });

  it('2024: stages notes in the wing and dumps them only while amplified', () => {
    const { game, robots } = makeState('2024');
    const r = robots[3];
    const res = simulate(game, r);
    const dump = r.teleop.patterns[2];
    expect(res.boostWindows.length).toBeGreaterThan(0);
    const dumps = res.cycles.filter((c) => c.patternId === dump.id);
    expect(dumps.length).toBeGreaterThan(0);
    // Staged amplify: the first dump lines up and opens the window, so every dump scores inside one.
    expect(dumps.every((c) => res.boostWindows.some((w) => c.end >= w.start - 1e-6 && c.end <= w.end + 1e-6))).toBe(true);
    expect(res.events.some((e) => e.label.includes('(boosted)'))).toBe(true);
    expect(res.total).toBeGreaterThan(simulate(game, robots[0]).total);
  });

  it('partial loads shrink the last cycle to finish before leaving for endgame', () => {
    const { game } = makeState('blank');
    const r = newRobot(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    r.teleop.priorities = [r.teleop.priorities[1]]; // unlimited low goal
    r.endgame = { ...r.endgame, elementId: null };
    // 10 pieces per 25s cycle (5s drives, 10s pickup, 10s score); teleop is 135s → 5 full cycles (125s) + 10s left.
    const base = perfect({ piecesPerCycle: 10, driveToPickup: 2.5, pickupTime: 10, driveToScore: 2.5, scoreTime: 10 });
    r.teleop.patterns = [newPattern(sourceId(game), base)];
    const full = simulate(game, r);
    r.teleop.patterns = [newPattern(sourceId(game), { ...base, partialLoads: true })];
    const partial = simulate(game, r);
    expect(full.cycles.length).toBe(5);
    expect(partial.cycles.length).toBe(6);
    const last = partial.cycles[5];
    expect(last.end).toBeCloseTo(150);
    expect(last.pieces).toBeCloseTo(10 * (5 / 20)); // 5s of the 20s variable time left
  });
});

describe('2025', () => {
  it('caps each piece type at its own held limit', () => {
    const { game } = makeState('2025');
    const r = newRobot(game, 0);
    r.teleop.patterns = [newPattern(sourceId(game, 0), perfect({ piecesPerCycle: 3 })), newPattern(sourceId(game, 1), perfect({ piecesPerCycle: 2 }))];
    const res = simulate(game, r);
    expect(res.cycles.every((c) => c.pieces <= 1 + 1e-9)).toBe(true);
    expect(res.warnings.filter((w) => w.includes('only allow holding 1'))).toHaveLength(2);
  });

  it('counts processor points handed to the other alliance', () => {
    const { game } = makeState('2025');
    const processor = game.targets.find((t) => t.name.includes('processor'))!;
    const r = newRobot(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    r.endgame = { ...r.endgame, elementId: null };
    r.teleop.patterns = [newPattern(sourceId(game, 1), perfect({ targetId: processor.id }))];
    const res = simulate(game, r);
    expect(res.piecesByTarget[processor.id]).toBeCloseTo(6);
    expect(res.total).toBeCloseTo(36);
    expect(res.opponentPoints).toBeCloseTo(24);
  });

  it('preset robots: combo bots beat single-piece bots; algae-only bots run out of algae', () => {
    const { game, robots } = makeState('2025');
    const [comboGround, comboFeeder, algaeGround, coralGround, algaeReef, coralFeeder] = robots.map((r) => simulate(game, r));
    expect(comboGround.total).toBeGreaterThan(coralGround.total);
    expect(comboFeeder.total).toBeGreaterThan(coralFeeder.total);
    expect(coralGround.total).toBeGreaterThan(coralFeeder.total);
    expect(algaeGround.total).toBeGreaterThan(algaeReef.total);
    expect(algaeReef.patterns[0].stop).toBe('source-empty');
  });
});

describe('prerequisite targets (2019 cargo needs a hatch panel)', () => {
  const setup = () => {
    const { game, robots } = makeState('2019');
    const tgt = (name: string) => game.targets.find((x) => x.name === name)!;
    return { game, robots, tgt };
  };

  it('cargo never goes in a bay nobody has opened', () => {
    const { game, robots, tgt } = setup();
    // The cargo-only robot alone can only use the cargo ship's 4 null-panel bays.
    const solo = simulate(game, robots[4]).piecesByTarget;
    expect(solo[tgt('Cargo ship cargo').id]).toBeCloseTo(4);
    expect(solo[tgt('Right rocket cargo – low').id] ?? 0).toBe(0);
    const { red, blue } = simulateMatch(game, [robots[0], robots[1], robots[5]], [robots[2], robots[3], robots[4]]);
    for (const a of [red, blue]) {
      for (const side of ['Right', 'Left']) {
        for (const lvl of ['low', 'upper']) {
          const cargo = a.piecesByTarget[tgt(`${side} rocket cargo – ${lvl}`).id] ?? 0;
          expect(cargo).toBeLessThanOrEqual((a.piecesByTarget[tgt(`${side} rocket panel – ${lvl}`).id] ?? 0) + 1e-6);
        }
      }
    }
  });

  it('a waiting cargo robot resumes when a partner opens bays', () => {
    const { game, robots } = setup();
    const alone = simulate(game, robots[4]).cycles.length;
    expect(simulateAlliance(game, [robots[4], robots[3]]).robots[0].cycles.length).toBeGreaterThan(alone);
  });

  it('auto panels on staged-cargo bays do not open a cargo slot', () => {
    const { game, robots, tgt } = setup();
    const r = structuredClone(robots[4]);
    r.auto = { actionIds: [], accuracy: 100, scores: [{ id: 'a', targetId: tgt('Cargo ship panel').id, count: 1, sourceId: null }] };
    const ship = tgt('Cargo ship cargo');
    expect(simulate(game, r).piecesByTarget[ship.id]).toBeCloseTo(4);
    ship.needs = { ...ship.needs!, teleopOnly: false };
    expect(simulate(game, r).piecesByTarget[ship.id]).toBeCloseTo(5);
  });
});

describe('migrate keeps current settings', () => {
  it('preserves repeatPatterns and other current teleop fields through a save/load round trip', () => {
    const s = makeState('2025');
    const m = migrate(JSON.parse(JSON.stringify(s)));
    expect(m.robots[0].teleop.repeatPatterns).toBe(true);
    expect(m).toEqual(JSON.parse(JSON.stringify(s)));
    for (let i = 0; i < s.robots.length; i++) expect(simulate(m.game, m.robots[i]).total).toBeCloseTo(simulate(s.game, s.robots[i]).total);
  });

  it('every preset survives a round trip unchanged', () => {
    for (const key of ['blank', '2013', '2019', '2022', '2023', '2024', '2025', '2026']) {
      const s = JSON.parse(JSON.stringify(makeState(key)));
      expect(migrate(JSON.parse(JSON.stringify(s)))).toEqual(s);
    }
  });
});

describe('drivetrain physics', () => {
  it('matches the WCP X2 ratio table (ratios and non-FOC free speeds)', () => {
    const table: [X2Set, number, number, number][] = [
      ['X1', 10, 7.67, 13.65],
      ['X1', 11, 6.98, 15.01],
      ['X1', 12, 6.39, 16.38],
      ['X2', 10, 6.82, 15.35],
      ['X2', 11, 6.2, 16.89],
      ['X2', 12, 5.68, 18.42],
      ['X3', 10, 6.48, 16.16],
      ['X3', 11, 5.89, 17.78],
      ['X3', 12, 5.4, 19.39],
      ['X4', 10, 5.67, 18.47],
      ['X4', 11, 5.15, 20.32],
      ['X4', 12, 4.73, 22.16],
    ];
    for (const [set, pinion, ratio, fps] of table) {
      expect(x2Ratio(set, pinion)).toBeCloseTo(ratio, 1);
      expect(freeSpeedFps(x2Ratio(set, pinion))).toBeCloseTo(fps, 0);
    }
  });

  it('arrival type matters: drive-through < wall < precise stop, and time grows with distance', () => {
    const d = DEFAULT_DRIVETRAIN;
    for (const dist of [1, 3, 8, 15]) {
      const stop = motion(d, dist, 0, 'stop').time;
      const wall = motion(d, dist, 0, 'wall').time;
      const thru = motion(d, dist, 0, 'through').time;
      expect(thru).toBeLessThan(wall);
      expect(wall).toBeLessThan(stop);
    }
    expect(motion(d, 10, 0, 'stop').time).toBeGreaterThan(motion(d, 5, 0, 'stop').time);
    // Starting with speed (carried from a drive-through) is faster than from rest.
    expect(motion(d, 5, 3, 'stop').time).toBeLessThan(motion(d, 5, 0, 'stop').time);
  });

  it('caps speed and acceleration at measured driver levels; very low & compact robots get higher caps', () => {
    const d = DEFAULT_DRIVETRAIN;
    const low = { ...d, lowProfile: true };
    const free = freeSpeedFps(d.gearRatio, true) * 0.3048;
    const s = driveStats(d);
    const sl = driveStats(low);
    expect(s.topSpeed).toBeLessThanOrEqual(Math.min(DRIVE_CAPS.normal.maxSpeed, DRIVE_CAPS.normal.cruiseFraction * free) + 1e-6);
    expect(s.maxAccel).toBeLessThanOrEqual(DRIVE_CAPS.normal.accelCap + 1e-9);
    expect(s.brake).toBeLessThanOrEqual(DRIVE_CAPS.normal.accelCap + 1e-9);
    expect(sl.topSpeed).toBeGreaterThan(s.topSpeed);
    expect(sl.maxAccel).toBeGreaterThan(s.maxAccel);
    // Low robots are faster on every leg, and the gap grows with distance.
    const gap = (m: number) => motion(d, m, 0, 'stop').time - motion(low, m, 0, 'stop').time;
    expect(gap(2)).toBeGreaterThan(0);
    expect(gap(12)).toBeGreaterThan(gap(2));
  });

  it('speed only carries forward: a U-turn after a drive-through gets nothing', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 5, y: 0 };
    expect(turnCarry(a, b, { x: 10, y: 0 })).toBeCloseTo(1);
    expect(turnCarry(a, b, { x: 5, y: 5 })).toBeCloseTo(0);
    expect(turnCarry(a, b, { x: 0, y: 0 })).toBe(0);
  });

  it('suggests faster gearing for long legs and more torque for short ones', () => {
    const leg = (d: number): LegRec => ({ from: { x: 0, y: 0 }, to: { x: d, y: 0 }, d, arrive: 'stop', carry: 0 });
    const short = bestRatio(DEFAULT_DRIVETRAIN, Array.from({ length: 20 }, () => leg(2)));
    const long = bestRatio(DEFAULT_DRIVETRAIN, Array.from({ length: 20 }, () => leg(14)));
    expect(long.ratio).toBeLessThan(short.ratio);
  });
});

describe('field drive mode', () => {
  it('uses map distances: a far feeder makes cycles longer than a near one', () => {
    const { game } = makeStateRaw('blank');
    const near = structuredClone(game);
    near.pieceTypes[0].sources[0].pos = { x: 4, y: 4 };
    const r = newRobotRaw(game, 0);
    expect(r.drive?.mode).toBe('field');
    const far = simulate(game, r);
    const close = simulate(near, r);
    expect(far.legs.length).toBeGreaterThan(0);
    expect(close.cycles.length).toBeGreaterThan(far.cycles.length);
    expect(far.warnings.some((w) => w.startsWith('Field map'))).toBe(false);
  });

  it('falls back to typed-in seconds (with a warning) for spots not on the map', () => {
    const { game } = makeStateRaw('blank');
    game.pieceTypes[0].sources[0].pos = null;
    const r = newRobotRaw(game, 0);
    const res = simulate(game, r);
    expect(res.warnings.some((w) => w.startsWith('Field map') && w.includes(game.pieceTypes[0].name))).toBe(true);
    expect(res.cycles.length).toBeGreaterThan(0);
  });

  it('a full-court shooter scoring where it picks up barely drives', () => {
    const { game, robots } = makeStateRaw('2013');
    const fullCourt = robots[2];
    const res = simulate(game, fullCourt);
    const p = res.patterns[0];
    expect(p.cycles).toBeGreaterThan(5);
    expect(p.drive / p.cycles).toBeLessThan(0.5);
  });

  it('driving through a ground pickup beats stopping at it', () => {
    const { game } = makeStateRaw('2024');
    const r = newRobotRaw(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    r.endgame = { ...r.endgame, elementId: null };
    const center = game.pieceTypes[0].sources[2];
    center.supply = null;
    r.teleop.patterns = [newPattern(center.id, { targetId: game.targets[0].id, pickupTime: 0.5, scoreTime: 0.5, pickupAccuracy: 100, scoreAccuracy: 100 })];
    const thru = simulate(game, r);
    r.teleop.patterns[0].pickupArrive = 'stop';
    const stop = simulate(game, r);
    expect(thru.avgCycleTime).toBeLessThan(stop.avgCycleTime);
  });

  it('every preset robot finishes its endgame in time when leaving just-in-time', () => {
    for (const key of ['2013', '2023', '2024', '2025', '2026']) {
      const { game, robots } = makeStateRaw(key);
      for (const r of robots) {
        if (!r.endgame.elementId) continue;
        const res = simulate(game, r);
        expect(res.endgame?.completed, `${key} ${r.name}`).toBe(true);
        expect(res.warnings.filter((w) => w.startsWith('Field map')), `${key} ${r.name}`).toEqual([]);
      }
    }
  });

  it('old saves without a drivetrain keep their typed-in drive times', () => {
    const s = makeStateRaw('2023');
    const old = structuredClone(s) as AppState;
    for (const r of old.robots) delete (r as Partial<RobotStrategy>).drive;
    const m = migrate(old);
    expect(m.robots.every((r) => r.drive?.mode === 'manual')).toBe(true);
    // Positions survive a round trip.
    expect(migrate(structuredClone(s)).game.targets[0].pos).toEqual(s.game.targets[0].pos);
  });
});

describe('2023 field map', () => {
  it('has every source, target and endgame element on the map, and grabs the leftover staged cube once', () => {
    const { game, robots } = makeStateRaw('2023');
    expect(game.pieceTypes.flatMap((p) => p.sources).every((s) => s.pos)).toBe(true);
    expect(game.targets.every((t) => t.pos)).toBe(true);
    expect(game.endgameElements.every((e) => e.pos)).toBe(true);
    const cubeBot = robots[1];
    const res = simulate(game, cubeBot);
    const [leftover, substation] = res.patterns;
    expect(leftover.cycles).toBe(1);
    expect(leftover.stop).toBe('source-empty');
    expect(substation.cycles).toBeGreaterThan(5);
    expect(res.warnings).toEqual([]);
  });
});

describe('thrown / rolled-out feeder pieces', () => {
  it('meets the piece up to the throw distance toward the robot, never past it', () => {
    const station = { x: 1, y: 7 };
    expect(floorPickup(station, { x: 4, y: 3 }, 1.5)).toEqual({ x: 1.9, y: 5.8 });
    // Robot closer than the reach: it doesn't need to go anywhere.
    expect(floorPickup(station, { x: 1.5, y: 7 }, 3)).toEqual({ x: 1.5, y: 7 });
  });

  it('ground-intake robots cycle faster off the floor than at the station (2025 coral)', () => {
    const { game, robots } = makeStateRaw('2025');
    const coralGround = robots.find((r) => r.name === 'Coral only, ground intake')!;
    expect(coralGround.teleop.patterns[0].pickupFromFloor).toBe(true);
    const floor = simulate(game, coralGround);
    const atStation = simulate(game, { ...coralGround, teleop: { ...coralGround.teleop, patterns: [{ ...coralGround.teleop.patterns[0], pickupFromFloor: false }] } });
    expect(floor.patterns[0].drive / floor.patterns[0].cycles).toBeLessThan(atStation.patterns[0].drive / atStation.patterns[0].cycles);
    // The feeder-only robot can't use it and still drives to the station.
    const feeder = robots.find((r) => r.name === 'Coral only, feeder')!;
    expect(feeder.teleop.patterns[0].pickupFromFloor).toBeFalsy();
  });
});

describe('alliance match simulation', () => {
  it('a one-robot alliance at 100% matches the solo sim', () => {
    const { game, robots } = makeStateRaw('2025');
    for (const r of robots) {
      const solo = simulate(game, { ...r, teleop: { ...r.teleop, capacityShare: 100 } });
      expect(simulateAlliance(game, [r]).total).toBeCloseTo(solo.total, 6);
    }
  });

  it('partners share slot limits: two cube bots never exceed the cube nodes', () => {
    const { game, robots } = makeStateRaw('2023');
    const cubeBot = robots[1];
    const [, topCube, , midCube, hybrid] = game.targets;
    const a = simulateAlliance(game, [cubeBot, { ...cubeBot, id: 'copy' }]);
    expect(a.piecesByTarget[topCube.id]).toBeLessThanOrEqual(topCube.capacity! + 1e-6);
    expect(a.piecesByTarget[midCube.id]).toBeLessThanOrEqual(midCube.capacity! + 1e-6);
    expect(a.piecesByTarget[hybrid.id]).toBeLessThanOrEqual(hybrid.capacity! + 1e-6);
    // Together they score less than two solo copies would claim.
    const solo = simulate(game, cubeBot).total;
    expect(a.total).toBeLessThan(2 * solo);
  });

  it('partners share staged pieces: the second robot to want one in auto finds it gone', () => {
    const { game, robots } = makeStateRaw('2023');
    const a = simulateAlliance(game, [robots[0], robots[1]]); // both auto the loading-side staged cube
    expect(a.robots[1].warnings.some((w) => w.includes('already taken by a partner'))).toBe(true);
    expect(a.piecesUsed[game.pieceTypes[1].sources[3].id]).toBeCloseTo(1);
  });

  it('boosts are alliance-wide: a partner charging the amp boosts the speaker bot', () => {
    const { game, robots } = makeStateRaw('2024');
    const [speakerBot, ampLoop] = robots;
    const alone = simulateAlliance(game, [speakerBot]);
    expect(alone.events.some((e) => e.label.includes('boosted'))).toBe(false);
    const both = simulateAlliance(game, [speakerBot, ampLoop]);
    expect(both.boostWindows.length).toBeGreaterThan(0);
    expect(both.robots[0].events.some((e) => e.label.includes('boosted'))).toBe(true);
  });

  it('processor points go to the other alliance', () => {
    const { game, robots } = makeStateRaw('2025');
    const processor = game.targets.find((t) => t.name.includes('processor'))!;
    const r = robots[4]; // algae only, reef → barge
    const toProcessor = { ...r, teleop: { ...r.teleop, patterns: r.teleop.patterns.map((p) => ({ ...p, targetId: processor.id })) } };
    const a = simulateAlliance(game, [toProcessor]);
    const given = opponentEvents(game, a).reduce((s, e) => s + e.points, 0);
    expect(given).toBeGreaterThan(0);
    expect(given).toBeCloseTo(a.opponentPoints, 6);
  });

  it('a robot waiting for pieces wakes up when a partner passes some to it', () => {
    const { game } = makeStateRaw('2026');
    const [neutral, zone] = game.pieceTypes[0].sources;
    zone.supply = 0;
    const hub = game.targets[0];
    hub.activeWindows = null;
    const base = newRobotRaw(game, 0);
    const scorer: RobotStrategy = {
      ...base,
      id: 'scorer',
      auto: { actionIds: [], scores: [], accuracy: 100 },
      endgame: { ...base.endgame, elementId: null },
      teleop: { ...base.teleop, repeatPatterns: true, patterns: [newPattern(zone.id, { targetId: hub.id, piecesPerCycle: 8, partialLoads: true, pickupTime: 2, scoreTime: 2 })] },
    };
    const passer: RobotStrategy = {
      ...scorer,
      id: 'passer',
      teleop: { ...scorer.teleop, patterns: [newPattern(neutral.id, { passToSourceId: zone.id, scoreFrom: 'pickup', piecesPerCycle: 8, pickupTime: 4, scoreTime: 2 })] },
    };
    expect(simulateAlliance(game, [scorer]).robots[0].cycles.length).toBe(0);
    const a = simulateAlliance(game, [scorer, passer]);
    const scored = a.robots[0].cycles;
    expect(scored.length).toBeGreaterThan(3);
    // It can't score fuel before the first pass lands.
    expect(scored[0].start).toBeGreaterThanOrEqual(a.robots[1].cycles[0].end - 1e-6);
    expect(a.total).toBeGreaterThan(0);
  });
});

describe('grouped feeder stations', () => {
  /** A 2013 feeder robot pinned to one station (by name), with no auto/endgame noise. */
  const feederBot = (game: GameConfig, station: string | null, id: string): RobotStrategy => {
    const white = game.pieceTypes[0].sources[0];
    const r = newRobotRaw(game, 0);
    return {
      ...r,
      id,
      auto: { actionIds: [], scores: [], accuracy: 100 },
      endgame: { ...r.endgame, elementId: null },
      teleop: {
        ...r.teleop,
        patterns: [
          newPattern(white.id, {
            targetId: game.targets[0].id,
            piecesPerCycle: 4,
            pickupTime: 4,
            scoreTime: 2,
            pickupAccuracy: 100,
            scoreAccuracy: 100,
            stationId: white.stations!.find((s) => s.name === station)?.id ?? null,
          }),
        ],
      },
    };
  };
  const overlaps = (list: [number, number][]) => {
    let n = 0;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (list[i][0] < list[j][1] - 1e-6 && list[j][0] < list[i][1] - 1e-6) n++;
    return n;
  };

  it('stations of one source share its supply', () => {
    const { game } = makeStateRaw('2013');
    const white = game.pieceTypes[0].sources[0];
    expect(white.stations?.length).toBe(2);
    const a = simulateAlliance(game, [feederBot(game, 'Double-wide', 'a'), feederBot(game, 'Single-wide', 'b')]);
    expect(a.piecesUsed[white.id]).toBeLessThanOrEqual(white.supply! + 1e-6);
    expect(a.piecesUsed[white.id]).toBeCloseTo(white.supply!, 1);
    expect(a.warnings.some((w) => w.includes('ran out'))).toBe(true);
  });

  it('a single-wide station serves one robot at a time; a double-wide serves two', () => {
    const { game } = makeStateRaw('2013');
    game.pieceTypes[0].sources[0].supply = null; // isolate lane contention from supply
    const single = simulateAlliance(game, [feederBot(game, 'Single-wide', 'a'), feederBot(game, 'Single-wide', 'b')]);
    const singlePickups = single.robots.flatMap((r) => r.cycles.map((c) => c.pickup!));
    expect(overlaps(singlePickups)).toBe(0);
    const double = simulateAlliance(game, [feederBot(game, 'Double-wide', 'a'), feederBot(game, 'Double-wide', 'b')]);
    const cycles = (x: typeof single) => x.robots.reduce((s, r) => s + r.cycles.length, 0);
    expect(cycles(double)).toBeGreaterThanOrEqual(cycles(single));
    expect(single.robots[1].idleTime + single.robots[1].cycles.reduce((s, c) => s + (c.end - c.start), 0)).toBeGreaterThan(0);
  });

  it('“fastest available” sends a robot to the other station when its usual one is full', () => {
    const { game } = makeStateRaw('2013');
    game.pieceTypes[0].sources[0].supply = null;
    const a = simulateAlliance(game, [feederBot(game, 'Double-wide', 'a'), feederBot(game, 'Double-wide', 'b'), feederBot(game, null, 'c')]);
    const used = new Set(a.robots[2].cycles.map((c) => c.station));
    expect([...used].some((s) => s?.includes('Single-wide'))).toBe(true);
  });

  it('floor pickups of thrown-out pieces only tie up the station when set to', () => {
    const { game, robots } = makeStateRaw('2025');
    const station = game.pieceTypes[0].sources[0];
    for (const st of station.stations!) st.lanes = 1;
    const ground = robots.find((r) => r.name === 'Coral only, ground intake')!;
    const pinned = (id: string): RobotStrategy => ({
      ...ground,
      id,
      teleop: { ...ground.teleop, patterns: ground.teleop.patterns.map((p) => ({ ...p, stationId: station.stations![0].id })) },
    });
    const free = simulateAlliance(game, [pinned('a'), pinned('b')]);
    expect(overlaps(free.robots.flatMap((r) => r.cycles.map((c) => c.pickup!)))).toBeGreaterThan(0);
    for (const st of station.stations!) st.throwOccupies = true;
    const tied = simulateAlliance(game, [pinned('a'), pinned('b')]);
    expect(overlaps(tied.robots.flatMap((r) => r.cycles.map((c) => c.pickup!)))).toBe(0);
    // Waiting for the station makes cycles longer on average.
    const avg = (x: typeof free) => x.robots.flatMap((r) => r.cycles).reduce((t, c) => t + (c.end - c.start), 0) / x.robots.flatMap((r) => r.cycles).length;
    expect(avg(tied)).toBeGreaterThan(avg(free));
  });
});

describe('traffic', () => {
  /** Blank game with one source at (sx, sy) and every target at (tx, ty); a field-mode robot cycling between them. */
  const lane = (sx: number, sy: number, tx: number, ty: number, symmetry: 'mirror' | 'rotational' = 'mirror') => {
    const { game } = makeStateRaw('blank');
    game.field = { length: 16.5, width: 8, symmetry };
    const src = game.pieceTypes[0].sources[0];
    src.pos = { x: sx, y: sy };
    src.supply = null;
    for (const t of game.targets) {
      t.pos = { x: tx, y: ty };
      t.capacity = null;
    }
    const r = newRobotRaw(game, 0);
    r.auto = { actionIds: [], scores: [], accuracy: 100 };
    r.endgame = { ...r.endgame, elementId: null };
    r.teleop.patterns = [newPattern(src.id, perfect({ targetId: game.targets[0].id, piecesPerCycle: 1, pickupTime: 0.5, scoreTime: 0.5 }))];
    return { game, r };
  };

  it('a lone robot loses nothing to traffic', () => {
    const { game, r } = lane(12, 1, 4, 1);
    expect(simulate(game, r).trafficTime).toBe(0);
  });

  it('partners sharing a route slow each other down, and both pay', () => {
    const { game, r } = lane(12, 1, 4, 1);
    const on = simulateAlliance(game, [r, { ...r, id: 'b' }]);
    const off = simulateAlliance(game, [r, { ...r, id: 'b' }], { traffic: false });
    expect(on.robots[0].trafficTime).toBeGreaterThan(0);
    expect(on.robots[1].trafficTime).toBeGreaterThan(0);
    expect(off.robots.every((x) => x.trafficTime === 0)).toBe(true);
    expect(on.total).toBeLessThan(off.total);
  });

  it('opponents are placed with the field symmetry', () => {
    // Route along y = 1 across the centre line. Mirrored, the opponents' route is also at y = 1 (head-on);
    // rotated 180°, it's at y = 7, far away.
    const m = lane(12, 1, 4, 1, 'mirror');
    const mirror = simulateMatch(m.game, [m.r], [m.r]);
    expect(mirror.red.robots[0].trafficTime).toBeGreaterThan(0);
    expect(mirror.blue.robots[0].trafficTime).toBeGreaterThan(0);
    const rt = lane(12, 1, 4, 1, 'rotational');
    const rotated = simulateMatch(rt.game, [rt.r], [rt.r]);
    expect(rotated.red.robots[0].trafficTime).toBe(0);
  });

  it('traffic favours neither side: identical alliances score the same', () => {
    for (const key of ['2023', '2024']) {
      const { game, robots } = makeStateRaw(key);
      const m = simulateMatch(game, robots.slice(0, 3), robots.slice(0, 3));
      expect(m.red.total, key).toBeCloseTo(m.blue.total, 6);
    }
  });

  it('with traffic off, a match is the two alliances simulated separately', () => {
    const { game, robots } = makeStateRaw('2025');
    const red = robots.slice(0, 3);
    const blue = robots.slice(1, 4);
    const m = simulateMatch(game, red, blue, { traffic: false });
    expect(m.red.total).toBeCloseTo(simulateAlliance(game, red, { traffic: false }).total, 6);
    expect(m.blue.total).toBeCloseTo(simulateAlliance(game, blue, { traffic: false }).total, 6);
    const on = simulateMatch(game, red, blue);
    expect(on.red.total).toBeLessThanOrEqual(m.red.total + 1e-6);
  });
});

describe('real-robot Einstein presets', () => {
  for (const year of ['2023', '2024', '2025', '2026']) {
    it(`${year}: both versions of the six finalists, lined up for the final`, () => {
      const s = makeStateRaw(`${year}-einstein`);
      expect(s.robots).toHaveLength(12);
      expect(s.robots.filter((r) => r.name.endsWith('Einstein tracking'))).toHaveLength(6);
      const byId = (id: string | null) => s.robots.find((r) => r.id === id)!;
      const red = s.match!.red.map(byId);
      const blue = s.match!.blue.map(byId);
      expect([...red, ...blue].every((r) => r && r.name.endsWith('division'))).toBe(true);
      if (year === '2024') expect([...red, ...blue].filter((r) => r.teleop.patterns.some((p) => p.defense)).length).toBe(2); // 294 and 321 played defense
      if (year === '2026') expect([...red, ...blue].filter((r) => r.teleop.patterns.some((p) => p.defense)).length).toBe(2); // 4065 and 868 played defense in the final
      const m = simulateMatch(s.game, red, blue, { traffic: true });
      for (const al of [m.red, m.blue]) {
        expect(al.total).toBeGreaterThan(50);
        // Supply notices are expected (2024: the wing's staged notes go in auto; feeders refill it).
        expect((al.warnings ?? []).filter((w) => !w.startsWith('Supply:'))).toEqual([]);
      }
    });
  }
});

describe('defense', () => {
  const setup = () => {
    const { game } = makeStateRaw('2024');
    const [hp, wing] = game.pieceTypes[0].sources;
    const [speaker] = game.targets;
    const bot = (slot: number, name: string) => {
      const r = newRobotRaw(game, slot, { name });
      r.drive = { ...DEFAULT_DRIVETRAIN, mode: 'field' };
      r.auto = { actionIds: [], scores: [], accuracy: 100 };
      r.endgame = { ...r.endgame, elementId: null };
      return r;
    };
    const fromSource = bot(0, 'source → speaker');
    fromSource.teleop.patterns = [newPattern(hp.id, { targetId: speaker.id, pickupTime: 1, scoreTime: 1, pickupAccuracy: 100, scoreAccuracy: 100 })];
    const fromWing = bot(1, 'wing → speaker');
    fromWing.teleop.patterns = [newPattern(wing.id, { targetId: speaker.id, pickupTime: 0.5, scoreTime: 0.5, pickupAccuracy: 100, scoreAccuracy: 100 })];
    const defender = bot(2, 'defender');
    defender.teleop.patterns = fromSource.teleop.patterns.map((p) => ({ ...p, id: uidT() }));
    // Between a stage leg and the opponents' source, in the defender's own frame.
    defender.defense = { pos: { x: 4.1, y: 1.2 }, radius: 1.5, delay: 2 };
    return { game, fromSource, fromWing, defender };
  };
  let n = 0;
  const uidT = () => `t${n++}`;

  it('slows opposing cycles routed through the choke point, not ones that avoid it', () => {
    const { game, fromSource, fromWing, defender } = setup();
    const free = simulateMatch(game, [fromSource, fromWing], [], { traffic: false });
    const m = simulateMatch(game, [fromSource, fromWing], [defender], { traffic: false });
    const [src, wing] = m.red.robots;
    expect(src.defenseTime).toBeGreaterThan(10);
    expect(src.cycles.length).toBeLessThan(free.red.robots[0].cycles.length);
    expect(src.defenseTime).toBeCloseTo(2 * (src.cycles.length - 1), 5); // paid on the next cycle
    expect(wing.defenseTime).toBe(0);
  });

  it('a defender does not cycle, does not slow partners, and does nothing without opponents', () => {
    const { game, fromSource, defender } = setup();
    const m = simulateMatch(game, [fromSource, defender], [fromSource], { traffic: false });
    expect(m.red.robots[1].cycles.filter((c) => !c.defense)).toHaveLength(0);
    expect(m.red.robots[1].defendingTime).toBeGreaterThan(100);
    expect(m.red.robots[1].warnings).toEqual([]);
    expect(m.red.robots[0].defenseTime).toBe(0);
    expect(m.blue.robots[0].defenseTime).toBeGreaterThan(0);
    const solo = simulateAlliance(game, [fromSource, defender]);
    expect(solo.robots[0].defenseTime).toBe(0);
  });
});

describe('defense patterns', () => {
  const setup2024 = () => {
    const { game } = makeStateRaw('2024');
    const [hp] = game.pieceTypes[0].sources;
    const [speaker] = game.targets;
    const bot = (slot: number, name: string) => {
      const r = newRobotRaw(game, slot, { name });
      r.drive = { ...DEFAULT_DRIVETRAIN, mode: 'field' };
      r.auto = { actionIds: [], scores: [], accuracy: 100 };
      r.endgame = { ...r.endgame, elementId: null };
      return r;
    };
    const cycle = (partial = {}) => newPattern(hp.id, { targetId: speaker.id, pickupTime: 1, scoreTime: 1, pickupAccuracy: 100, scoreAccuracy: 100, ...partial });
    const defend = (duration: number | null, partial = {}) =>
      newPattern(hp.id, { name: 'Defense', defense: { pos: { x: 4.1, y: 1.2 }, radius: 1.5, delay: 2, duration }, ...partial });
    const opponent = bot(0, 'source → speaker');
    opponent.teleop.patterns = [cycle()];
    return { game, bot, cycle, defend, opponent };
  };

  it('defends for a set time, then moves on to its next pattern', () => {
    const { game, bot, cycle, defend, opponent } = setup2024();
    const d = bot(1, 'defend 60 s, then cycle');
    d.teleop.patterns = [defend(60), cycle()];
    const full = bot(2, 'defend all teleop');
    full.teleop.patterns = [defend(null)];
    const m = simulateMatch(game, [d], [opponent], { traffic: false });
    const r = m.red.robots[0];
    const stint = r.cycles[0];
    expect(stint.defense).toBe(true);
    expect(r.defendingTime).toBeCloseTo(60, 5);
    const next = r.cycles.find((c) => !c.defense)!;
    expect(next.start).toBeCloseTo(stint.end, 5);
    // Opponents are only slowed while it defends.
    const blue = m.blue.robots[0];
    const vsFull = simulateMatch(game, [full], [opponent], { traffic: false }).blue.robots[0];
    expect(blue.defenseTime).toBeGreaterThan(0);
    expect(blue.defenseTime).toBeLessThan(vsFull.defenseTime);
    const lastPaid = blue.cycles.filter((c) => c.start <= stint.end + 5);
    expect(blue.defenseTime).toBeLessThanOrEqual(2 * lastPaid.length + 1e-6);
  });

  it('falls back to defense when its cycles run out, and leaves on time to climb', () => {
    const { game, bot, cycle, defend, opponent } = setup2024();
    const d = bot(1, '3 cycles, then defend, then climb');
    d.teleop.patterns = [cycle({ maxCycles: 3 }), defend(null)];
    const stage = game.endgameElements[0];
    d.endgame = { ...d.endgame, elementId: stage.id, levelId: stage.levels[stage.levels.length - 1].id, executeTime: 5, successRate: 100, leaveAt: null };
    const r = simulateMatch(game, [d], [opponent], { traffic: false }).red.robots[0];
    const scored = r.cycles.filter((c) => !c.defense);
    const stints = r.cycles.filter((c) => c.defense);
    expect(scored).toHaveLength(3);
    expect(stints).toHaveLength(1);
    expect(stints[0].start).toBeCloseTo(scored[2].end, 5);
    expect(r.endgame?.completed).toBe(true);
    expect(stints[0].end).toBeCloseTo(r.endgame!.start, 5);
  });

  it('2026: passes while the opponents’ hub is off and defends while it is on; blue sees the other hub schedule', () => {
    const { game } = makeStateRaw('2026');
    const [neutral, zone] = game.pieceTypes[0].sources;
    const hub = game.targets[0];
    const bot = (slot: number) => {
      const r = newRobotRaw(game, slot, {});
      r.drive = { ...DEFAULT_DRIVETRAIN, mode: 'field' };
      r.auto = { actionIds: [], scores: [], accuracy: 100 };
      r.endgame = { ...r.endgame, elementId: null };
      return r;
    };
    const red = bot(0);
    red.teleop.repeatPatterns = true;
    red.teleop.patterns = [
      newPattern(neutral.id, { name: 'Pass', passToSourceId: zone.id, piecesPerCycle: 8, pickupTime: 2, scoreTime: 1, partialLoads: true, when: { kind: 'opp-target-inactive', refId: hub.id } }),
      newPattern(neutral.id, { name: 'Defend', defense: { pos: { x: 16.541 - 2.7, y: 8.069 - 4.03 }, radius: 2, delay: 4, duration: null }, when: { kind: 'opp-target-active', refId: hub.id } }),
    ];
    const blue = bot(3);
    blue.teleop.patterns = [newPattern(neutral.id, { targetId: hub.id, piecesPerCycle: 10, pickupTime: 3, scoreTime: 2, pickupAccuracy: 100, scoreAccuracy: 100, partialLoads: true })];
    const m = simulateMatch(game, [red], [blue], { traffic: false });
    const oppWins = hub.opponentActiveWindows!;
    const inWin = (a: number, b: number) => oppWins.some((w) => a >= w.start - 1e-6 && b <= w.end + 1e-6);
    const stints = m.red.robots[0].cycles.filter((c) => c.defense);
    const passes = m.red.robots[0].cycles.filter((c) => !c.defense);
    expect(stints.length).toBeGreaterThanOrEqual(2);
    expect(passes.length).toBeGreaterThan(0);
    for (const c of stints) expect(inWin(c.start, c.end)).toBe(true);
    for (const c of passes) expect(oppWins.some((w) => c.start < w.end - 1e-6 && c.end > w.start + 1e-6)).toBe(false);
    // Blue scores on the opponents' schedule (red's "opponent" windows) and is slowed by red's defense.
    const bl = m.blue.robots[0];
    for (const e of bl.events.filter((e) => e.category === 'teleop' && e.points > 0)) expect(oppWins.some((w) => e.t >= w.start - 1e-6 && e.t <= w.end + 1e-6)).toBe(true);
    expect(bl.defenseTime).toBeGreaterThan(0);
  });

  it('migrates the old robot-level “plays defense instead” to a defense pattern that scores the same', () => {
    const { game, bot, cycle, opponent } = setup2024();
    const old = bot(1, 'old defender');
    old.teleop.patterns = [cycle()];
    old.defense = { pos: { x: 4.1, y: 1.2 }, radius: 1.5, delay: 2 };
    const before = simulateMatch(game, [old], [opponent], { traffic: false });
    const m = migrate({ game, robots: [old, opponent] });
    const r = m.robots[0];
    expect(r.defense).toBeNull();
    expect(r.teleop.patterns[0].defense).toEqual({ pos: { x: 4.1, y: 1.2 }, radius: 1.5, delay: 2, duration: null });
    const after = simulateMatch(m.game, [r], [m.robots[1]], { traffic: false });
    expect(after.blue.total).toBeCloseTo(before.blue.total, 6);
    expect(after.red.robots[0].defendingTime).toBeCloseTo(before.red.robots[0].defendingTime, 6);
  });

  it('opponentView swaps a target’s windows and leaves other games alone', () => {
    const g26 = makeStateRaw('2026').game;
    const v = opponentView(g26);
    expect(v.targets[0].activeWindows).toEqual(g26.targets[0].opponentActiveWindows);
    expect(v.targets[0].opponentActiveWindows).toEqual(g26.targets[0].activeWindows);
    const g24 = makeStateRaw('2024').game;
    expect(opponentView(g24)).toBe(g24);
  });
});
