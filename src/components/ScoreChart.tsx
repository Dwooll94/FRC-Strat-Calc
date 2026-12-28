import { useEffect, useRef, useState } from 'react';
import type { GameConfig, RobotStrategy } from '../types';
import { endgameStart, matchLength, scoreAt, type SimResult } from '../sim';

/** What the chart needs per line: a robot, or a whole alliance. */
export type ChartResult = Pick<SimResult, 'series' | 'total' | 'endgame' | 'leaveTime' | 'rp'>;
export type ChartLine = Pick<RobotStrategy, 'id' | 'name' | 'colorSlot' | 'visible'>;

interface Props {
  game: GameConfig;
  robots: ChartLine[];
  results: Map<string, ChartResult>;
  /** Playback position (match seconds), or null when not playing. */
  cursorT: number | null;
}

const H = 380;
const M = { top: 28, right: 150, bottom: 40, left: 52 };

function niceStep(max: number, target = 5) {
  const raw = max / target;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

export function ScoreChart({ game, robots, results, cursorT }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hoverT, setHoverT] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const T = matchLength(game);
  const egStart = endgameStart(game);
  const visible = robots.filter((r) => r.visible && results.has(r.id));
  const maxScore = Math.max(10, ...visible.map((r) => results.get(r.id)!.total));
  const yStep = niceStep(maxScore);
  const yMax = Math.ceil(maxScore / yStep) * yStep;
  const pw = width - M.left - M.right;
  const ph = H - M.top - M.bottom;
  const x = (t: number) => M.left + (Math.max(0, Math.min(T, t)) / T) * pw;
  const y = (s: number) => M.top + ph - (s / yMax) * ph;

  const xTickStep = T <= 60 ? 5 : T <= 200 ? 15 : 30;
  const xTicks: number[] = [];
  for (let t = 0; t <= T + 1e-9; t += xTickStep) xTicks.push(t);
  const yTicks: number[] = [];
  for (let s = 0; s <= yMax + 1e-9; s += yStep) yTicks.push(s);

  // Direct labels at line ends (≤4 series), nudged apart to avoid overlap.
  const showDirect = visible.length <= 4;
  const endLabels = visible
    .map((r) => ({ r, total: results.get(r.id)!.total, y: y(results.get(r.id)!.total) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < endLabels.length; i++) {
    if (endLabels[i].y - endLabels[i - 1].y < 30) endLabels[i].y = endLabels[i - 1].y + 30;
  }

  const activeT = hoverT ?? cursorT;

  // Inactive stretches for targets with active windows (2026 hub shifts).
  const inactive = game.targets.flatMap((tg) => {
    const ws = (tg.activeWindows ?? []).filter((w) => w.end > w.start).sort((a, b) => a.start - b.start);
    if (!ws.length) return [];
    const out: { name: string; start: number; end: number }[] = [];
    let cur = 0;
    for (const w of ws) {
      if (w.start > cur) out.push({ name: tg.name, start: cur, end: Math.min(T, w.start) });
      cur = Math.max(cur, w.end);
    }
    if (cur < T) out.push({ name: tg.name, start: cur, end: T });
    return out;
  });

  const tFromEvent = (clientX: number, rect: DOMRect) => {
    const t = ((clientX - rect.left - M.left) / pw) * T;
    return Math.round(Math.max(0, Math.min(T, t)) * 2) / 2;
  };

  const tooltipRows =
    activeT != null
      ? visible.map((r) => ({ r, score: scoreAt(results.get(r.id)!, activeT) })).sort((a, b) => b.score - a.score)
      : [];
  const tipLeft = activeT != null ? x(activeT) : 0;
  const tipOnLeft = tipLeft > M.left + pw * 0.6;
  const period = activeT == null ? '' : activeT < game.autoLength ? 'Auto' : activeT >= egStart ? 'Endgame (teleop)' : 'Teleop';

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <svg width={width} height={H} role="img" aria-label={`Expected score versus match time for ${visible.length} robots`}>
        {/* Period bands */}
        <rect x={x(0)} y={M.top} width={x(game.autoLength) - x(0)} height={ph} className="band-auto" />
        <rect x={x(egStart)} y={M.top} width={x(T) - x(egStart)} height={ph} className="band-endgame" />
        <text x={(x(0) + x(game.autoLength)) / 2} y={M.top - 10} className="band-label" textAnchor="middle">
          AUTO
        </text>
        <text x={(x(game.autoLength) + x(egStart)) / 2} y={M.top - 10} className="band-label" textAnchor="middle">
          TELEOP
        </text>
        <text x={(x(egStart) + x(T)) / 2} y={M.top - 10} className="band-label" textAnchor="middle">
          ENDGAME
        </text>
        <line x1={x(game.autoLength)} x2={x(T)} y1={M.top - 4} y2={M.top - 4} className="teleop-bracket" />
        <line x1={x(egStart)} x2={x(egStart)} y1={M.top - 4} y2={M.top + ph} className="period-line" />
        <line x1={x(game.autoLength)} x2={x(game.autoLength)} y1={M.top - 4} y2={M.top + ph} className="period-line" />

        {inactive.map((w, i) => (
          <g key={i}>
            <rect x={x(w.start)} y={M.top} width={x(w.end) - x(w.start)} height={ph} className="band-inactive">
              <title>{`${w.name} inactive ${w.start}–${w.end}s`}</title>
            </rect>
            <text x={(x(w.start) + x(w.end)) / 2} y={M.top + ph - 6} textAnchor="middle" className="band-label">
              {x(w.end) - x(w.start) > 70 ? `${w.name} inactive` : 'inactive'}
            </text>
          </g>
        ))}

        {/* Grid & axes */}
        {yTicks.map((s) => (
          <g key={s}>
            <line x1={M.left} x2={M.left + pw} y1={y(s)} y2={y(s)} className={s === 0 ? 'axis' : 'grid'} />
            <text x={M.left - 8} y={y(s)} dy="0.32em" textAnchor="end" className="tick">
              {s}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={M.top + ph + 18} textAnchor="middle" className="tick">
            {t}
          </text>
        ))}
        <text x={M.left + pw / 2} y={H - 4} textAnchor="middle" className="axis-title">
          Match time (s)
        </text>
        <text transform={`translate(14 ${M.top + ph / 2}) rotate(-90)`} textAnchor="middle" className="axis-title">
          Expected points
        </text>

        {/* Series */}
        {visible.map((r) => {
          const res = results.get(r.id)!;
          let d = `M${x(0)},${y(0)}`;
          for (const p of res.series) d += `H${x(p.t)}V${y(p.score)}`;
          d += `H${x(T)}`;
          const color = `var(--series-${r.colorSlot + 1})`;
          return (
            <g key={r.id}>
              <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
              {res.endgame && (
                <line
                  x1={x(res.leaveTime)}
                  x2={x(res.leaveTime)}
                  y1={y(scoreAt(res, res.leaveTime)) - 6}
                  y2={y(scoreAt(res, res.leaveTime)) + 6}
                  stroke={color}
                  strokeWidth={2}
                >
                  <title>{`${r.name} leaves for endgame at ${res.leaveTime.toFixed(1)}s`}</title>
                </line>
              )}
              {res.rp
                .filter((p) => p.achieved && p.time != null)
                .map((p) => {
                  const cx = x(p.time!);
                  const cy = y(scoreAt(res, p.time!));
                  return (
                    <path key={p.id} d={`M${cx},${cy - 6}L${cx + 6},${cy}L${cx},${cy + 6}L${cx - 6},${cy}Z`} fill={color} className="rp-marker">
                      <title>{`${r.name}: ${p.name} at ${p.time!.toFixed(1)}s`}</title>
                    </path>
                  );
                })}
              <circle cx={x(T)} cy={y(res.total)} r={4} fill={color} className="end-dot" />
            </g>
          );
        })}

        {showDirect &&
          endLabels.map(({ r, total, y: ly }) => (
            <g key={r.id} transform={`translate(${x(T) + 10} ${ly})`}>
              <text className="direct-value" dy="0.1em">
                {total.toFixed(1)}
              </text>
              <text className="direct-name" dy="1.25em">
                {r.name.length > 20 ? r.name.slice(0, 19) + '…' : r.name}
              </text>
            </g>
          ))}

        {activeT != null && <line x1={x(activeT)} x2={x(activeT)} y1={M.top} y2={M.top + ph} className={hoverT != null ? 'crosshair' : 'playhead'} />}
        {activeT != null &&
          tooltipRows.map(({ r, score }) => (
            <circle key={r.id} cx={x(activeT)} cy={y(score)} r={4} fill={`var(--series-${r.colorSlot + 1})`} className="end-dot" />
          ))}

        {/* Hit area */}
        <rect
          x={M.left}
          y={M.top}
          width={pw}
          height={ph}
          fill="transparent"
          tabIndex={0}
          aria-label="Chart: hover or use arrow keys to inspect scores over time"
          onPointerMove={(e) => setHoverT(tFromEvent(e.clientX, (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect()))}
          onPointerLeave={() => setHoverT(null)}
          onFocus={() => setHoverT((h) => h ?? T)}
          onBlur={() => setHoverT(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setHoverT((h) => Math.max(0, (h ?? T) - 1));
            if (e.key === 'ArrowRight') setHoverT((h) => Math.min(T, (h ?? 0) + 1));
          }}
        />
      </svg>

      {activeT != null && hoverT != null && visible.length > 0 && (
        <div
          className="tooltip"
          style={{
            left: tipOnLeft ? undefined : tipLeft + 12,
            right: tipOnLeft ? width - tipLeft + 12 : undefined,
            top: M.top + 4,
          }}
        >
          <div className="tip-head">
            {activeT.toFixed(1)}s · {period}
          </div>
          {tooltipRows.map(({ r, score }) => (
            <div className="tip-row" key={r.id}>
              <span className="line-key" style={{ background: `var(--series-${r.colorSlot + 1})` }} />
              <strong>{score.toFixed(1)}</strong>
              <span className="tip-name">{r.name}</span>
            </div>
          ))}
        </div>
      )}

      {visible.length >= 2 && (
        <div className="legend">
          {visible.map((r) => (
            <span key={r.id} className="legend-item">
              <span className="line-key" style={{ background: `var(--series-${r.colorSlot + 1})` }} />
              {r.name}
            </span>
          ))}
          <span className="legend-item muted">
            <svg width="12" height="12" aria-hidden>
              <path d="M6,0L12,6L6,12L0,6Z" className="legend-diamond" />
            </svg>
            RP earned
          </span>
          <span className="legend-item muted">
            <svg width="4" height="12" aria-hidden>
              <rect width="2" height="12" x="1" className="legend-diamond" />
            </svg>
            leaves for endgame
          </span>
        </div>
      )}
    </div>
  );
}
