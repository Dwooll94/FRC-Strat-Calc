import { useState } from 'react';
import type { ArriveKind, CyclePattern, FeederStation, GameConfig, PatternDefense, PatternWhen, PatternWhenKind, RobotStrategy } from '../types';
import { allSources, type PatternStats, type SimResult } from '../sim';
import { newPattern, uid } from '../presets';
import { Check, IconButton, NumField, SelectField, TextField, arr } from './fields';
import { DriveEditor } from './DriveEditor';
import { ARRIVE_HINT, ARRIVE_OPTIONS } from './FieldMap';
import { DEFAULT_DRIVETRAIN } from '../physics';

interface Props {
  robot: RobotStrategy;
  game: GameConfig;
  result: SimResult;
  onChange: (r: RobotStrategy) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

export function RobotEditor({ robot, game, result, onChange, onDuplicate, onRemove }: Props) {
  const [open, setOpen] = useState(true);
  const { auto, teleop: tp, endgame: eg } = robot;
  const setAuto = (p: Partial<typeof auto>) => onChange({ ...robot, auto: { ...auto, ...p } });
  const setTp = (p: Partial<typeof tp>) => onChange({ ...robot, teleop: { ...tp, ...p } });
  const setEg = (p: Partial<typeof eg>) => onChange({ ...robot, endgame: { ...eg, ...p } });

  const targetOpts = game.targets.map((t) => ({ value: t.id, label: t.name }));
  const sources = allSources(game);
  const sourceOpts = sources.map((s) => ({ value: s.id, label: s.label + (s.supply != null ? ` (${s.supply})` : '') }));
  // "Score into" choices: priority list, a specific target, or pass into another (limited) source.
  const destOpts = [
    { value: '', label: 'Priority list' },
    ...game.targets.map((t) => ({ value: `t:${t.id}`, label: t.name })),
    ...sources.filter((x) => x.supply != null).map((x) => ({ value: `p:${x.id}`, label: `Pass to ${x.label}` })),
  ];
  // "When" choices: targets with active windows and boosts.
  const whenOpts = [
    { value: 'always', label: 'Always' },
    ...game.targets
      .filter((t) => (t.activeWindows ?? []).length > 0)
      .flatMap((t) => [
        { value: `target-active:${t.id}`, label: `While ${t.name} active` },
        { value: `target-inactive:${t.id}`, label: `While ${t.name} inactive` },
        { value: `opp-target-active:${t.id}`, label: `While opponents’ ${t.name} active` },
        { value: `opp-target-inactive:${t.id}`, label: `While opponents’ ${t.name} inactive` },
      ]),
    ...game.boosts.flatMap((b) => [
      { value: `boost-active:${b.id}`, label: `While ${b.name} on` },
      { value: `boost-inactive:${b.id}`, label: `While ${b.name} off` },
    ]),
  ];
  const sourcesFor = (targetId: string) => {
    const tgt = game.targets.find((t) => t.id === targetId);
    return sources.filter((s) => tgt?.pieceTypeIds.includes(s.pieceTypeId));
  };
  const element = game.endgameElements.find((e) => e.id === eg.elementId);
  const drive = robot.drive ?? { ...DEFAULT_DRIVETRAIN, mode: 'manual' as const };
  const fieldMode = drive.mode === 'field';
  const egNeed = result.endgameDrive + eg.executeTime + (element?.acceptsPiece && eg.piecesToBring > 0 ? eg.pieceScoreTime : 0);

  return (
    <article className={`robot-card ${robot.visible ? '' : 'hidden-robot'}`} style={{ ['--robot-color' as string]: `var(--series-${robot.colorSlot + 1})` }}>
      <header className="robot-head">
        <span className="swatch" aria-hidden />
        <TextField value={robot.name} onChange={(v) => onChange({ ...robot, name: v })} className="grow robot-name" />
        <span className="robot-total" title="Expected total">
          {result.total.toFixed(1)}
        </span>
        <IconButton label={robot.visible ? 'Hide on chart' : 'Show on chart'} onClick={() => onChange({ ...robot, visible: !robot.visible })}>
          {robot.visible ? '◉' : '○'}
        </IconButton>
        <IconButton label="Duplicate robot" onClick={onDuplicate}>
          ⧉
        </IconButton>
        <IconButton label="Delete robot" danger onClick={onRemove}>
          ✕
        </IconButton>
        <IconButton label={open ? 'Collapse' : 'Expand'} onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'}
        </IconButton>
      </header>

      {open && (
        <div className="robot-body">
          <DriveEditor drive={drive} legs={result.legs} onChange={(d) => onChange({ ...robot, drive: d })} />

          {/* ---------- AUTO ---------- */}
          <section>
            <h4>
              Autonomous <span className="muted small">({game.autoLength}s)</span>
            </h4>
            {game.autoActions.length > 0 && (
              <div className="row gap wrap">
                {game.autoActions.map((a) => (
                  <Check
                    key={a.id}
                    label={`${a.name} (${a.points})`}
                    checked={auto.actionIds.includes(a.id)}
                    onChange={(on) => setAuto({ actionIds: on ? [...auto.actionIds, a.id] : auto.actionIds.filter((x) => x !== a.id) })}
                  />
                ))}
              </div>
            )}
            {auto.scores.map((s, i) => (
              <div className="row gap auto-row" key={s.id}>
                <NumField label="" min={0} value={s.count} onChange={(v) => setAuto({ scores: arr.set(auto.scores, i, { ...s, count: v }) })} width={44} />
                <SelectField
                  value={s.sourceId ?? ''}
                  options={[{ value: '', label: 'preloaded' }, ...sourcesFor(s.targetId).map((x) => ({ value: x.id, label: `from ${x.label}` }))]}
                  onChange={(v) => setAuto({ scores: arr.set(auto.scores, i, { ...s, sourceId: v || null }) })}
                  hint="Preloads don't use any supply. Pieces picked up during auto (e.g. from the ground) use that source's supply."
                />
                <span className="muted small">→</span>
                <SelectField
                  value={s.targetId}
                  options={targetOpts}
                  onChange={(v) => {
                    const keep = s.sourceId && sourcesFor(v).some((x) => x.id === s.sourceId);
                    setAuto({ scores: arr.set(auto.scores, i, { ...s, targetId: v, sourceId: keep ? s.sourceId : null }) });
                  }}
                />
                <IconButton label="Remove" onClick={() => setAuto({ scores: arr.remove(auto.scores, i) })}>
                  ✕
                </IconButton>
              </div>
            ))}
            <div className="row gap wrap">
              <button
                type="button"
                className="small-btn"
                disabled={!game.targets.length}
                onClick={() => setAuto({ scores: [...auto.scores, { id: uid('as'), targetId: game.targets[0].id, count: 1, sourceId: null }] })}
              >
                + Auto score
              </button>
              <NumField label="Auto accuracy" unit="%" min={0} max={100} value={auto.accuracy} onChange={(v) => setAuto({ accuracy: v })} width={56} />
            </div>
          </section>

          {/* ---------- TELEOP ---------- */}
          <section>
            <h4>Teleop cycles</h4>
            <div className="muted small">
              Cycle patterns run top to bottom. The robot moves to the next one when the current source runs out, its targets are full, it hits its
              cycle cap, or its “When” condition ends. With <strong>Repeat patterns in a loop</strong> on, it goes back to the top after the last one and
              keeps checking the list (waiting for a condition to change if nothing can run); otherwise it stops after the last pattern. A{' '}
              <strong>defense pattern</strong> drives to a spot and defends there for a set time, until its condition ends, or until it leaves for
              endgame; put one last to defend once the robot runs out of pieces or places to score.
            </div>
            {tp.patterns.map((p, i) => (
              <PatternCard
                key={p.id}
                index={i}
                count={tp.patterns.length}
                pattern={p}
                sources={sourceOpts}
                dests={destOpts}
                whens={whenOpts}
                fieldMode={fieldMode}
                throwReach={throwReachOf(sources.find((x) => x.id === p.sourceId))}
                stations={sources.find((x) => x.id === p.sourceId)?.stations ?? []}
                stationUse={stationUse(result, p.id)}
                pieces={result.cycles.reduce((a, c) => (c.patternId === p.id ? a + c.pieces : a), 0)}
                stats={result.patterns.find((x) => x.patternId === p.id)}
                onChange={(np) => setTp({ patterns: arr.set(tp.patterns, i, np) })}
                onMove={(d) => setTp({ patterns: arr.move(tp.patterns, i, d) })}
                onRemove={() => setTp({ patterns: arr.remove(tp.patterns, i) })}
              />
            ))}
            <div className="row gap wrap">
              <button
                type="button"
                className="small-btn"
                disabled={!sources.length}
                onClick={() => {
                  const lastP = [...tp.patterns].reverse().find((x) => !x.defense);
                  const used = new Set(tp.patterns.map((x) => x.sourceId));
                  const src = sources.find((x) => !used.has(x.id)) ?? sources[0];
                  const base = lastP ? { ...lastP, maxCycles: null } : {};
                  setTp({ patterns: [...tp.patterns, newPattern(src.id, { ...base, id: uid('pat'), sourceId: src.id, name: src.label })] });
                }}
              >
                + Cycle pattern
              </button>
              <button
                type="button"
                className="small-btn"
                disabled={!fieldMode}
                title={fieldMode ? 'Drive to a spot and defend there (slows opponents in the Match tab).' : 'Defense needs field drive mode.'}
                onClick={() =>
                  setTp({
                    patterns: [
                      ...tp.patterns,
                      newPattern(sources[0]?.id ?? '', { name: 'Defense', defense: { pos: { x: 4.1, y: 1.2 }, radius: 1.5, delay: 2, duration: null } }),
                    ],
                  })
                }
              >
                + Defense pattern
              </button>
              {tp.patterns.length > 1 && (
                <Check
                  label="Repeat patterns in a loop"
                  checked={!!tp.repeatPatterns}
                  onChange={(v) => setTp({ repeatPatterns: v })}
                  hint="After the last pattern, start again from the first. Give patterns a max-cycles value to alternate (e.g. 2 amp, then 3 speaker, repeat)."
                />
              )}
            </div>
            <div className="grid-fields">
              <NumField
                label="Slowdown / cycle"
                unit="s"
                min={0}
                step={0.1}
                value={tp.cycleSlowdown}
                onChange={(v) => setTp({ cycleSlowdown: v })}
                hint="Each successive cycle (across all patterns) takes this much longer: traffic, defense, fatigue."
              />
              <NumField
                label="Share of limits"
                unit="%"
                min={0}
                max={100}
                value={tp.capacityShare}
                onChange={(v) => setTp({ capacityShare: v })}
                hint="Share of each slot limit and each source's supply available to this robot. Alliance partners use the rest."
              />
            </div>
            <p className="muted small stat-line">
              Simulated {result.cycles.filter((c) => !c.defense).length} cycles, avg {result.avgCycleTime.toFixed(1)}s
              {' '}· total <strong>{result.cycles.reduce((a, c) => (tp.patterns.find((x) => x.id === c.patternId)?.passToSourceId ? a : a + c.pieces), 0).toFixed(1)}</strong> teleop pieces scored
              {result.defendingTime > 0.5 && ` · defending ${result.defendingTime.toFixed(0)}s`}
              {result.idleTime > 0.5 && ` · waiting ${result.idleTime.toFixed(0)}s for conditions`}
              {game.boosts.length > 0 && (
                <>
                  {' '}
                  · boosts triggered: <strong>{result.boostWindows.length}</strong>
                  {result.boostWindows.length > 0 && ` (at ${result.boostWindows.map((w) => `${w.start.toFixed(0)}s`).join(', ')})`}
                </>
              )}
            </p>
            <div className="priority-list">
              <div className="muted small">Scoring priority — fills top-down; moves on when a target is full or hits its cap. Each pattern only uses targets that accept its piece.</div>
              {tp.priorities.map((p, i) => (
                <div className="row gap" key={p.id}>
                  <span className="prio-num">{i + 1}</span>
                  <SelectField value={p.targetId} options={targetOpts} onChange={(v) => setTp({ priorities: arr.set(tp.priorities, i, { ...p, targetId: v }) })} />
                  <NumField
                    label=""
                    placeholder="no cap"
                    min={0}
                    value={p.maxCount}
                    onChange={(v) => setTp({ priorities: arr.set(tp.priorities, i, { ...p, maxCount: v }) })}
                    onClear={() => setTp({ priorities: arr.set(tp.priorities, i, { ...p, maxCount: null }) })}
                    hint="Stop at this many pieces in the target (auto included). Blank = no cap."
                    width={64}
                  />
                  <IconButton label="Move up" onClick={() => setTp({ priorities: arr.move(tp.priorities, i, -1) })}>
                    ↑
                  </IconButton>
                  <IconButton label="Move down" onClick={() => setTp({ priorities: arr.move(tp.priorities, i, 1) })}>
                    ↓
                  </IconButton>
                  <IconButton label="Remove" onClick={() => setTp({ priorities: arr.remove(tp.priorities, i) })}>
                    ✕
                  </IconButton>
                </div>
              ))}
              <button
                type="button"
                className="small-btn"
                disabled={!game.targets.length}
                onClick={() => setTp({ priorities: [...tp.priorities, { id: uid('pr'), targetId: game.targets[0].id, maxCount: null }] })}
              >
                + Target
              </button>
            </div>
          </section>

          {/* ---------- ENDGAME ---------- */}
          <section>
            <h4>
              Endgame <span className="muted small">(last {game.endgameLength}s of teleop)</span>
            </h4>
            <div className="row gap wrap">
              <SelectField
                value={eg.elementId ?? ''}
                options={[{ value: '', label: '— None —' }, ...game.endgameElements.map((e) => ({ value: e.id, label: e.name }))]}
                onChange={(v) => {
                  const el = game.endgameElements.find((e) => e.id === v);
                  setEg({ elementId: v || null, levelId: el?.levels[el.levels.length - 1]?.id ?? null });
                }}
              />
              {element && element.levels.length > 1 && (
                <SelectField
                  value={eg.levelId ?? element.levels[0].id}
                  options={element.levels.map((l) => ({ value: l.id, label: `${l.name} (${l.points})` }))}
                  onChange={(v) => setEg({ levelId: v })}
                />
              )}
            </div>
            {element && (
              <>
                <div className="grid-fields">
                  {fieldMode && element.pos ? (
                    <div className="field">
                      <span className="field-label">Drive to endgame</span>
                      <span className="computed" title="From the field map: worst case from wherever cycling ends.">
                        {result.endgameDrive.toFixed(1)}s (map)
                      </span>
                    </div>
                  ) : (
                    <NumField label="Drive to endgame" unit="s" min={0} step={0.5} value={eg.driveTime} onChange={(v) => setEg({ driveTime: v })} />
                  )}
                  <NumField label="Execute endgame" unit="s" min={0} step={0.5} value={eg.executeTime} onChange={(v) => setEg({ executeTime: v })} />
                  <NumField label="Success rate" unit="%" min={0} max={100} value={eg.successRate} onChange={(v) => setEg({ successRate: v })} />
                  <NumField
                    label="Leave with"
                    unit="s left"
                    min={0}
                    step={0.5}
                    placeholder={`${egNeed.toFixed(1)} (JIT)`}
                    value={eg.leaveAt}
                    onChange={(v) => setEg({ leaveAt: v })}
                    onClear={() => setEg({ leaveAt: null })}
                    hint="When to stop cycling and head to endgame. Blank = just in time (drive + execute)."
                  />
                </div>
                {element.acceptsPiece && (
                  <div className="grid-fields">
                    <NumField
                      label={`Pieces to bring (+${element.piecePoints} each)`}
                      min={0}
                      step={1}
                      value={eg.piecesToBring}
                      onChange={(v) => setEg({ piecesToBring: Math.floor(v) })}
                      hint="Robot does one final pickup for all of these instead of a scoring cycle, then carries them into endgame (e.g. 4 colored discs on the 2013 pyramid). 0 = none."
                    />
                    {eg.piecesToBring > 0 && (
                      <>
                        {sources.filter((x) => x.pieceTypeId === element.pieceTypeId).length > 1 && (
                          <SelectField
                            label="From"
                            value={eg.pieceSourceId ?? sources.find((x) => x.pieceTypeId === element.pieceTypeId)?.id ?? ''}
                            options={sources.filter((x) => x.pieceTypeId === element.pieceTypeId).map((x) => ({ value: x.id, label: x.label }))}
                            onChange={(v) => setEg({ pieceSourceId: v })}
                          />
                        )}
                        <NumField
                          label={fieldMode ? 'Pick them up' : 'Fetch time'}
                          unit="s"
                          min={0}
                          step={0.5}
                          value={eg.pieceFetchTime}
                          onChange={(v) => setEg({ pieceFetchTime: v })}
                          hint={
                            fieldMode
                              ? 'Time to pick up all of them at the source. The drive there comes from the field map.'
                              : 'Drive to the source and pick up all of them, done before leaving for endgame.'
                          }
                        />
                        <NumField label="Fetch accuracy" unit="%" min={0} max={100} value={eg.pieceFetchAccuracy} onChange={(v) => setEg({ pieceFetchAccuracy: v })} />
                        <NumField
                          label="Score them (total)"
                          unit="s"
                          min={0}
                          step={0.5}
                          value={eg.pieceScoreTime}
                          onChange={(v) => setEg({ pieceScoreTime: v })}
                          hint="Total time to score all carried pieces during endgame, on top of execute time."
                        />
                        <NumField label="Score accuracy" unit="%" min={0} max={100} value={eg.pieceScoreAccuracy} onChange={(v) => setEg({ pieceScoreAccuracy: v })} />
                      </>
                    )}
                  </div>
                )}
                {result.endgame && (
                  <p className="muted small stat-line">
                    Leaves at {result.leaveTime.toFixed(1)}s, finishes at {result.endgame.finish.toFixed(1)}s →{' '}
                    <strong>{result.endgame.points.toFixed(1)} pts</strong>
                  </p>
                )}
              </>
            )}
          </section>

          {result.warnings.length > 0 && (
            <ul className="warnings">
              {result.warnings.map((w) => (
                <li key={w}>
                  <span aria-hidden>⚠</span> {w}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </article>
  );
}

/** Longest throw-out distance among a source's stations (or the source itself). */
function throwReachOf(src: { throwDistance?: number | null; stations?: FeederStation[] } | undefined) {
  if (!src) return 0;
  if (src.stations?.length) return Math.max(0, ...src.stations.map((st) => st.throwDistance ?? 0));
  return src.throwDistance ?? 0;
}

/** "Left 6 · Right 4": how often a pattern used each station. */
function stationUse(result: SimResult, patternId: string) {
  const n = new Map<string, number>();
  for (const c of result.cycles) if (c.patternId === patternId && c.station) n.set(c.station, (n.get(c.station) ?? 0) + 1);
  return [...n.entries()].map(([k, v]) => `${k.replace(/^.*\((.*)\)$/, '$1')} ${v}`).join(' · ');
}

const STOP_TEXT: Record<PatternStats['stop'], string> = {
  'source-empty': 'source ran out',
  'targets-full': 'targets full / capped',
  'max-cycles': 'hit cycle cap',
  'out-of-time': 'out of time',
  condition: 'condition ended',
  invalid: 'not used',
};

function PatternCard({
  index,
  count,
  pattern: p,
  sources,
  dests,
  whens,
  fieldMode,
  throwReach,
  stations,
  stationUse,
  pieces,
  stats,
  onChange,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  pattern: CyclePattern;
  sources: { value: string; label: string }[];
  dests: { value: string; label: string }[];
  whens: { value: string; label: string }[];
  fieldMode: boolean;
  throwReach: number;
  stations: FeederStation[];
  stationUse: string;
  /** Simulated pieces scored (or delivered) by this pattern's cycles. */
  pieces: number;
  stats: PatternStats | undefined;
  onChange: (p: CyclePattern) => void;
  onMove: (d: number) => void;
  onRemove: () => void;
}) {
  const set = (patch: Partial<CyclePattern>) => onChange({ ...p, ...patch });
  const base = p.driveToPickup + p.pickupTime + p.driveToScore + p.scoreTime;
  const arriveOpts: { value: '' | ArriveKind; label: string }[] = [{ value: '', label: 'Location default' }, ...ARRIVE_OPTIONS];
  const scoreWord = p.passToSourceId ? 'pass' : 'score';
  const exp = (p.piecesPerCycle * p.pickupAccuracy * p.scoreAccuracy) / 10000;
  const header = (
      <div className="row gap">
        <span className="prio-num">{index + 1}</span>
        <TextField value={p.name} onChange={(v) => set({ name: v })} className="grow" />
        <IconButton label="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
          ↑
        </IconButton>
        <IconButton label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}>
          ↓
        </IconButton>
        <IconButton label="Remove pattern" disabled={count <= 1} onClick={onRemove}>
          ✕
        </IconButton>
      </div>
  );
  const whenField = whens.length > 1 && (
    <SelectField
      label="When"
      value={p.when && p.when.kind !== 'always' ? `${p.when.kind}:${p.when.refId}` : 'always'}
      options={whens}
      onChange={(v) => {
        const [kind, refId] = v.split(':') as [PatternWhenKind, string | undefined];
        set({ when: (kind === 'always' ? { kind } : { kind, refId }) as PatternWhen });
      }}
      hint="Only run this pattern while the condition holds. A cycle only starts if it can finish before the condition changes; a defense stint ends when it changes."
    />
  );
  if (p.defense) {
    const d = p.defense;
    const setD = (patch: Partial<PatternDefense>) => set({ defense: { ...d, ...patch } });
    return (
      <div className="pattern-card">
        {header}
        <div className="row gap wrap">
          <NumField label="Defend at x" unit="m" step={0.1} value={d.pos.x} onChange={(v) => setD({ pos: { ...d.pos, x: v } })} width={56} />
          <NumField label="y" unit="m" step={0.1} value={d.pos.y} onChange={(v) => setD({ pos: { ...d.pos, y: v } })} width={56} />
          <NumField
            label="Radius"
            unit="m"
            min={0}
            step={0.1}
            value={d.radius}
            onChange={(v) => setD({ radius: v })}
            hint="Opposing legs that pass within this distance of the spot while it defends are slowed."
            width={52}
          />
          <NumField
            label="Delay"
            unit="s / opposing cycle"
            min={0}
            step={0.1}
            value={d.delay}
            onChange={(v) => setD({ delay: v })}
            hint="Added to each opposing cycle routed through the spot. Measured on Einstein: 2 s at a 2024 stage-leg choke point; 7 s per trip (the time equivalent of ~22% less fuel) in the 2026 shooting area."
            width={52}
          />
          <NumField
            label="For"
            unit="s"
            min={0}
            step={5}
            placeholder="until condition / endgame"
            value={d.duration}
            onChange={(v) => setD({ duration: v })}
            onClear={() => setD({ duration: null })}
            hint="Seconds to defend after arriving. Blank = until the “When” condition ends or the robot leaves for endgame."
            width={150}
          />
          {whenField}
          <NumField
            label="Stints"
            min={1}
            placeholder="1 per pass"
            value={p.maxCycles}
            onChange={(v) => set({ maxCycles: Math.max(1, Math.floor(v)) })}
            onClear={() => set({ maxCycles: null })}
            hint="Defense stints before moving to the next pattern. Blank = one per pass through the list (with Repeat patterns on, it defends again next pass)."
            width={90}
          />
        </div>
        <p className="muted small stat-line">
          {fieldMode ? (
            <>Position is in this alliance’s own frame, as on the field map (the opponents’ side is the far end).</>
          ) : (
            <span className="bad">Defense needs field drive mode.</span>
          )}
          {stats && stats.cycles > 0 && (
            <>
              {' '}
              · <strong>{stats.cycles}</strong> stint{stats.cycles === 1 ? '' : 's'}
              {stats.start != null && stats.end != null && ` (${stats.start.toFixed(0)}–${stats.end.toFixed(0)}s)`}, then {STOP_TEXT[stats.stop]}
            </>
          )}
        </p>
      </div>
    );
  }
  return (
    <div className="pattern-card">
      {header}
      <div className="row gap wrap">
        <SelectField label="Pick up from" value={p.sourceId} options={sources} onChange={(v) => set({ sourceId: v })} />
        <SelectField
          label="Then"
          value={p.passToSourceId ? `p:${p.passToSourceId}` : p.targetId ? `t:${p.targetId}` : ''}
          options={dests}
          onChange={(v) =>
            set({ targetId: v.startsWith('t:') ? v.slice(2) : null, passToSourceId: v.startsWith('p:') ? v.slice(2) : null })
          }
          hint="Score via the priority list, score into one target (e.g. amp-only), or pass the pieces into another source to stockpile them closer (2026 alliance zone, 2024 wing)."
        />
        {whenField}
        <Check
          label="Partial loads OK"
          checked={!!p.partialLoads}
          onChange={(v) => set({ partialLoads: v })}
          hint="Pickup and scoring time scale with the pieces actually handled, and if a full load won't fit before a condition change or leaving for endgame, the robot takes a smaller one. Good for density-based pickup (2026 fuel); leave off for one-piece cycles."
        />
        <NumField
          label="Max cycles"
          min={0}
          placeholder="until empty"
          value={p.maxCycles}
          onChange={(v) => set({ maxCycles: Math.floor(v) })}
          onClear={() => set({ maxCycles: null })}
          hint="Move to the next pattern after this many cycles. Blank = keep going until the source runs out or targets fill."
          width={90}
        />
      </div>
      {fieldMode && (
        <div className="row gap wrap">
          {stations.length > 1 && (
            <SelectField
              label="Station"
              value={p.stationId && stations.some((st) => st.id === p.stationId) ? p.stationId : ''}
              options={[{ value: '', label: 'Fastest available' }, ...stations.map((st) => ({ value: st.id, label: st.name }))]}
              onChange={(v) => set({ stationId: v || null })}
              hint="Fastest available = whichever station gets the robot back scoring soonest, counting the drive and any wait for a free spot (partners in a Match)."
            />
          )}
          {throwReach > 0 && (
            <Check
              label={`Grab it off the floor (thrown out ≤ ${throwReach} m)`}
              checked={!!p.pickupFromFloor}
              onChange={(v) => set({ pickupFromFloor: v })}
              hint="Needs a ground intake. The human player throws / rolls the piece out toward the robot, so it meets the piece up to that far from the station, usually driving through."
            />
          )}
          <SelectField
            label="Arrive at pickup"
            value={p.pickupArrive ?? ''}
            options={arriveOpts}
            onChange={(v) => set({ pickupArrive: v || null })}
            hint={ARRIVE_HINT}
          />
          <SelectField
            label={`Where to ${scoreWord}`}
            value={p.scoreFrom ?? 'target'}
            options={[
              { value: 'target', label: p.passToSourceId ? 'At the pass destination' : 'At the target spot' },
              { value: 'pickup', label: 'Right where it picked up' },
              { value: 'custom', label: 'Custom spot' },
            ]}
            onChange={(v) => set({ scoreFrom: v as CyclePattern['scoreFrom'], scoreFromPos: v === 'custom' ? (p.scoreFromPos ?? { x: 4, y: 4 }) : p.scoreFromPos })}
            hint="Shooters can score from range; a full-court shooter scores right at the feeder; passing robots lob from midfield."
          />
          {p.scoreFrom === 'custom' && (
            <>
              <NumField label="x" unit="m" min={0} step={0.1} value={p.scoreFromPos?.x ?? 4} onChange={(v) => set({ scoreFromPos: { x: v, y: p.scoreFromPos?.y ?? 4 } })} width={56} />
              <NumField label="y" unit="m" min={0} step={0.1} value={p.scoreFromPos?.y ?? 4} onChange={(v) => set({ scoreFromPos: { x: p.scoreFromPos?.x ?? 4, y: v } })} width={56} />
            </>
          )}
          <SelectField
            label={`Arrive to ${scoreWord}`}
            value={p.scoreArrive ?? ''}
            options={arriveOpts}
            onChange={(v) => set({ scoreArrive: v || null })}
            hint={ARRIVE_HINT}
          />
        </div>
      )}
      <div className="grid-fields">
        <NumField label="Pieces / cycle" min={0} value={p.piecesPerCycle} onChange={(v) => set({ piecesPerCycle: v })} />
        {!fieldMode && <NumField label="Drive to pickup" unit="s" min={0} step={0.5} value={p.driveToPickup} onChange={(v) => set({ driveToPickup: v })} />}
        <NumField
          label="Line up & pick up (all)"
          unit="s"
          min={0}
          step={0.5}
          value={p.pickupTime}
          onChange={(v) => set({ pickupTime: v })}
          hint="Total time to collect the whole load. For ground/recycled pieces, estimate from piece density on the field."
        />
        {!fieldMode && (
          <NumField
            label={p.passToSourceId ? 'Drive to pass spot' : 'Drive to score'}
            unit="s"
            min={0}
            step={0.5}
            value={p.driveToScore}
            onChange={(v) => set({ driveToScore: v })}
          />
        )}
        <NumField
          label={p.passToSourceId ? 'Pass all pieces' : 'Score all pieces'}
          unit="s"
          min={0}
          step={0.5}
          value={p.scoreTime}
          onChange={(v) => set({ scoreTime: v })}
        />
        <NumField label="Pickup accuracy" unit="%" min={0} max={100} value={p.pickupAccuracy} onChange={(v) => set({ pickupAccuracy: v })} />
        <NumField
          label={p.passToSourceId ? 'Pass accuracy' : 'Scoring accuracy'}
          unit="%"
          min={0}
          max={100}
          value={p.scoreAccuracy}
          onChange={(v) => set({ scoreAccuracy: v })}
        />
      </div>
      <p className="muted small stat-line">
        {fieldMode && stats && stats.cycles > 0 ? (
          <>
            Avg cycle <strong>{stats.avgCycleTime.toFixed(1)}s</strong> (driving {(stats.drive / stats.cycles).toFixed(1)}s)
          </>
        ) : fieldMode ? (
          <>Handling {(p.pickupTime + p.scoreTime).toFixed(1)}s + driving</>
        ) : (
          <>
            Base cycle <strong>{base.toFixed(1)}s</strong>
          </>
        )}{' '}
        · {exp.toFixed(2)} expected pieces/cycle{p.passToSourceId ? ' delivered' : ''}
        {stats && (
          <>
            {' '}
            · <strong>{stats.cycles}</strong> cycles
            {stats.start != null && stats.end != null && ` (${stats.start.toFixed(0)}–${stats.end.toFixed(0)}s)`}, then {STOP_TEXT[stats.stop]}
            {stationUse && ` · stations: ${stationUse}`}
            {stats.cycles > 0 && !p.defense && (
              <>
                {' '}
                · total <strong>{pieces.toFixed(1)}</strong> pieces{p.passToSourceId ? ' delivered' : ''}
              </>
            )}
          </>
        )}
      </p>
    </div>
  );
}
