// Turn build_specs.py team specs into RealRecipes for the year presets (src/realRobots.ts).
import type { RealLoopEntry, RealRecipe, RealRole, RealVariant } from '../../src/realRobots';

export interface TeamSpec {
  team: number;
  division: string;
  copr: Record<string, number>;
  opr: number;
  rates: Record<string, number>;
  quals: number;
  tracking: null | {
    matches: number;
    cycle: number | null;
    dwell_pickup: number | null;
    dwell_score: number | null;
    dwell: Record<string, number | null>;
    cycle_by_pickup: Record<string, number | null>;
    pickup_share: Record<string, number>;
    endgame_settle: number | null;
  };
  /** Einstein role from roles<year>.json (tools/real-robots/roles2024.py, roles2026.py). */
  role?: { role: RealRole['kind']; source_gap: number | null; score_gap: number | null; pos: [number, number]; load?: number | null; trips?: number | null };
}

/** 2024 defense: radius around the defender's median spot, and the delay per opposing cycle through it
 * (opposing feeders' source loops: median +2 s against 294 / 321 on Einstein). */
export const DEFENSE_2024 = { radius: 1.5, delay: 2 };

/** 2026 defense: defenders roam the opponents' shooting area (median 2.6–2.8 m from the opponents' wall, y spread over
 * 3–4 m), so every 2026 defender guards its centre rather than its own median spot: (2.7, 4.03) in the opponents' frame,
 * rotated into the defender's own frame. Tracking shows no time lost per cycle; the cost is fuel per cycle (defended
 * alliances score 0.90 of their scorers' OPR against 1.15 undefended). The delay is the time equivalent of that loss. */
export const DEFENSE_2026 = { pos: { x: 16.541 - 2.7, y: 8.069 - 4.03 }, radius: 2, delay: Number(process.env.DEF2026_DELAY ?? 7) };

/** 2026 Einstein roles: only defense changes the loop (roles2026.py). */
function role2026(spec: TeamSpec): RealRole | undefined {
  return spec.role?.role === 'defense' ? { kind: 'defense', defense: { ...DEFENSE_2026 } } : undefined;
}

/** 2024 Einstein roles: feeders lob notes from the source into the wing; wing robots cycle wing → speaker/amp. */
function role2024(spec: TeamSpec, src: [string, string]): RealRole | undefined {
  const r = spec.role;
  if (!r) return undefined;
  const wing: [string, string] = ['Note', 'Wing (staged + passed)'];
  if (r.role === 'feeder') return { kind: 'feeder', loop: [{ target: 'pass', source: src, cycles: UNLIMITED, passTo: wing, from: { x: 11.5, y: 1.5 } }] };
  if (r.role === 'wing') {
    const loop: RealLoopEntry[] = [
      { target: 'Speaker', source: wing, cycles: UNLIMITED, when: 'boost-active' },
      { target: 'Amp', source: wing, cycles: UNLIMITED, when: 'boost-inactive' },
      // No feeder on the alliance: go to the source when the wing is empty.
      { target: 'Speaker', source: src, cycles: 1, when: 'boost-active', dropIf: 'partner-feeds' },
      { target: 'Amp', source: src, cycles: 1, when: 'boost-inactive', dropIf: 'partner-feeds' },
    ];
    return { kind: 'wing', loop };
  }
  if (r.role === 'defense') return { kind: 'defense', defense: { pos: { x: r.pos[0], y: r.pos[1] }, ...DEFENSE_2024 } };
  return { kind: 'hybrid' };
}

/** Known drivetrains (docs/elite-action-timings.md). Falcon ratios converted to the Kraken ratio with the same free speed. */
const DRIVES: Record<string, RealRecipe['drive']> = {
  '2023-2910': { gearRatio: (4.76 * 5800) / 6080, foc: true, lowProfile: true },
  '2023-1678': { gearRatio: (6.12 * 6000) / 6380, foc: false },
  '2024-254': { gearRatio: 6.59, foc: false },
  '2024-1678': { gearRatio: 5.82, foc: false },
  '2024-3061': { gearRatio: 5.36, foc: false },
  '2024-4522': { gearRatio: 6.12, foc: false },
  '2024-6328': { gearRatio: 6.12, foc: true },
  '2024-1690': { gearRatio: (5.4 * 4) / 3.75, foc: false, lowProfile: true }, // 3.75" wheels → same speed at 4"
  '2025-1323': { gearRatio: 6.48, foc: false },
  '2025-2910': { gearRatio: 7.03, foc: false, lowProfile: true },
  '2025-2056': { gearRatio: 6.75, foc: false },
  '2026-254': { gearRatio: 8.1, foc: true },
  '2026-4414': { gearRatio: 7.67, foc: true },
};

/** Elite defaults (docs/elite-action-timings.md) for the division version's pickup and score times. */
const TIMES: Record<number, { pickup: number; score: number }> = {
  2023: { pickup: 0.5, score: 1.2 },
  2024: { pickup: 0.8, score: 1.0 },
  2025: { pickup: 1.3, score: 1.8 },
  2026: { pickup: 8, score: 4 },
};

const pos = (x: number | undefined) => Math.max(0, x ?? 0);

/** Loop entry that runs until its condition stops it. */
const UNLIMITED = 999;
/** 2024: robots with at least this share of teleop notes in the amp are amp-capable. */
const AMPER_SHARE = 0.2;
const ampShare = (c: Record<string, number>) => pos(c.tele_amp) / Math.max(1e-6, pos(c.tele_amp) + pos(c.tele_speaker));

/** Repeat-loop cycle counts with the same mix as the per-match counts (at most ~8 cycles per loop). */
type When = 'boost-active' | 'boost-inactive';
function loopOf(counts: { target: string; source: [string, string]; n: number; when?: When }[]) {
  const total = counts.reduce((s, c) => s + c.n, 0);
  if (total < 0.5) return [];
  const unit = total / Math.min(8, Math.max(1, Math.round(total)));
  const loop = counts.map((c) => ({ target: c.target, source: c.source, cycles: Math.round(c.n / unit), ...(c.when ? { when: c.when } : {}) })).filter((c) => c.cycles > 0);
  if (loop.length) return loop;
  const top = counts.reduce((a, b) => (b.n > a.n ? b : a));
  return [{ target: top.target, source: top.source, cycles: 1 }];
}

/** Teleop pieces per match the division version is calibrated to. */
export function teleopTarget(year: number, s: TeamSpec) {
  const c = s.copr;
  if (year === 2023) return ['topCone', 'topCube', 'midCone', 'midCube', 'hybrid'].reduce((x, k) => x + pos(c[`tele_${k}`]), 0);
  if (year === 2024) return pos(c.tele_speaker) + pos(c.tele_amp);
  if (year === 2025) return ['L4', 'L3', 'L2', 'L1'].reduce((x, k) => x + pos(c[`tele_${k}`]), 0) + pos(c.net) + pos(c.processor);
  return pos(c.tele_fuel);
}

export function recipeFor(year: number, s: TeamSpec, variant: RealVariant): RealRecipe {
  const c = s.copr;
  const r = s.rates;
  const trk = variant === 'tracking' ? s.tracking : null;
  const t = TIMES[year];
  const pickupTime = trk?.dwell_pickup ?? t.pickup;
  const scoreTime = trk?.dwell_score ?? t.score;
  const settle = trk?.endgame_settle;
  const leaveAt = variant === 'tracking' && settle != null ? Math.round((settle + 3) * 10) / 10 : null;
  const base = { team: s.team, variant, drive: DRIVES[`${year}-${s.team}`] ?? {}, extra: 0 };

  if (year === 2023) {
    const share = trk?.pickup_share ?? {};
    const sub = (share.single_substation ?? 0) > (share.double_substation ?? 0) ? 'Single substation' : 'Double substation';
    const cone: [string, string] = ['Cone', sub];
    const cube: [string, string] = ['Cube', sub];
    const T: [string, string, [string, string]][] = [
      ['topCone', 'Top – cone nodes', cone],
      ['topCube', 'Top – cube nodes', cube],
      ['midCone', 'Mid – cone nodes', cone],
      ['midCube', 'Mid – cube nodes', cube],
      ['hybrid', 'Hybrid nodes', cube],
    ];
    // Auto: preload first, then the alliance's staged pieces (shared with partners).
    const staged = { Cone: ['Staged – loading side', 'Staged – bump side'], Cube: ['Staged – loading side', 'Staged – bump side'] };
    const used = { Cone: 0, Cube: 0 };
    let preload = true;
    const autoPieces = T.map(([k, target, src]) => ({ target, type: src[0] as 'Cone' | 'Cube', n: pos(c[`auto_${k}`]) }))
      .filter((p) => p.n > 0.05)
      .map((p) => {
        const source: [string, string] | null = preload ? null : [p.type, staged[p.type][used[p.type]++ % 2]];
        preload = false;
        return { target: p.target, source, count: p.n };
      });
    const e = pos(r.end_engaged), d = pos(r.end_docked), pk = pos(r.end_park);
    const ev = 10 * e + 6 * d + 2 * pk;
    const climb = e + d >= 0.3;
    return {
      ...base,
      auto: {
        actions: [
          ...(pos(r.mobility) >= 0.5 ? ['Mobility'] : []),
          ...(pos(r.auto_engaged) >= 0.5 ? ['Auto engaged'] : pos(r.auto_engaged) + pos(r.auto_docked) >= 0.5 ? ['Auto docked'] : []),
        ],
        pieces: autoPieces,
      },
      teleop: { loop: loopOf(T.map(([k, target, source]) => ({ target, source, n: pos(c[`tele_${k}`]) }))), piecesPerCycle: 1, pickupTime, scoreTime, accuracy: 1 },
      endgame: ev > 0.2 ? { element: 'Charge station', level: climb ? 'Engaged' : 'Park', success: Math.min(1, climb ? ev / 10 : ev / 2), executeTime: climb ? 6 : 0.5, leaveAt } : null,
    };
  }

  if (year === 2024) {
    const src: [string, string] = ['Note', 'Source (human player)'];
    const autoN = pos(c.auto_speaker);
    const autoPieces: RealRecipe['auto']['pieces'] = [];
    if (autoN > 0.05) autoPieces.push({ target: 'Speaker', source: null, count: Math.min(1, autoN) });
    if (autoN > 1) autoPieces.push({ target: 'Speaker', source: ['Note', 'Wing (staged + passed)'], count: Math.min(3, autoN - 1) });
    if (autoN > 4) autoPieces.push({ target: 'Speaker', source: ['Note', 'Centerline'], count: autoN - 4 });
    if (pos(c.auto_amp) > 0.05) autoPieces.push({ target: 'Amp', source: null, count: pos(c.auto_amp) });
    const on = pos(r.end_onstage), pk = pos(r.end_park);
    const climb = on >= 0.3;
    const success = Math.min(1, climb ? (3 * on + pk) / 3 : pk);
    const trap = pos(c.trap);
    const piece = climb && trap >= 0.25 ? { source: src, accuracy: Math.min(1, trap / Math.max(success, 1e-3)) } : undefined;
    return {
      ...base,
      role: role2024(s, src),
      auto: { actions: pos(r.mobility) >= 0.5 ? ['Leave'] : [], pieces: autoPieces },
      teleop: {
        // Played by state, not by count (Einstein alliances: 9 amp, 13.2 amplified, 1.4 plain speaker notes a match):
        // line up whenever amplification is banked or open; otherwise amp (robots that amp) or shoot unamplified.
        loop: [
          { target: 'Speaker', source: src, cycles: UNLIMITED, when: 'boost-active' },
          ampShare(c) >= AMPER_SHARE
            ? { target: 'Amp', source: src, cycles: UNLIMITED, when: 'boost-inactive' }
            : { target: 'Speaker', source: src, cycles: UNLIMITED, when: 'boost-inactive', dropIf: 'partner-charges' }, // holds for a partner's amplification
        ],
        piecesPerCycle: 1,
        pickupTime,
        scoreTime,
        accuracy: 1,
      },
      endgame: success > 0.05 ? { element: piece ? 'Stage + trap' : 'Stage', level: climb ? 'Onstage' : 'Park', success, executeTime: climb ? 5 : 0.5, leaveAt, piece } : null,
    };
  }

  if (year === 2025) {
    const coral: [string, string] = ['Coral', 'Coral station'];
    const algae: [string, string] = ['Algae', 'Reef'];
    const L = [
      ['L4', 'Coral L4'],
      ['L3', 'Coral L3'],
      ['L2', 'Coral L2'],
      ['L1', 'Coral L1 (trough)'],
    ];
    let first = true;
    const autoPieces = L.map(([k, target]) => ({ target, n: pos(c[`auto_${k}`]) }))
      .filter((p) => p.n > 0.05)
      .map((p) => {
        const source: [string, string] | null = first ? null : coral;
        first = false;
        return { target: p.target, source, count: p.n };
      });
    // The first auto coral is the preload; anything beyond it comes from the station.
    if (autoPieces.length && autoPieces[0].count > 1) {
      autoPieces.splice(1, 0, { target: autoPieces[0].target, source: coral, count: autoPieces[0].count - 1 });
      autoPieces[0].count = 1;
    }
    const dp = pos(r.end_deep), sh = pos(r.end_shallow), pk = pos(r.end_park);
    const ev = 12 * dp + 6 * sh + 2 * pk;
    const climb = dp + sh >= 0.3;
    return {
      ...base,
      auto: { actions: pos(r.mobility) >= 0.5 ? ['Leave'] : [], pieces: autoPieces },
      teleop: {
        loop: loopOf([
          ...L.map(([k, target]) => ({ target, source: coral, n: pos(c[`tele_${k}`]) })),
          { target: 'Algae – net (barge)', source: algae, n: pos(c.net) },
          { target: 'Algae – processor', source: algae, n: pos(c.processor) },
        ]),
        piecesPerCycle: 1,
        pickupTime,
        scoreTime,
        accuracy: 1,
      },
      endgame: ev > 0.2 ? { element: 'Barge', level: climb ? 'Deep cage' : 'Park', success: Math.min(1, climb ? ev / 12 : ev / 2), executeTime: climb ? 7 : 0.5, leaveAt } : null,
    };
  }

  // 2026: fuel into the hub. Preload 8, the rest of auto from the neutral zone.
  const neutral: [string, string] = ['Fuel', 'Neutral zone (recycled)'];
  const autoN = pos(c.auto_fuel);
  const autoPieces: RealRecipe['auto']['pieces'] = [];
  if (autoN > 0.05) autoPieces.push({ target: 'Hub', source: null, count: Math.min(8, autoN) });
  if (autoN > 8) autoPieces.push({ target: 'Hub', source: neutral, count: autoN - 8 });
  // Fuel per trip (both versions): measured on Einstein, attributed teleop fuel per match ÷ tracked trips (roles2026.py:
  // median 50, 23–100). It's the typical load, not capacity (4414 quotes 85+ and averaged 47). Unmeasured: 50.
  const perTrip = s.role?.load ?? 50;
  const l1 = pos(r.end_L1), l2 = pos(r.end_L2), l3 = pos(r.end_L3);
  const ev = 10 * l1 + 20 * l2 + 30 * l3;
  return {
    ...base,
    role: role2026(s),
    auto: { actions: pos(r.auto_tower) >= 0.5 ? ['Auto tower L1'] : [], pieces: autoPieces },
    teleop: {
      loop: pos(c.tele_fuel) > 0.5 ? [{ target: 'Hub', source: neutral, cycles: 1 }] : [],
      piecesPerCycle: perTrip,
      partialLoads: true,
      pickupTime,
      scoreTime,
      accuracy: 1,
    },
    endgame: ev > 0.5 ? { element: 'Tower', level: 'Level 1', success: Math.min(1, ev / 10), executeTime: 3, leaveAt } : null,
  };
}
