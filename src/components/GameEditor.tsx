import { Fragment, useState } from 'react';
import type { FeederStation, GameConfig, GamePieceType, PieceSource, RankingPointGoal, RpConditionType, ScoringMethod, ScoringTarget } from '../types';
import { PRESETS, newEndgame, newPieceType, newSource, newTarget, uid } from '../presets';
import { Check, IconButton, NumField, SelectField, TextField, arr } from './fields';
import { FieldMap } from './FieldMap';

const METHOD_OPTIONS: { value: ScoringMethod; label: string }[] = [
  { value: 'place', label: 'Pick & place' },
  { value: 'shoot', label: 'Shoot & score' },
];

interface Props {
  game: GameConfig;
  onChange: (g: GameConfig) => void;
  onTargetAdded: (t: ScoringTarget) => void;
  onLoadPreset: (key: string) => void;
}

export function GameEditor({ game, onChange, onTargetAdded, onLoadPreset }: Props) {
  const [preset, setPreset] = useState(PRESETS[0].key);
  const set = <K extends keyof GameConfig>(k: K, v: GameConfig[K]) => onChange({ ...game, [k]: v });
  const T = game.autoLength + game.teleopLength;
  const eg = Math.min(game.endgameLength, game.teleopLength);

  return (
    <div className="game-editor">
      <section className="panel">
        <div className="panel-head">
          <h2>Game basics</h2>
          <div className="row gap">
            <SelectField value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p.key, label: p.label }))} />
            <button
              type="button"
              onClick={() => {
                if (confirm('Replace the current game AND robots with this preset?')) onLoadPreset(preset);
              }}
            >
              Load preset
            </button>
          </div>
        </div>
        <TextField label="Game name" value={game.name} onChange={(v) => set('name', v)} className="wide" />

        <h3>Match timing</h3>
        <div className="row gap wrap">
          <NumField label="Autonomous" unit="s" min={0} value={game.autoLength} onChange={(v) => set('autoLength', v)} />
          <NumField label="Teleop (total, incl. endgame)" unit="s" min={1} value={game.teleopLength} onChange={(v) => set('teleopLength', v)} />
          <NumField
            label="Endgame (last part of teleop)"
            unit="s"
            min={0}
            max={game.teleopLength}
            value={game.endgameLength}
            onChange={(v) => set('endgameLength', v)}
          />
        </div>
        <div className="timeline" aria-label="Match timeline">
          <div className="tl-seg tl-auto" style={{ flex: game.autoLength }}>
            Auto {game.autoLength}s
          </div>
          <div className="tl-seg tl-teleop" style={{ flex: game.teleopLength - eg }}>
            Teleop
          </div>
          <div className="tl-seg tl-endgame" style={{ flex: eg }}>
            Endgame {eg}s
          </div>
        </div>
        <div className="tl-brace" style={{ marginLeft: `${(game.autoLength / T) * 100}%` }}>
          └ Teleop {game.teleopLength}s — endgame is the final {eg}s <em>of</em> teleop, not extra time ┘
        </div>
        <p className="muted small">
          Total match: {T}s. Endgame starts at {T - eg}s ({eg}s remaining).
        </p>
        <Check
          label="Endgame actions can't start until the endgame period begins"
          checked={game.endgameRestricted}
          onChange={(v) => set('endgameRestricted', v)}
          hint="Robots may drive to the endgame area early, but climbing/scoring the endgame element waits for the endgame period."
        />
        <h3>Robot rules</h3>
        <NumField
          label="Max pieces a robot can hold"
          min={1}
          placeholder="no limit"
          value={game.maxPiecesHeld}
          onChange={(v) => set('maxPiecesHeld', Math.max(1, Math.floor(v)))}
          onClear={() => set('maxPiecesHeld', null)}
          hint="Rule limit on pieces controlled at once (2023/2024 = 1). Caps every robot's pieces per cycle and pieces carried to endgame."
          width={90}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Game pieces &amp; limits</h2>
          <button type="button" onClick={() => set('pieceTypes', [...game.pieceTypes, newPieceType(`Game piece ${game.pieceTypes.length + 1}`)])}>
            + Add game piece
          </button>
        </div>
        <div className="limit-explainer">
          <div>
            <strong>Slot-limited</strong> — the goal fills up (2023 grid, 2025 reef L2–L4). Set a <em>slot limit</em> on the scoring target.
          </div>
          <div>
            <strong>Piece-limited</strong> — the alliance runs out of game pieces (2013 feeder station, ground pieces). Set a <em>supply</em> on that
            source.
          </div>
          <div>
            <strong>Unlimited / recycling</strong> — pieces come back into play (2022, 2026). Leave both blank, and estimate pickup time from piece density.
            A practical time limit (2025 L1) needs no limit: cycle times already handle it.
          </div>
        </div>
        <div className="card-list">
          {game.pieceTypes.map((p, i) => (
            <PieceCard
              key={p.id}
              piece={p}
              canRemove={game.pieceTypes.length > 1}
              onChange={(np) => set('pieceTypes', arr.set(game.pieceTypes, i, np))}
              onRemove={() => set('pieceTypes', arr.remove(game.pieceTypes, i))}
            />
          ))}
        </div>
        <p className="muted small">
          A game piece can come from several <strong>sources</strong> (feeder station, ground, …), each with its own supply. Robots pick a source for each cycle
          pattern, so a robot with a good ground intake can clear the ground first, then switch to the feeder. Supply is used up at pickup, so misses still use
          it. Auto pieces use a source's supply unless they're marked as preloads.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Scoring targets</h2>
          <button
            type="button"
            onClick={() => {
              const t = newTarget({ pieceTypeIds: game.pieceTypes.map((p) => p.id) });
              onChange({ ...game, targets: [...game.targets, t] });
              onTargetAdded(t);
            }}
          >
            + Add target
          </button>
        </div>
        <p className="muted small">Anything a game piece is scored into during auto/teleop. Each level of a multi-level goal can be its own target.</p>
        <div className="card-list">
          {game.targets.map((t, i) => (
            <TargetCard
              key={t.id}
              targets={game.targets}
              target={t}
              pieceTypes={game.pieceTypes}
              onChange={(nt) => set('targets', arr.set(game.targets, i, nt))}
              onRemove={() => set('targets', arr.remove(game.targets, i))}
              onMove={(d) => set('targets', arr.move(game.targets, i, d))}
            />
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Set bonuses</h2>
          <button
            type="button"
            disabled={!game.targets.length}
            onClick={() =>
              set('setBonuses', [...game.setBonuses, { id: uid('set'), name: 'New set bonus', parts: [{ targetId: game.targets[0].id, count: 3 }], points: 5 }])
            }
          >
            + Add set bonus
          </button>
        </div>
        <p className="muted small">
          Points for completing a combination of pieces (2023 links, 2011 logos). Each set needs every part below; sets completed = the smallest of
          (pieces in target ÷ count). Example: a 2023 top-row link = 2 × top cone + 1 × top cube, so a cube-only robot can't make one alone.
        </p>
        <div className="card-list">
          {game.setBonuses.map((b, i) => {
            const upd = (nb: typeof b) => set('setBonuses', arr.set(game.setBonuses, i, nb));
            return (
              <div className="card" key={b.id}>
                <div className="row gap">
                  <TextField value={b.name} onChange={(v) => upd({ ...b, name: v })} className="grow" />
                  <NumField label="" unit="pts / set" value={b.points} onChange={(v) => upd({ ...b, points: v })} width={56} />
                  <IconButton label="Remove set bonus" danger onClick={() => set('setBonuses', arr.remove(game.setBonuses, i))}>
                    ✕
                  </IconButton>
                </div>
                {b.parts.map((part, pi) => (
                  <div className="row gap" key={pi}>
                    <span className="muted small">{pi === 0 ? 'Needs' : '+'}</span>
                    <NumField label="" min={1} value={part.count} onChange={(v) => upd({ ...b, parts: arr.set(b.parts, pi, { ...part, count: v }) })} width={48} />
                    <span className="muted small">×</span>
                    <SelectField
                      value={part.targetId}
                      options={game.targets.map((tg) => ({ value: tg.id, label: tg.name }))}
                      onChange={(v) => upd({ ...b, parts: arr.set(b.parts, pi, { ...part, targetId: v }) })}
                    />
                    <IconButton label="Remove part" disabled={b.parts.length <= 1} onClick={() => upd({ ...b, parts: arr.remove(b.parts, pi) })}>
                      ✕
                    </IconButton>
                  </div>
                ))}
                <div>
                  <button
                    type="button"
                    className="small-btn"
                    onClick={() => upd({ ...b, parts: [...b.parts, { targetId: game.targets[0]?.id ?? '', count: 1 }] })}
                  >
                    + Part
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Endgame elements</h2>
          <button type="button" onClick={() => set('endgameElements', [...game.endgameElements, newEndgame()])}>
            + Add endgame
          </button>
        </div>
        <p className="muted small">
          Climbs, parking, etc. Add levels for multi-level climbs. Enable “+ game piece” for things like the 2013 pyramid goal or 2024 trap, where the robot must
          hold a piece when it leaves for endgame.
        </p>
        <div className="card-list">
          {game.endgameElements.map((e, i) => (
            <div className="card" key={e.id}>
              <div className="row gap">
                <TextField value={e.name} onChange={(v) => set('endgameElements', arr.set(game.endgameElements, i, { ...e, name: v }))} className="grow" />
                <IconButton label="Remove endgame element" danger onClick={() => set('endgameElements', arr.remove(game.endgameElements, i))}>
                  ✕
                </IconButton>
              </div>
              <table className="mini">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th>Points</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {e.levels.map((l, li) => {
                    const upd = (nl: typeof l) => set('endgameElements', arr.set(game.endgameElements, i, { ...e, levels: arr.set(e.levels, li, nl) }));
                    return (
                      <tr key={l.id}>
                        <td>
                          <TextField value={l.name} onChange={(v) => upd({ ...l, name: v })} />
                        </td>
                        <td>
                          <NumField label="" value={l.points} onChange={(v) => upd({ ...l, points: v })} width={70} />
                        </td>
                        <td>
                          <IconButton
                            label="Remove level"
                            disabled={e.levels.length <= 1}
                            onClick={() => set('endgameElements', arr.set(game.endgameElements, i, { ...e, levels: arr.remove(e.levels, li) }))}
                          >
                            ✕
                          </IconButton>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="row gap wrap">
                <button
                  type="button"
                  className="small-btn"
                  onClick={() =>
                    set(
                      'endgameElements',
                      arr.set(game.endgameElements, i, { ...e, levels: [...e.levels, { id: uid('lvl'), name: `Level ${e.levels.length + 1}`, points: 0 }] }),
                    )
                  }
                >
                  + Level
                </button>
                <Check
                  label="+ game piece (climb & score)"
                  checked={e.acceptsPiece}
                  onChange={(v) =>
                    set('endgameElements', arr.set(game.endgameElements, i, { ...e, acceptsPiece: v, pieceTypeId: e.pieceTypeId ?? game.pieceTypes[0]?.id ?? null }))
                  }
                />
                {e.acceptsPiece && game.pieceTypes.length > 1 && (
                  <SelectField
                    value={e.pieceTypeId ?? game.pieceTypes[0].id}
                    options={game.pieceTypes.map((p) => ({ value: p.id, label: p.name }))}
                    onChange={(v) => set('endgameElements', arr.set(game.endgameElements, i, { ...e, pieceTypeId: v }))}
                  />
                )}
                {e.acceptsPiece && (
                  <NumField
                    label="Piece points"
                    value={e.piecePoints}
                    onChange={(v) => set('endgameElements', arr.set(game.endgameElements, i, { ...e, piecePoints: v }))}
                    width={70}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Field map</h2>
        </div>
        <p className="muted small">
          Where robots pick up, score and do endgame. Robots set to <strong>field drive</strong> get their drive times from these distances,
          their drivetrain physics and how they arrive at each spot. Drag markers to move them; spots shared by several items move together
          (edit x/y in the table to split them). Positions are from your alliance's point of view.
        </p>
        <FieldMap game={game} onChange={onChange} />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Boost windows</h2>
          <button
            type="button"
            disabled={game.targets.length === 0}
            onClick={() =>
              set('boosts', [
                ...game.boosts,
                {
                  id: uid('boost'),
                  name: 'New boost',
                  chargeTargetId: game.targets[game.targets.length - 1].id,
                  chargeCount: 2,
                  boostedTargetId: game.targets[0].id,
                  boostedPoints: 5,
                  duration: 10,
                  maxPieces: null,
                },
              ])
            }
          >
            + Add boost
          </button>
        </div>
        <p className="muted small">
          Timed bonuses like 2024 amplification: scoring enough teleop pieces into one target opens a window where another target is worth more. Robots
          charge it with cycle patterns that score into the charge target; give shooters a “while boosted” pattern so they line up for a banked window.
        </p>
        <div className="card-list">
          {game.boosts.map((b, i) => {
            const upd = (nb: typeof b) => set('boosts', arr.set(game.boosts, i, nb));
            const opts = game.targets.map((tg) => ({ value: tg.id, label: tg.name }));
            return (
              <div className="card" key={b.id}>
                <div className="row gap">
                  <TextField value={b.name} onChange={(v) => upd({ ...b, name: v })} className="grow" />
                  <IconButton label="Remove boost" danger onClick={() => set('boosts', arr.remove(game.boosts, i))}>
                    ✕
                  </IconButton>
                </div>
                <div className="row gap wrap">
                  <NumField label="Score" min={1} value={b.chargeCount} onChange={(v) => upd({ ...b, chargeCount: v })} width={48} />
                  <SelectField label="pieces in" value={b.chargeTargetId} options={opts} onChange={(v) => upd({ ...b, chargeTargetId: v })} />
                </div>
                <div className="row gap wrap">
                  <SelectField label="then" value={b.boostedTargetId} options={opts} onChange={(v) => upd({ ...b, boostedTargetId: v })} />
                  <NumField label="is worth" unit="pts each" value={b.boostedPoints} onChange={(v) => upd({ ...b, boostedPoints: v })} width={48} />
                </div>
                <div className="row gap wrap">
                  <NumField label="for" unit="s" min={0} value={b.duration} onChange={(v) => upd({ ...b, duration: v })} width={48} />
                  <NumField
                    label="or until"
                    unit="pieces"
                    min={1}
                    placeholder="∞"
                    value={b.maxPieces}
                    onChange={(v) => upd({ ...b, maxPieces: v })}
                    onClear={() => upd({ ...b, maxPieces: null })}
                    width={48}
                  />
                </div>
                <Check
                  label="Banked until a robot lines up (human player presses the button)"
                  checked={b.trigger === 'staged'}
                  onChange={(v) => upd({ ...b, trigger: v ? 'staged' : 'charged' })}
                  hint="Off: the window opens the moment it is charged. On: it stays banked until a robot with a “while boosted” pattern reaches the boosted target, and opens as that piece scores. Charging pauses while banked or open."
                />
              </div>
            );
          })}
        </div>
      </section>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Auto actions</h2>
            <button type="button" onClick={() => set('autoActions', [...game.autoActions, { id: uid('act'), name: 'New action', points: 2 }])}>
              + Add
            </button>
          </div>
          <p className="muted small">One-time auto points not tied to a game piece (leave/taxi/mobility, auto balance).</p>
          <table className="mini">
            <tbody>
              {game.autoActions.map((a, i) => (
                <tr key={a.id}>
                  <td>
                    <TextField value={a.name} onChange={(v) => set('autoActions', arr.set(game.autoActions, i, { ...a, name: v }))} />
                  </td>
                  <td>
                    <NumField label="" unit="pts" value={a.points} onChange={(v) => set('autoActions', arr.set(game.autoActions, i, { ...a, points: v }))} width={70} />
                  </td>
                  <td>
                    <IconButton label="Remove action" danger onClick={() => set('autoActions', arr.remove(game.autoActions, i))}>
                      ✕
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Ranking point goals</h2>
            <button
              type="button"
              onClick={() =>
                set('rankingPoints', [
                  ...game.rankingPoints,
                  { id: uid('rp'), name: 'New RP', conditions: [{ id: uid('rpc'), type: 'pieces', targetIds: game.targets.map((t) => t.id), bonusIds: [], min: 10 }] },
                ])
              }
            >
              + Add RP
            </button>
          </div>
          <p className="muted small">
            Evaluated per robot on page 2, and for the whole alliance on the Match page. All conditions must be met. Use robot priority caps to test “suboptimal scoring for RP” strategies (2025).
          </p>
          <NumField
            label="RP for a win"
            min={0}
            step={1}
            value={game.winRankingPoints ?? 2}
            onChange={(v) => set('winRankingPoints', v)}
            hint="Ranking points for winning a match on the Match page (a tie earns half). 2 through 2024, 3 from 2025."
            width={56}
          />
          <div className="card-list">
            {game.rankingPoints.map((r, i) => (
              <RpCard
                key={r.id}
                rp={r}
                game={game}
                onChange={(nr) => set('rankingPoints', arr.set(game.rankingPoints, i, nr))}
                onRemove={() => set('rankingPoints', arr.remove(game.rankingPoints, i))}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/** Feeder stations of one source: several spots sharing its supply, each with its own lanes. */
function StationList({ source: src, onChange }: { source: PieceSource; onChange: (s: PieceSource) => void }) {
  const stations = src.stations ?? [];
  const setSt = (i: number, patch: Partial<FeederStation>) => onChange({ ...src, stations: arr.set(stations, i, { ...stations[i], ...patch }) });
  const newStation = (n: number): FeederStation => ({ id: uid('st'), name: `Station ${n}`, lanes: 1, arrive: src.arrive, throwDistance: src.throwDistance ?? null });
  const split = () => {
    // First split: the source's own spot becomes station 1.
    if (stations.length === 0) onChange({ ...src, pos: null, stations: [{ ...newStation(1), pos: src.pos ?? null }, newStation(2)] });
    else onChange({ ...src, stations: [...stations, newStation(stations.length + 1)] });
  };
  const remove = (i: number) => {
    if (stations.length > 1) return onChange({ ...src, stations: arr.remove(stations, i) });
    // Last station: fold its spot back into the source.
    const st = stations[0];
    onChange({ ...src, stations: undefined, pos: st.pos ?? null, arrive: st.arrive, throwDistance: st.throwDistance ?? null });
  };
  return (
    <div className="station-list">
      {stations.map((st, i) => (
        <div className="row gap wrap station-row" key={st.id}>
          <span className="muted small">↳</span>
          <TextField value={st.name} onChange={(v) => setSt(i, { name: v })} />
          <NumField
            label="Robots at once"
            min={1}
            step={1}
            value={st.lanes ?? 1}
            onChange={(v) => setSt(i, { lanes: Math.max(1, Math.round(v)) })}
            hint="How many robots this station can serve at the same time (double-wide = 2). Matters when alliance partners use it in a Match."
            width={44}
          />
          <Check
            label="Floor pickups tie it up"
            checked={!!st.throwOccupies}
            onChange={(v) => setSt(i, { throwOccupies: v })}
            hint="If pieces are thrown / roll out of the station, does a robot grabbing one off the floor still block a spot at the station? Off = it doesn't, so partners can feed at the same time."
          />
          <IconButton label={stations.length > 1 ? 'Remove station' : 'Merge back into one spot'} onClick={() => remove(i)}>
            ✕
          </IconButton>
        </div>
      ))}
      <button
        type="button"
        className="small-btn link-btn"
        onClick={split}
        title="Several feeder stations sharing this source's supply (2025: two coral stations; 2013: a double-wide and a single-wide feeder). Place each on the field map."
      >
        {stations.length ? '+ Station' : '+ Split into stations'}
      </button>
    </div>
  );
}

function PieceCard({ piece: p, canRemove, onChange, onRemove }: { piece: GamePieceType; canRemove: boolean; onChange: (p: GamePieceType) => void; onRemove: () => void }) {
  return (
    <div className="card">
      <div className="row gap">
        <TextField value={p.name} onChange={(v) => onChange({ ...p, name: v })} className="grow" />
        <IconButton label="Remove game piece" danger disabled={!canRemove} onClick={onRemove}>
          ✕
        </IconButton>
      </div>
      <table className="mini">
        <thead>
          <tr>
            <th>Source</th>
            <th title="Pieces available to one alliance from this source over the whole match. Blank = unlimited / recycled.">Supply per alliance</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {p.sources.map((src, si) => (
            <Fragment key={src.id}>
            <tr>
              <td>
                <TextField value={src.name} onChange={(v) => onChange({ ...p, sources: arr.set(p.sources, si, { ...src, name: v }) })} />
              </td>
              <td>
                <NumField
                  label=""
                  min={0}
                  placeholder="∞ unlimited"
                  value={src.supply}
                  onChange={(v) => onChange({ ...p, sources: arr.set(p.sources, si, { ...src, supply: v }) })}
                  onClear={() => onChange({ ...p, sources: arr.set(p.sources, si, { ...src, supply: null }) })}
                  width={110}
                />
              </td>
              <td>
                <IconButton label="Remove source" disabled={p.sources.length <= 1} onClick={() => onChange({ ...p, sources: arr.remove(p.sources, si) })}>
                  ✕
                </IconButton>
              </td>
            </tr>
            <tr>
              <td colSpan={3}>
                <StationList source={src} onChange={(ns) => onChange({ ...p, sources: arr.set(p.sources, si, ns) })} />
              </td>
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
      <div className="row gap wrap">
        <button type="button" className="small-btn" onClick={() => onChange({ ...p, sources: [...p.sources, newSource(p.sources.length ? 'Ground' : 'Feeder station')] })}>
          + Source
        </button>
        <NumField
          label="Max held per robot"
          min={1}
          placeholder="no limit"
          value={p.maxHeld ?? null}
          onChange={(v) => onChange({ ...p, maxHeld: Math.max(1, Math.floor(v)) })}
          onClear={() => onChange({ ...p, maxHeld: null })}
          hint="Rule limit on how many of this piece a robot may hold at once (2025: 1 coral and 1 algae). Use the game-wide limit in Game basics for a total cap (2024: 1)."
          width={80}
        />
      </div>
    </div>
  );
}

function TargetCard({
  target: t,
  targets,
  pieceTypes,
  onChange,
  onRemove,
  onMove,
}: {
  target: ScoringTarget;
  targets: ScoringTarget[];
  pieceTypes: GamePieceType[];
  onChange: (t: ScoringTarget) => void;
  onRemove: () => void;
  onMove: (d: number) => void;
}) {
  const accepted = pieceTypes.filter((p) => t.pieceTypeIds.includes(p.id));
  const supplyLimited = accepted.length > 0 && accepted.every((p) => p.sources.every((s) => s.supply != null));
  const limits = [t.capacity != null && `${t.capacity} slots`, supplyLimited && 'game piece supply'].filter(Boolean);
  const set = <K extends keyof ScoringTarget>(k: K, v: ScoringTarget[K]) => onChange({ ...t, [k]: v });
  return (
    <div className="card">
      <div className="row gap">
        <TextField value={t.name} onChange={(v) => set('name', v)} className="grow" />
        <IconButton label="Move up" onClick={() => onMove(-1)}>
          ↑
        </IconButton>
        <IconButton label="Move down" onClick={() => onMove(1)}>
          ↓
        </IconButton>
        <IconButton label="Remove target" danger onClick={onRemove}>
          ✕
        </IconButton>
      </div>
      <div className="row gap wrap">
        <SelectField label="Method" value={t.method} options={METHOD_OPTIONS} onChange={(v) => set('method', v)} />
      </div>
      {pieceTypes.length > 1 && (
        <div className="row gap wrap accepts">
          <span className="field-label">Accepts</span>
          {pieceTypes.map((p) => {
            const on = t.pieceTypeIds.includes(p.id);
            return (
              <Check
                key={p.id}
                label={p.name}
                checked={on}
                onChange={(v) => {
                  const ids = v ? [...t.pieceTypeIds, p.id] : t.pieceTypeIds.filter((x) => x !== p.id);
                  if (ids.length) set('pieceTypeIds', ids);
                }}
              />
            );
          })}
        </div>
      )}
      <p className="muted small">
        {limits.length ? `Limited by: ${limits.join(' + ')}.` : 'Unlimited (no slot limit, and at least one unlimited source).'}
        {t.capacity != null && ' Put higher-value levels earlier in a robot’s priority list so points descend as slots fill.'}
      </p>
      <div className="row gap wrap">
        <NumField label="Auto pts" value={t.autoPoints} onChange={(v) => set('autoPoints', v)} width={64} />
        <NumField label="Teleop pts" value={t.teleopPoints} onChange={(v) => set('teleopPoints', v)} width={64} />
        <NumField
          label="Opp. gets"
          min={0}
          value={t.opponentPoints ?? 0}
          onChange={(v) => set('opponentPoints', v)}
          hint="Points the other alliance can expect per piece scored here — e.g. 2025 processor gives their human player an algae worth 4 in their net. Shown as 'Opp. gets' and 'Net' in results."
          width={64}
        />
        <NumField
          label="Slot limit"
          value={t.capacity}
          min={0}
          placeholder="∞"
          onChange={(v) => set('capacity', v)}
          onClear={() => set('capacity', null)}
          hint="Max pieces this target holds per alliance (2023 grid, 2025 L2–L4). Blank = unlimited."
          width={64}
        />
      </div>
      <details>
        <summary>Advanced timing</summary>
        <div className="row gap wrap">
          <NumField
            label="Extra score time"
            unit="s/piece"
            step={0.1}
            value={t.scoreTimeAdjust}
            onChange={(v) => set('scoreTimeAdjust', v)}
            hint="Added to every robot's scoring step for each piece scored here (e.g. top level takes longer to reach)."
            width={64}
          />
          <NumField
            label="Fill penalty"
            unit="s per piece in target"
            step={0.01}
            min={0}
            value={t.fillPenalty}
            onChange={(v) => set('fillPenalty', v)}
            hint="Cycles get longer as this target fills (remaining open slots are farther away / harder to reach, like the 2023 grid)."
            width={64}
          />
        </div>
        <div className="row gap wrap">
          <SelectField
            label="Needs a piece already in"
            value={t.needs?.targetId ?? ''}
            options={[{ value: '', label: 'nothing' }, ...targets.filter((x) => x.id !== t.id).map((x) => ({ value: x.id, label: x.name }))]}
            onChange={(v) => set('needs', v ? { open: 0, ...t.needs, targetId: v } : null)}
          />
          {t.needs && (
            <>
              <NumField
                label="Open at start"
                min={0}
                value={t.needs.open}
                onChange={(v) => set('needs', { ...t.needs!, open: v })}
                hint="Slots usable without the other piece (2019 cargo ship bays with a null hatch panel)."
                width={64}
              />
              <Check
                label="Auto pieces don't open a slot"
                checked={!!t.needs.teleopOnly}
                onChange={(v) => set('needs', { ...t.needs!, teleopOnly: v })}
              />
            </>
          )}
        </div>
        <WindowsField value={t.activeWindows ?? null} onChange={(w) => set('activeWindows', w)} />
        {(t.activeWindows?.length ?? 0) > 0 && (
          <WindowsField
            label="Opponents’ active windows (match s) — blank = same as ours"
            placeholder="same as ours"
            hint="When the other alliance's copy of this target is active, if different (2026: the hub alternates shifts). Used by “while opponents’ … active” conditions and by the blue side in the Match tab."
            value={t.opponentActiveWindows ?? null}
            onChange={(w) => set('opponentActiveWindows', w)}
          />
        )}
      </details>
      {(t.activeWindows?.length ?? 0) > 0 && (
        <p className="muted small">
          Only active during {fmtWindows(t.activeWindows!)} s of the match
          {(t.opponentActiveWindows?.length ?? 0) > 0 && ` (opponents: ${fmtWindows(t.opponentActiveWindows!)} s)`}. Robots holding pieces wait for it to reopen.
        </p>
      )}
    </div>
  );
}

function RpCard({ rp, game, onChange, onRemove }: { rp: RankingPointGoal; game: GameConfig; onChange: (r: RankingPointGoal) => void; onRemove: () => void }) {
  return (
    <div className="card">
      <div className="row gap">
        <TextField value={rp.name} onChange={(v) => onChange({ ...rp, name: v })} className="grow" />
        <IconButton label="Remove RP" danger onClick={onRemove}>
          ✕
        </IconButton>
      </div>
      {rp.conditions.map((c, i) => {
        const upd = (nc: typeof c) => onChange({ ...rp, conditions: arr.set(rp.conditions, i, nc) });
        return (
          <div className="rp-cond" key={c.id}>
            <div className="row gap wrap">
              <SelectField<RpConditionType>
                value={c.type}
                options={[
                  { value: 'pieces', label: 'Pieces scored in…' },
                  { value: 'sets', label: 'Set bonuses completed…' },
                  { value: 'totalPoints', label: 'Total points ≥' },
                  { value: 'endgamePoints', label: 'Endgame points ≥' },
                ]}
                onChange={(v) => upd({ ...c, type: v })}
              />
              <NumField label={c.type === 'pieces' || c.type === 'sets' ? 'at least' : ''} value={c.min} min={0} onChange={(v) => upd({ ...c, min: v })} width={64} />
              <IconButton label="Remove condition" onClick={() => onChange({ ...rp, conditions: arr.remove(rp.conditions, i) })}>
                ✕
              </IconButton>
            </div>
            {c.type === 'sets' && (
              <div className="row gap wrap">
                {game.setBonuses.length === 0 && <span className="muted small">No set bonuses defined yet.</span>}
                {game.setBonuses.map((b) => (
                  <Check
                    key={b.id}
                    label={b.name}
                    checked={(c.bonusIds ?? []).includes(b.id)}
                    onChange={(on) => upd({ ...c, bonusIds: on ? [...(c.bonusIds ?? []), b.id] : (c.bonusIds ?? []).filter((x) => x !== b.id) })}
                  />
                ))}
              </div>
            )}
            {c.type === 'pieces' && (
              <div className="row gap wrap">
                {game.targets.map((t) => (
                  <Check
                    key={t.id}
                    label={t.name}
                    checked={c.targetIds.includes(t.id)}
                    onChange={(on) => upd({ ...c, targetIds: on ? [...c.targetIds, t.id] : c.targetIds.filter((x) => x !== t.id) })}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="small-btn"
        onClick={() => onChange({ ...rp, conditions: [...rp.conditions, { id: uid('rpc'), type: 'pieces', targetIds: [], bonusIds: [], min: 5 }] })}
      >
        + Condition (AND)
      </button>
    </div>
  );
}

const fmtWindows = (ws: { start: number; end: number }[]) => ws.map((w) => `${w.start}–${w.end}`).join(', ');

function parseWindows(text: string): { start: number; end: number }[] | null {
  const parts = text.split(',').map((x) => x.trim()).filter(Boolean);
  const out: { start: number; end: number }[] = [];
  for (const part of parts) {
    const m = part.match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)$/);
    if (!m) return null;
    out.push({ start: Number(m[1]), end: Number(m[2]) });
  }
  return out;
}

/** Text entry for active windows, e.g. "0-30, 55-80, 105-160". Blank = always active. */
function WindowsField({
  value,
  onChange,
  label = 'Active windows (match s) — blank = always',
  placeholder = 'always active',
  hint = 'Match-time windows (seconds from match start) when scoring here counts. Blank = always active. Example: 0-30, 55-80, 105-160',
}: {
  value: { start: number; end: number }[] | null;
  onChange: (w: { start: number; end: number }[] | null) => void;
  label?: string;
  placeholder?: string;
  hint?: string;
}) {
  const [text, setText] = useState(value?.length ? fmtWindows(value).replace(/–/g, '-') : '');
  const parsed = parseWindows(text);
  return (
    <label className="field" title={hint}>
      <span className="field-label">
        {label}
        {parsed == null && <span className="bad"> · format: 0-30, 55-80</span>}
      </span>
      <input
        type="text"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          const w = parseWindows(e.target.value);
          if (w) onChange(w.length ? w : null);
        }}
      />
    </label>
  );
}
