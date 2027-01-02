import { useMemo } from 'react';
import type { GameConfig, MatchSetup, RobotStrategy } from '../types';
import { TRAFFIC, allSources, opponentEvents, simulateMatch, summarizeEvents, type AllianceResult } from '../sim';
import { ScoreChart, type ChartResult } from './ScoreChart';
import { FieldMap } from './FieldMap';
import { Check, SelectField } from './fields';

type Side = 'red' | 'blue';
const SIDES: { key: Side; name: string; colorSlot: number }[] = [
  { key: 'red', name: 'Red alliance', colorSlot: 7 },
  { key: 'blue', name: 'Blue alliance', colorSlot: 0 },
];
const SLOTS = 3;

interface Props {
  game: GameConfig;
  robots: RobotStrategy[];
  match: MatchSetup;
  onChange: (m: MatchSetup) => void;
}

/** Default lineup: first three robots red, next three blue (reusing designs if there are fewer). */
export function defaultMatch(robots: RobotStrategy[]): MatchSetup {
  const ids = robots.map((r) => r.id);
  const pick = (i: number) => (ids.length ? ids[i % ids.length] : null);
  return { red: [0, 1, 2].map(pick), blue: [3, 4, 5].map(pick) };
}

export function MatchView({ game, robots, match, onChange }: Props) {
  const byId = new Map(robots.map((r) => [r.id, r]));
  const lineup = (side: Side) => (match[side] ?? []).slice(0, SLOTS).map((id) => (id ? byId.get(id) : undefined)).filter((r): r is RobotStrategy => !!r);

  const sim = useMemo(() => {
    const { red, blue } = simulateMatch(game, lineup('red'), lineup('blue'), { traffic: match.traffic !== false });
    // Each side's score includes points the other side's scoring hands it (2025 processor).
    const redFinal = summarizeEvents(game, [...red.events, ...opponentEvents(game, blue)]);
    const blueFinal = summarizeEvents(game, [...blue.events, ...opponentEvents(game, red)]);
    return { red: { a: red, f: redFinal }, blue: { a: blue, f: blueFinal } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, robots, match]);

  const T = game.autoLength + game.teleopLength;
  const winRp = game.winRankingPoints ?? 2;
  const red = sim.red.f.total;
  const blue = sim.blue.f.total;
  const diff = Math.abs(red - blue);
  const tie = diff < 0.05;
  const rpFor = (side: Side) => {
    const own = side === 'red' ? red : blue;
    const other = side === 'red' ? blue : red;
    const bonus = sim[side].f.rp.filter((r) => r.achieved).length;
    const win = tie ? winRp / 2 : own > other ? winRp : 0;
    return { bonus, win, total: bonus + win };
  };

  const setSlot = (side: Side, i: number, id: string) => {
    const list = [...(match[side] ?? [])];
    while (list.length < SLOTS) list.push(null);
    list[i] = id || null;
    onChange({ ...match, [side]: list });
  };
  const robotOpts = [{ value: '', label: '— empty —' }, ...robots.map((r) => ({ value: r.id, label: r.name }))];

  const chartLines = SIDES.map((s) => ({ id: s.key, name: s.name, colorSlot: s.colorSlot, visible: true }));
  const chartResults = new Map<string, ChartResult>(
    SIDES.map((s) => [s.key, { series: sim[s.key].f.series, total: sim[s.key].f.total, endgame: null, leaveTime: T, rp: sim[s.key].f.rp }]),
  );
  const hasWindows = game.targets.some((t) => (t.activeWindows ?? []).length > 0);

  return (
    <div className="match-page">
      <section className="panel">
        <h2>Match simulation</h2>
        <p className="muted small">
          Build two alliances from the robots on page 2 (a design can be used more than once). Each alliance shares its slot limits, piece supplies,
          boosts and set bonuses, so partners compete for the same nodes and pieces. Robots claim work in time order, whoever finishes first gets it.
          “Share of limits” from page 2 is ignored here; partners are real. Both alliances run together, so with Traffic on, robots whose paths
          cross (partners or opponents) slow each other down.
        </p>
        <Check
          label="Traffic"
          checked={match.traffic !== false}
          onChange={(v) => onChange({ ...match, traffic: v })}
          hint={`Field drive mode: each robot (partner or opponent) whose path passes within ${TRAFFIC.radius} m at the same time costs about ${TRAFFIC.partner} s (partner) / ${TRAFFIC.opponent} s (opponent) to both robots, weighted by a ${Math.round(TRAFFIC.meetChance * 100)}% chance they really meet (real paths spread out). Measured from 2023 Zebra tracking: about 0.5 s per full-field leg. Opponents are placed using the field symmetry on the Game page.`}
        />
        <div className="match-grid">
          {SIDES.map((s, si) => (
            <div key={s.key} className={`alliance-pick alliance-${s.key}`} style={{ order: si === 0 ? 0 : 2 }}>
              <h3>{s.name}</h3>
              {Array.from({ length: SLOTS }, (_, i) => (
                <SelectField key={i} value={match[s.key]?.[i] ?? ''} options={robotOpts} onChange={(v) => setSlot(s.key, i, v)} />
              ))}
            </div>
          ))}
          <div className="match-score" style={{ order: 1 }}>
            <div className="ms-row">
              <div className="ms-num alliance-red-text">{red.toFixed(1)}</div>
              <div className="ms-dash">–</div>
              <div className="ms-num alliance-blue-text">{blue.toFixed(1)}</div>
            </div>
            <div className="ms-result">{tie ? 'Tie' : `${red > blue ? 'Red' : 'Blue'} wins by ${diff.toFixed(1)}`}</div>
            <div className="ms-rp small">
              {SIDES.map((s) => {
                const rp = rpFor(s.key);
                return (
                  <div key={s.key}>
                    <span className={`alliance-${s.key}-text`}>{s.key === 'red' ? 'Red' : 'Blue'}</span>: <strong>{rp.total}</strong> RP
                    <span className="muted">
                      {' '}
                      ({rp.win} win{sim[s.key].f.rp.length ? ` + ${rp.bonus} bonus` : ''})
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="muted small">Expected values: accuracies are averaged, not rolled.</div>
          </div>
        </div>
        {hasWindows && (
          <p className="muted small">
            Note: both alliances use the same target active windows from Game setup. In 2026-style games the alliances' hub shifts are opposite.
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Score vs match time</h2>
        <ScoreChart game={game} robots={chartLines} results={chartResults} cursorT={null} />
      </section>

      <div className="two-col">
        {SIDES.map((s) => (
          <AllianceDetail key={s.key} side={s} game={game} lineup={lineup(s.key)} result={sim[s.key].a} final={sim[s.key].f} />
        ))}
      </div>
    </div>
  );
}

function AllianceDetail({
  side,
  game,
  lineup,
  result: a,
  final,
}: {
  side: (typeof SIDES)[number];
  game: GameConfig;
  lineup: RobotStrategy[];
  result: AllianceResult;
  final: ReturnType<typeof summarizeEvents>;
}) {
  const fromOpp = final.total - a.total;
  const limitedTargets = game.targets.filter((t) => t.capacity != null);
  const limitedSources = allSources(game).filter((s) => s.supply != null);
  const warnings = [
    ...a.warnings,
    ...a.robots.flatMap((r, i) => r.warnings.map((w) => `${lineup[i].name}: ${w}`)),
  ];
  const f1 = (v: number) => v.toFixed(1);

  return (
    <section className={`panel alliance-panel alliance-${side.key}`}>
      <h2>
        {side.name} <span className="muted">· {f1(final.total)}</span>
      </h2>
      {lineup.length === 0 ? (
        <p className="muted small">No robots picked.</p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>Robot</th>
                  <th>Auto</th>
                  <th>Teleop</th>
                  <th>Bonus</th>
                  <th>Endgame</th>
                  <th>Total</th>
                  <th>Cycles</th>
                  <th>Idle</th>
                  <th title="Teleop seconds lost to robots passing close by (partners and opponents)">Traffic</th>
                  <th title="Teleop seconds lost to opposing defenders guarding spots on this robot's routes">Defended</th>
                  <th title="Teleop seconds this robot spent defending (defense patterns)">Defending</th>
                </tr>
              </thead>
              <tbody>
                {a.robots.map((r, i) => (
                  <tr key={i}>
                    <td>
                      <span className="robot-cell">
                        <span className="line-key" style={{ background: `var(--series-${lineup[i].colorSlot + 1})` }} />
                        {lineup[i].name}
                      </span>
                    </td>
                    <td>{f1(r.breakdown.auto)}</td>
                    <td>{f1(r.breakdown.teleop)}</td>
                    <td>{f1(r.breakdown.bonus)}</td>
                    <td>{f1(r.breakdown.endgame)}</td>
                    <td>
                      <strong>{f1(r.total)}</strong>
                    </td>
                    <td>{r.cycles.filter((c) => !c.defense).length}</td>
                    <td className={r.idleTime > 5 || r.warnings.some((w) => w.includes('idles')) ? 'bad' : ''}>
                      {r.warnings.some((w) => w.includes('idles')) ? 'yes' : r.idleTime > 0.5 ? `${r.idleTime.toFixed(0)}s` : '—'}
                    </td>
                    <td>{r.trafficTime > 0.05 ? `${r.trafficTime.toFixed(1)}s` : '—'}</td>
                    <td>{r.defenseTime > 0.05 ? `${r.defenseTime.toFixed(1)}s` : '—'}</td>
                    <td>{r.defendingTime > 0.05 ? `${r.defendingTime.toFixed(0)}s` : '—'}</td>
                  </tr>
                ))}
                {fromOpp > 0.05 && (
                  <tr>
                    <td className="muted">From opponent’s scoring</td>
                    <td />
                    <td>{f1(fromOpp)}</td>
                    <td />
                    <td />
                    <td>
                      <strong>{f1(fromOpp)}</strong>
                    </td>
                    <td />
                    <td />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="muted small">Set bonuses count for the robot whose piece completed the set.</p>

          <h3>Shared resources</h3>
          <table className="gear-table">
            <tbody>
              {limitedTargets.map((t) => {
                const n = a.piecesByTarget[t.id] ?? 0;
                return (
                  <tr key={t.id}>
                    <td>{t.name}</td>
                    <td className={n >= (t.capacity ?? 0) - 1e-6 ? 'bad' : ''}>
                      {f1(n)} / {t.capacity} slots
                    </td>
                  </tr>
                );
              })}
              {limitedSources.map((s) => {
                const used = a.piecesUsed[s.id] ?? 0;
                const passed = a.piecesPassed[s.id] ?? 0;
                return (
                  <tr key={s.id}>
                    <td>{s.label}</td>
                    <td className={used >= (s.supply ?? 0) + passed - 0.05 ? 'bad' : ''}>
                      {f1(used)} / {s.supply}
                      {passed > 0.05 ? ` + ${f1(passed)} passed` : ''} used
                    </td>
                  </tr>
                );
              })}
              {game.setBonuses.map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td>{a.sets[b.id] ?? 0} completed</td>
                </tr>
              ))}
              {game.boosts.map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td>
                    {a.boostWindows.filter((w) => w.boostId === b.id).length} windows
                    {a.boostWindows.length > 0 && ` (at ${a.boostWindows.map((w) => `${w.start.toFixed(0)}s`).join(', ')})`}
                  </td>
                </tr>
              ))}
              {final.rp.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td className={r.achieved ? 'good' : 'muted'}>{r.achieved ? `✓ at ${r.time?.toFixed(0)}s` : 'not earned'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {warnings.length > 0 && (
            <ul className="warnings">
              {warnings.map((w) => (
                <li key={w}>
                  <span aria-hidden>⚠</span> {w}
                </li>
              ))}
            </ul>
          )}

          {a.robots.some((r) => r.legs.length > 0) && (
            <>
              <h3>Routes</h3>
              <FieldMap game={game} routes={a.robots.map((r, i) => ({ name: lineup[i].name, colorSlot: lineup[i].colorSlot, legs: r.legs })).filter((r) => r.legs.length)} />
            </>
          )}
        </>
      )}
    </section>
  );
}
