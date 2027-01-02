import { useEffect, useRef, useState } from 'react';
import type { GameConfig, RobotStrategy } from '../types';
import { allSources, endgameStart, matchLength, scoreAt, type SimResult } from '../sim';

const f1 = (n: number) => n.toFixed(1);
const swatch = (r: RobotStrategy) => <span className="line-key" style={{ background: `var(--series-${r.colorSlot + 1})` }} />;

export function ResultsTable({ game, robots, results }: { game: GameConfig; robots: RobotStrategy[]; results: Map<string, SimResult> }) {
  const best = Math.max(...robots.map((r) => results.get(r.id)?.total ?? 0));
  const limitedSources = allSources(game).filter((s) => s.supply != null);
  const givesAway = game.targets.some((t) => (t.opponentPoints ?? 0) > 0);
  return (
    <div className="table-scroll">
      <table className="results">
        <thead>
          <tr>
            <th>Robot</th>
            <th className="num">Auto</th>
            <th className="num">Teleop</th>
            <th className="num">Bonus</th>
            <th className="num">Endgame</th>
            <th className="num">Total</th>
            {givesAway && (
              <>
                <th className="num" title="Expected points this robot's scoring hands the other alliance">
                  Opp. gets
                </th>
                <th className="num" title="Total minus points given to the other alliance: this robot's effect on the match margin">
                  Net
                </th>
              </>
            )}
            <th className="num">Cycles</th>
            <th className="num">Avg cycle</th>
            {game.targets.map((t) => (
              <th key={t.id} className="num" title={`Expected pieces in ${t.name}`}>
                {t.name}
              </th>
            ))}
            {limitedSources.map((s) => (
              <th key={s.id} className="num" title={`${s.label} picked up vs. this robot's share of the supply`}>
                {s.label} used
              </th>
            ))}
            {game.rankingPoints.map((rp) => (
              <th key={rp.id} title={rp.name}>
                {rp.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {robots.map((r) => {
            const res = results.get(r.id);
            if (!res) return null;
            return (
              <tr key={r.id} className={r.visible ? '' : 'muted'}>
                <td className="robot-cell">
                  {swatch(r)} {r.name}
                </td>
                <td className="num">{f1(res.breakdown.auto)}</td>
                <td className="num">{f1(res.breakdown.teleop)}</td>
                <td className="num">{f1(res.breakdown.bonus)}</td>
                <td className="num">{f1(res.breakdown.endgame)}</td>
                <td className="num total">
                  {f1(res.total)}
                  {robots.length > 1 && res.total === best && <span className="best"> ★</span>}
                </td>
                {givesAway && (
                  <>
                    <td className="num">{res.opponentPoints > 0 ? `−${f1(res.opponentPoints)}` : '0.0'}</td>
                    <td className="num total">{f1(res.total - res.opponentPoints)}</td>
                  </>
                )}
                <td
                  className="num"
                  title={res.patterns.map((p) => `${p.name}: ${p.cycles} cycles${p.cycles ? ` (avg ${f1(p.avgCycleTime)}s)` : ''}`).join('\n')}
                >
                  {res.patterns.length > 1
                    ? `${res.patterns.map((p) => p.cycles).join(' + ')} = ${res.patterns.reduce((a, p) => a + p.cycles, 0)}`
                    : res.cycles.length}
                </td>
                <td className="num">{res.avgCycleTime ? `${f1(res.avgCycleTime)}s` : '—'}</td>
                {game.targets.map((t) => (
                  <td key={t.id} className="num">
                    {f1(res.piecesByTarget[t.id] ?? 0)}
                  </td>
                ))}
                {limitedSources.map((s) => (
                  <td key={s.id} className="num">
                    {f1(res.piecesUsed[s.id] ?? 0)} / {f1((s.supply ?? 0) * (r.teleop.capacityShare / 100))}
                    {(res.piecesPassed[s.id] ?? 0) > 0 && <span className="muted"> +{f1(res.piecesPassed[s.id])} passed</span>}
                  </td>
                ))}
                {res.rp.map((p) => (
                  <td key={p.id}>{p.achieved ? <span className="rp-yes">✓ {p.time != null ? `@${f1(p.time)}s` : ''}</span> : <span className="rp-no">✗ no</span>}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">
        Expected values: accuracies are applied as averages, so piece counts can be fractional. “Teleop” is cycle scoring (including any during the endgame
        period); “Endgame” is the endgame element. ★ = highest total.
      </p>
    </div>
  );
}

function clock(game: GameConfig, t: number) {
  const T = matchLength(game);
  const inAuto = t < game.autoLength;
  const remaining = inAuto ? game.autoLength - t : T - t;
  const m = Math.floor(remaining / 60);
  const s = Math.floor(remaining % 60);
  const label = inAuto ? 'AUTO' : t >= endgameStart(game) ? 'TELEOP · ENDGAME' : 'TELEOP';
  return { label, text: `${m}:${s.toString().padStart(2, '0')}` };
}

/** Replays the match in (scaled) real time with a live scoreboard. */
export function Playback({
  game,
  robots,
  results,
  t,
  setT,
}: {
  game: GameConfig;
  robots: RobotStrategy[];
  results: Map<string, SimResult>;
  t: number | null;
  setT: (t: number | null) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const T = matchLength(game);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = ((now - last) / 1000) * speed;
      last = now;
      const next = Math.min(T, (tRef.current ?? 0) + dt);
      setT(next);
      if (next >= T) setPlaying(false);
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, T, setT]);

  const shownT = t ?? T;
  const c = clock(game, shownT);
  const visible = robots.filter((r) => r.visible && results.has(r.id));

  return (
    <div className="playback">
      <div className="pb-controls">
        <button
          type="button"
          className="primary"
          onClick={() => {
            if (!playing && (t == null || t >= T)) setT(0);
            setPlaying(!playing);
          }}
        >
          {playing ? '❚❚ Pause' : t != null && t < T ? '▶ Resume' : '▶ Play match'}
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setT(null);
          }}
          disabled={t == null}
        >
          Reset
        </button>
        <label className="field inline">
          <span className="field-label">Speed</span>
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {[1, 2, 4, 10].map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>
        <input
          type="range"
          className="scrubber"
          min={0}
          max={T}
          step={0.5}
          value={shownT}
          aria-label="Match time"
          onChange={(e) => {
            setPlaying(false);
            setT(Number(e.target.value));
          }}
        />
      </div>
      <div className="scoreboard">
        <div className="clock">
          <div className="clock-label">{t == null ? 'FINAL' : c.label}</div>
          <div className="clock-time">{t == null ? `${T}s` : c.text}</div>
        </div>
        {visible.map((r) => (
          <div className="sb-robot" key={r.id}>
            <div className="sb-name">
              {swatch(r)}
              {r.name}
            </div>
            <div className="sb-score">{scoreAt(results.get(r.id)!, shownT).toFixed(1)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
