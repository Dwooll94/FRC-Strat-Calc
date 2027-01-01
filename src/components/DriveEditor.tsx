import { useMemo } from 'react';
import type { Drivetrain, X2Set } from '../types';
import { X2_SETS, bestRatio, driveStats, freeSpeedFps, gearOptions, motion, totalDriveTime, x2Ratio, type LegRec } from '../physics';
import { Check, NumField, SelectField } from './fields';

const SET_OPTIONS = [
  ...(Object.keys(X2_SETS) as X2Set[]).map((s) => ({ value: s, label: `WCP X2 – ${s} set` })),
  { value: 'custom', label: 'Custom ratio' },
];
const MPS_TO_FPS = 3.281;

interface Props {
  drive: Drivetrain;
  legs: LegRec[];
  onChange: (d: Drivetrain) => void;
}

export function DriveEditor({ drive: d, legs, onChange }: Props) {
  const set = (p: Partial<Drivetrain>) => onChange({ ...d, ...p });
  const setModule = (setName: X2Set, pinion: number) => set({ module: { set: setName, pinion }, gearRatio: Math.round(x2Ratio(setName, pinion) * 1000) / 1000 });
  const stats = driveStats(d);
  const field = d.mode === 'field';

  // Gear suggestion: re-time the legs this strategy actually drove with other ratios.
  const physKey = `${d.massLb}|${d.currentLimit}|${d.supplyLimit}|${d.wheelCof}|${d.foc}|${d.pathFactor}|${d.legOverhead}|${!!d.lowProfile}`;
  const suggestion = useMemo(() => {
    if (!field || legs.length === 0) return null;
    const ideal = bestRatio(d, legs);
    const now = totalDriveTime(d, legs);
    const opts = gearOptions(d.module?.set ?? null)
      .map((o) => ({ ...o, time: totalDriveTime({ ...d, gearRatio: o.ratio }, legs) }))
      .sort((a, b) => a.time - b.time);
    return { ideal, now, opts };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, legs, physKey, d.gearRatio, d.module?.set]);

  const avgLeg = legs.length ? legs.reduce((s, l) => s + l.d, 0) / legs.length : 0;
  const isCurrent = (r: number) => Math.abs(r - d.gearRatio) < 0.005;

  return (
    <section>
      <h4>Drivetrain</h4>
      <div className="row gap wrap">
        <SelectField
          label="Drive times from"
          value={d.mode}
          options={[
            { value: 'field', label: 'Field map + physics' },
            { value: 'manual', label: 'Typed-in seconds' },
          ]}
          onChange={(v) => set({ mode: v })}
          hint="Field map: each leg's time comes from the distance between spots on the field map and this drivetrain's physics (4 × Kraken X60, 4in wheels). Typed-in: use the drive seconds on each cycle pattern."
        />
      </div>
      {field && (
        <div className="drive-box">
          <div className="row gap wrap">
            <SelectField
              label="Module gearing"
              value={d.module?.set ?? 'custom'}
              options={SET_OPTIONS}
              onChange={(v) => (v === 'custom' ? set({ module: null }) : setModule(v as X2Set, d.module?.pinion ?? 11))}
              hint="WCP Swerve X2 (X2i/X2c/X2t share ratios): pinion → 54T central gear → second stage → 15:45 bevel. Stock pinions are 10–12T."
            />
            {d.module ? (
              <NumField
                label="Pinion"
                unit="T"
                min={6}
                max={20}
                step={1}
                value={d.module.pinion}
                onChange={(v) => setModule(d.module!.set, Math.round(v))}
                hint="Stock ratio kits include 10, 11 and 12T. Other pinions only if you can make them fit the center distance."
                width={52}
              />
            ) : (
              <NumField label="Ratio" unit=":1" min={2} max={20} step={0.01} value={d.gearRatio} onChange={(v) => set({ gearRatio: v })} width={64} />
            )}
            <Check
              label="FOC"
              checked={d.foc !== false}
              onChange={(v) => set({ foc: v })}
              hint="Field Oriented Control (Phoenix Pro): ~30% more torque, free speed 5800 instead of 6000 RPM. WCP's speed tables assume FOC off."
            />
            <Check
              label="Very low & compact"
              checked={!!d.lowProfile}
              onChange={(v) => set({ lowProfile: v })}
              hint="Under about 1 ft tall while driving. Real robots level off at ~90% of free speed but rarely above 4.5 m/s, and accelerate at ≤6 m/s² (tipping, driver caution). Very low robots measured up to 5.5 m/s and ~8 m/s²."
            />
          </div>
          <div className="small">
            <strong>{d.gearRatio.toFixed(2)}:1</strong> · free speed {freeSpeedFps(d.gearRatio, d.foc !== false).toFixed(1)} ft/s · reaches ~
            {(stats.topSpeed * MPS_TO_FPS).toFixed(1)} ft/s · 3 m in {motion(d, 3, 0, 'stop').time.toFixed(2)}s, 10 m in {motion(d, 10, 0, 'stop').time.toFixed(2)}s
            <span className="muted"> (to a precise stop)</span>
          </div>
          <details>
            <summary className="small">Robot &amp; driving assumptions</summary>
            <div className="grid-fields">
              <NumField label="Weight (w/ bumpers + battery)" unit="lb" min={40} step={1} value={d.massLb} onChange={(v) => set({ massLb: v })} />
              <NumField
                label="Stator current limit"
                unit="A"
                min={10}
                step={5}
                value={d.currentLimit}
                onChange={(v) => set({ currentLimit: v })}
                hint="Per drive motor. Caps acceleration torque (and braking); higher = more push, more wheel slip risk."
              />
              <NumField
                label="Supply current limit"
                unit="A"
                min={10}
                step={5}
                value={d.supplyLimit ?? 60}
                onChange={(v) => set({ supplyLimit: v })}
                hint="Per drive motor, battery side. Caps power at speed (with battery sag modeled), which is what makes very fast gearing stop paying off."
              />
              <NumField label="Wheel COF" min={0.3} max={2} step={0.05} value={d.wheelCof} onChange={(v) => set({ wheelCof: v })} hint="Traction limit on acceleration and braking." />
              <NumField
                label="Path factor"
                unit="×"
                min={1}
                step={0.05}
                value={d.pathFactor}
                onChange={(v) => set({ pathFactor: v })}
                hint="Real path length ÷ straight line between spots (driving around field elements and robots)."
              />
              <NumField
                label="Overhead per leg"
                unit="s"
                min={0}
                step={0.1}
                value={d.legOverhead}
                onChange={(v) => set({ legOverhead: v })}
                hint="Added to every drive leg: driver reaction, traffic, small corrections. 0.1 s fits elite short legs; full-field legs to a precise target run about 1–1.5 s longer than the model in real matches."
              />
            </div>
          </details>
          {suggestion && (
            <div className="small">
              <div>
                This strategy drives <strong>{legs.length}</strong> legs (avg {avgLeg.toFixed(1)} m), <strong>{suggestion.now.toFixed(0)}s</strong> of driving. Ideal
                ratio for it: <strong>{suggestion.ideal.ratio.toFixed(2)}:1</strong>
                {suggestion.now - suggestion.ideal.time > 0.05 ? ` (saves ${(suggestion.now - suggestion.ideal.time).toFixed(1)}s)` : ' (you’re there)'}.
              </div>
              <table className="gear-table">
                <thead>
                  <tr>
                    <th>Option</th>
                    <th>Ratio</th>
                    <th>Free speed</th>
                    <th>Driving</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {suggestion.opts.slice(0, 6).map((o) => (
                    <tr key={o.label} className={isCurrent(o.ratio) ? 'current' : ''}>
                      <td>
                        {o.label}
                        {!o.stock && <span className="muted"> (non-stock pinion)</span>}
                      </td>
                      <td>{o.ratio.toFixed(2)}:1</td>
                      <td>{freeSpeedFps(o.ratio, d.foc !== false).toFixed(1)} ft/s</td>
                      <td>
                        {o.time.toFixed(1)}s
                        {!isCurrent(o.ratio) && (
                          <span className={o.time < suggestion.now ? 'good' : 'muted'}>
                            {' '}
                            ({o.time < suggestion.now ? '−' : '+'}
                            {Math.abs(o.time - suggestion.now).toFixed(1)})
                          </span>
                        )}
                      </td>
                      <td>
                        {isCurrent(o.ratio) ? (
                          <span className="muted">current</span>
                        ) : (
                          <button type="button" className="small-btn" onClick={() => setModule(o.module.set, o.module.pinion)}>
                            Use
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="muted">
                Based on the legs this strategy drives now (fastest options first). Ignores pushing and defense, which favor more torque.
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
