import { useId, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { ArriveKind, FieldPoint, GameConfig } from '../types';
import type { LegRec } from '../physics';
import { DEFAULT_FIELD } from '../presets';
import { IconButton, NumField, SelectField } from './fields';

export const ARRIVE_OPTIONS: { value: ArriveKind; label: string }[] = [
  { value: 'stop', label: 'Stop precisely' },
  { value: 'wall', label: 'Drive into wall' },
  { value: 'through', label: 'Drive through' },
];
export const ARRIVE_HINT =
  'How robots finish the drive here. Stop precisely: slow down and stop (reef face, grid node). Drive into wall: the wall stops and aligns the robot, so it barely brakes (feeder/loading station). Drive through: no stop at all (ground pickup or shooting on the move); speed carries into the next leg, reduced by how sharply it turns.';

type Kind = 'source' | 'target' | 'endgame';
interface Item {
  key: string;
  kind: Kind;
  id: string;
  label: string;
  pos: FieldPoint | null;
  arrive: ArriveKind;
  /** Sources only: how far pieces can be thrown / roll out. */
  reach?: number | null;
  /** Set when this item is one feeder station of a multi-station source. */
  stationId?: string;
}

function items(game: GameConfig): Item[] {
  const out: Item[] = [];
  for (const p of game.pieceTypes)
    for (const s of p.sources) {
      const base = p.sources.length > 1 ? `${p.name} – ${s.name}` : p.name;
      if (s.stations?.length) {
        for (const st of s.stations)
          out.push({ key: `station:${s.id}:${st.id}`, kind: 'source', id: s.id, stationId: st.id, label: `${base} (${st.name})`, pos: st.pos ?? null, arrive: st.arrive ?? 'stop', reach: st.throwDistance ?? null });
        continue;
      }
      out.push({ key: `source:${s.id}`, kind: 'source', id: s.id, label: p.sources.length > 1 ? `${p.name} – ${s.name}` : p.name, pos: s.pos ?? null, arrive: s.arrive ?? 'stop', reach: s.throwDistance ?? null });
    }
  for (const t of game.targets) out.push({ key: `target:${t.id}`, kind: 'target', id: t.id, label: t.name, pos: t.pos ?? null, arrive: t.arrive ?? 'stop' });
  for (const e of game.endgameElements) out.push({ key: `endgame:${e.id}`, kind: 'endgame', id: e.id, label: e.name, pos: e.pos ?? null, arrive: e.arrive ?? 'stop' });
  return out;
}

/** Return a copy of the game with one item's position / arrival changed. */
function patchItem(game: GameConfig, it: Item, patch: { pos?: FieldPoint | null; arrive?: ArriveKind; throwDistance?: number | null }): GameConfig {
  if (it.kind === 'source' && it.stationId)
    return {
      ...game,
      pieceTypes: game.pieceTypes.map((p) => ({
        ...p,
        sources: p.sources.map((s) => (s.id === it.id ? { ...s, stations: s.stations?.map((st) => (st.id === it.stationId ? { ...st, ...patch } : st)) } : s)),
      })),
    };
  if (it.kind === 'source')
    return { ...game, pieceTypes: game.pieceTypes.map((p) => ({ ...p, sources: p.sources.map((s) => (s.id === it.id ? { ...s, ...patch } : s)) })) };
  if (it.kind === 'target') return { ...game, targets: game.targets.map((t) => (t.id === it.id ? { ...t, ...patch } : t)) };
  return { ...game, endgameElements: game.endgameElements.map((e) => (e.id === it.id ? { ...e, ...patch } : e)) };
}

const KIND_LABEL: Record<Kind, string> = { source: 'Pickup', target: 'Score', endgame: 'Endgame' };
const r2 = (v: number) => Math.round(v * 20) / 20;
const samePos = (a: FieldPoint, b: FieldPoint) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

export interface Route {
  name: string;
  colorSlot: number;
  legs: LegRec[];
}

interface Props {
  game: GameConfig;
  /** Editable when provided. */
  onChange?: (g: GameConfig) => void;
  routes?: Route[];
}

export function FieldMap({ game, onChange, routes }: Props) {
  const field = game.field ?? DEFAULT_FIELD;
  const L = field.length;
  const W = field.width;
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = `fm-clip-${useId().replace(/:/g, '')}`;
  const [drag, setDrag] = useState<string[] | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const list = items(game);
  const placed = list.filter((i) => i.pos);

  // Items sharing a spot are drawn (and dragged) as one marker.
  const groups: { pos: FieldPoint; members: Item[] }[] = [];
  for (const it of placed) {
    const g = groups.find((x) => samePos(x.pos, it.pos!));
    if (g) g.members.push(it);
    else groups.push({ pos: it.pos!, members: [it] });
  }

  const toField = (e: { clientX: number; clientY: number }): FieldPoint | null => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: r2(Math.max(0, Math.min(L, pt.x))), y: r2(Math.max(0, Math.min(W, W - pt.y))) };
  };
  const moveKeys = (keys: string[], pos: FieldPoint) => {
    if (!onChange) return;
    let g = game;
    for (const it of list) if (keys.includes(it.key)) g = patchItem(g, it, { pos });
    onChange(g);
  };

  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const p = toField(e);
    if (p) moveKeys(drag, p);
  };
  const onFieldClick = (e: React.MouseEvent<SVGRectElement>) => {
    if (!placing) return;
    const p = toField(e);
    if (p) moveKeys([placing], p);
    setPlacing(null);
  };

  // Route segments: dedupe legs per robot; offset robots slightly so shared paths stay visible.
  const segs: { key: string; a: FieldPoint; b: FieldPoint; slot: number; n: number }[] = [];
  (routes ?? []).forEach((r, ri) => {
    const seen = new Map<string, (typeof segs)[number]>();
    for (const l of r.legs) {
      const k = `${l.from.x.toFixed(2)},${l.from.y.toFixed(2)}>${l.to.x.toFixed(2)},${l.to.y.toFixed(2)}`;
      const s = seen.get(k);
      if (s) s.n++;
      else {
        const len = Math.hypot(l.to.x - l.from.x, l.to.y - l.from.y) || 1;
        const off = (ri - ((routes?.length ?? 1) - 1) / 2) * 0.05;
        const ox = (-(l.to.y - l.from.y) / len) * off;
        const oy = ((l.to.x - l.from.x) / len) * off;
        const seg = { key: `${ri}:${k}`, a: { x: l.from.x + ox, y: l.from.y + oy }, b: { x: l.to.x + ox, y: l.to.y + oy }, slot: r.colorSlot, n: 1 };
        seen.set(k, seg);
        segs.push(seg);
      }
    }
  });

  const pad = 0.4;
  // Label placement: try right / left / below / above each marker, avoiding labels and markers already placed.
  const FONT = 0.27;
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const boxes: Box[] = groups.map((g) => ({ x0: g.pos.x - 0.32, x1: g.pos.x + 0.32, y0: W - g.pos.y - 0.32, y1: W - g.pos.y + 0.32 }));
  const hits = (a: Box) => boxes.some((b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0);
  const labelFor = (g: (typeof groups)[number]) => (g.members.length > 1 ? `${g.members[0].label} +${g.members.length - 1}` : g.members[0].label);
  const labelPos = new Map<(typeof groups)[number], { x: number; y: number; anchor: 'start' | 'end' | 'middle' }>();
  for (const g of groups) {
    const cx = g.pos.x;
    const cy = W - g.pos.y;
    const w = labelFor(g).length * FONT * 0.55;
    const h = FONT * 1.1;
    // Centered labels shift inward near the field edges.
    const mx = Math.max(-pad + w / 2 + 0.01, Math.min(L + pad - w / 2 - 0.01, cx));
    const cands: { x: number; y: number; anchor: 'start' | 'end' | 'middle'; box: Box }[] = [
      { x: cx + 0.38, y: cy + FONT * 0.35, anchor: 'start', box: { x0: cx + 0.36, x1: cx + 0.38 + w, y0: cy - h / 2, y1: cy + h / 2 } },
      { x: cx - 0.38, y: cy + FONT * 0.35, anchor: 'end', box: { x0: cx - 0.38 - w, x1: cx - 0.36, y0: cy - h / 2, y1: cy + h / 2 } },
      { x: mx, y: cy + 0.38 + FONT * 0.8, anchor: 'middle', box: { x0: mx - w / 2, x1: mx + w / 2, y0: cy + 0.36, y1: cy + 0.38 + h } },
      { x: mx, y: cy - 0.42, anchor: 'middle', box: { x0: mx - w / 2, x1: mx + w / 2, y0: cy - 0.42 - h, y1: cy - 0.36 } },
    ];
    const inside = (b: Box) => b.x0 >= -pad && b.x1 <= L + pad && b.y0 >= -pad && b.y1 <= W + pad;
    const pick = cands.find((c) => inside(c.box) && !hits(c.box)) ?? cands.find((c) => inside(c.box)) ?? cands[0];
    boxes.push(pick.box);
    labelPos.set(g, pick);
  }
  return (
    <div className="field-map">
      <svg
        ref={svgRef}
        viewBox={`${-pad} ${-pad} ${L + 2 * pad} ${W + 2 * pad}`}
        className={`field-svg ${placing ? 'placing' : ''}`}
        role="img"
        aria-label="Field map"
        onPointerMove={onPointerMove}
        onPointerUp={() => setDrag(null)}
        onPointerLeave={() => setDrag(null)}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={0} y={0} width={L} height={W} />
          </clipPath>
          <marker id="fm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
          </marker>
        </defs>
        <rect x={0} y={0} width={L} height={W} className="fm-field" onClick={onFieldClick} />
        {Array.from({ length: Math.floor(L) }, (_, i) => i + 1).map((x) => (
          <line key={`gx${x}`} x1={x} x2={x} y1={0} y2={W} className="fm-grid" />
        ))}
        {Array.from({ length: Math.floor(W) }, (_, i) => i + 1).map((y) => (
          <line key={`gy${y}`} x1={0} x2={L} y1={W - y} y2={W - y} className="fm-grid" />
        ))}
        <line x1={L / 2} x2={L / 2} y1={0} y2={W} className="fm-center" />
        <line x1={0} x2={0} y1={0} y2={W} className="fm-own-wall" />
        <text x={0.15} y={W - 0.15} className="fm-zone">
          ← your alliance wall
        </text>
        <text x={L - 0.15} y={W - 0.15} className="fm-zone" textAnchor="end">
          opponent wall →
        </text>

        {placed
          .filter((it) => (it.reach ?? 0) > 0)
          .map((it) => (
            <circle key={`reach-${it.key}`} cx={it.pos!.x} cy={W - it.pos!.y} r={it.reach!} className="fm-reach" clipPath={`url(#${clipId})`}>
              <title>{`${it.label}: pieces can be thrown / roll out up to ${it.reach} m`}</title>
            </circle>
          ))}
        {segs.map((s) => (
          <line
            key={s.key}
            x1={s.a.x}
            y1={W - s.a.y}
            x2={s.b.x}
            y2={W - s.b.y}
            className="fm-route"
            style={{ stroke: `var(--series-${s.slot + 1})`, strokeWidth: Math.min(0.1, 0.03 + 0.008 * s.n) }}
            markerEnd="url(#fm-arrow)"
          />
        ))}

        {groups.map((g) => {
          const lead = g.members[0];
          const cx = g.pos.x;
          const cy = W - g.pos.y;
          const keys = g.members.map((m) => m.key);
          const label = labelFor(g);
          const lp = labelPos.get(g)!;
          const shape =
            lead.kind === 'source' ? (
              <circle cx={cx} cy={cy} r={0.28} />
            ) : lead.kind === 'target' ? (
              <rect x={cx - 0.26} y={cy - 0.26} width={0.52} height={0.52} rx={0.05} />
            ) : (
              <path d={`M${cx},${cy - 0.34} L${cx + 0.32},${cy + 0.24} L${cx - 0.32},${cy + 0.24} z`} />
            );
          return (
            <g
              key={keys.join('|')}
              className={`fm-marker fm-${lead.kind} ${onChange ? 'draggable' : ''}`}
              onPointerDown={(e) => {
                if (!onChange) return;
                (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                setDrag(keys);
              }}
            >
              <title>{g.members.map((m) => `${KIND_LABEL[m.kind]}: ${m.label}`).join('\n')}</title>
              {shape}
              <text x={lp.x} y={lp.y} textAnchor={lp.anchor} className="fm-label">
                {label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="fm-legend small muted">
        <span>
          <svg width="12" height="12" viewBox="0 0 12 12" className="fm-source" aria-hidden>
            <circle cx="6" cy="6" r="5" />
          </svg>{' '}
          pickup
        </span>
        <span>
          <svg width="12" height="12" viewBox="0 0 12 12" className="fm-target" aria-hidden>
            <rect x="1" y="1" width="10" height="10" rx="1" />
          </svg>{' '}
          score
        </span>
        <span>
          <svg width="12" height="12" viewBox="0 0 12 12" className="fm-endgame" aria-hidden>
            <path d="M6,0.5 L11.5,11 L0.5,11 z" />
          </svg>{' '}
          endgame
        </span>
        {(routes ?? []).map((r, i) => (
          <span key={i}>
            <span className="line-key" style={{ background: `var(--series-${r.colorSlot + 1})` }} /> {r.name}
          </span>
        ))}
        <span>x = meters from your alliance wall</span>
      </div>

      {onChange && (
        <>
          {placing && <p className="small placing-note">Click on the field to place “{list.find((i) => i.key === placing)?.label}”.</p>}
          <div className="row gap wrap">
            <NumField
              label="Field length"
              unit="m"
              min={4}
              step={0.1}
              value={field.length}
              onChange={(v) => onChange({ ...game, field: { ...field, length: v } })}
              width={70}
            />
            <NumField label="Field width" unit="m" min={2} step={0.1} value={field.width} onChange={(v) => onChange({ ...game, field: { ...field, width: v } })} width={70} />
            <SelectField
              label="Field symmetry"
              value={field.symmetry ?? 'mirror'}
              options={[
                { value: 'mirror', label: 'Mirrored across centre line' },
                { value: 'rotational', label: 'Rotated 180°' },
              ]}
              onChange={(v) => onChange({ ...game, field: { ...field, symmetry: v as 'mirror' | 'rotational' } })}
              hint="How the opposing alliance's half relates to yours. Used by the match simulation to place opponents for traffic. Mirrored: 2023, 2024. Rotated: 2022, 2025, 2026."
            />
          </div>
          <table className="fm-table">
            <thead>
              <tr>
                <th>Location</th>
                <th>x (m)</th>
                <th>y (m)</th>
                <th>Robots arrive by</th>
                <th title="Feeder stations: how far pieces can be thrown or roll out onto the floor, where ground-intake robots can grab them.">Thrown out up to</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((it) => (
                <tr key={it.key}>
                  <td>
                    <span className="muted small">{KIND_LABEL[it.kind]}</span> {it.label}
                  </td>
                  {it.pos ? (
                    <>
                      <td>
                        <NumField label="" min={0} max={L} step={0.1} value={it.pos.x} onChange={(v) => onChange(patchItem(game, it, { pos: { ...it.pos!, x: v } }))} width={60} />
                      </td>
                      <td>
                        <NumField label="" min={0} max={W} step={0.1} value={it.pos.y} onChange={(v) => onChange(patchItem(game, it, { pos: { ...it.pos!, y: v } }))} width={60} />
                      </td>
                    </>
                  ) : (
                    <td colSpan={2}>
                      <button type="button" className="small-btn" onClick={() => setPlacing(placing === it.key ? null : it.key)}>
                        {placing === it.key ? 'Click the field…' : 'Place on map'}
                      </button>
                    </td>
                  )}
                  <td>
                    <SelectField value={it.arrive} options={ARRIVE_OPTIONS} onChange={(v) => onChange(patchItem(game, it, { arrive: v }))} hint={ARRIVE_HINT} />
                  </td>
                  <td>
                    {it.kind === 'source' && (
                      <NumField
                        label=""
                        unit="m"
                        min={0}
                        step={0.25}
                        placeholder="—"
                        value={it.reach ?? null}
                        onChange={(v) => onChange(patchItem(game, it, { throwDistance: v || null }))}
                        onClear={() => onChange(patchItem(game, it, { throwDistance: null }))}
                        hint="Pieces can be thrown or roll this far out of the station (2025 coral). Patterns with “Grab it off the floor” meet them there instead of driving to the station."
                        width={56}
                      />
                    )}
                  </td>
                  <td>
                    {it.pos && (
                      <IconButton label="Remove from map" onClick={() => onChange(patchItem(game, it, { pos: null }))}>
                        ✕
                      </IconButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
