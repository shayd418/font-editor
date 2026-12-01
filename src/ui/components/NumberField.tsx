import { useEffect, useState } from 'react';

/** Numeric input that commits on Enter or blur, and steps with arrow keys. */
export function NumberField({ label, value, onCommit, step = 1 }: { label: string; value: number; onCommit: (v: number) => void; step?: number }) {
  const [text, setText] = useState(String(Math.round(value * 100) / 100));
  useEffect(() => setText(String(Math.round(value * 100) / 100)), [value]);
  const commit = (t = text) => {
    const v = Number(t);
    if (Number.isFinite(v) && v !== value) onCommit(v);
    else setText(String(Math.round(value * 100) / 100));
  };
  return (
    <label className="num">
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={text}
        dir="ltr"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const v = (Number(text) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            setText(String(v));
            commit(String(v));
          }
        }}
      />
    </label>
  );
}
