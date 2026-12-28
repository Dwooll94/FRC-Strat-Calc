import { useEffect, useId, useState, type ReactNode } from 'react';

interface NumProps {
  label: ReactNode;
  value: number | null;
  onChange: (v: number) => void;
  /** If set, an empty field is allowed and maps to null. */
  onClear?: () => void;
  placeholder?: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  width?: number;
}

/** Number input that tolerates partial typing ("", "-", "1.") without fighting the user. */
export function NumField({ label, value, onChange, onClear, placeholder, unit, min, max, step = 1, hint, width }: NumProps) {
  const id = useId();
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => {
    const parsed = text === '' ? null : Number(text);
    if (parsed !== value) setText(value == null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const commit = (s: string) => {
    setText(s);
    if (s.trim() === '') {
      onClear?.();
      return;
    }
    const n = Number(s);
    if (Number.isFinite(n)) {
      let v = n;
      if (min != null) v = Math.max(min, v);
      if (max != null) v = Math.min(max, v);
      onChange(v);
    }
  };

  return (
    <label className="field" htmlFor={id} title={hint}>
      {label !== '' && (
        <span className="field-label">
          {label}
          {hint && <span className="hint-dot" aria-hidden>?</span>}
        </span>
      )}
      <span className="field-input">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          value={text}
          placeholder={placeholder}
          step={step}
          min={min}
          max={max}
          style={width ? { width } : undefined}
          onChange={(e) => commit(e.target.value)}
          onBlur={() => {
            if (text.trim() === '' && !onClear) setText(value == null ? '' : String(value));
          }}
        />
        {unit && <span className="unit">{unit}</span>}
      </span>
    </label>
  );
}

export function TextField({ label, value, onChange, className }: { label?: ReactNode; value: string; onChange: (v: string) => void; className?: string }) {
  const id = useId();
  return (
    <label className={`field ${className ?? ''}`} htmlFor={id}>
      {label && <span className="field-label">{label}</span>}
      <input id={id} type="text" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label?: ReactNode;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <label className="field" htmlFor={id} title={hint}>
      {label && <span className="field-label">{label}</span>}
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Check({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="check" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function IconButton({ label, onClick, children, disabled, danger }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean; danger?: boolean }) {
  return (
    <button type="button" className={`icon-btn ${danger ? 'danger' : ''}`} aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

/** Immutable array helpers. */
export const arr = {
  set<T>(list: T[], i: number, v: T) {
    const c = list.slice();
    c[i] = v;
    return c;
  },
  remove<T>(list: T[], i: number) {
    return list.filter((_, j) => j !== i);
  },
  move<T>(list: T[], i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const c = list.slice();
    [c[i], c[j]] = [c[j], c[i]];
    return c;
  },
};
