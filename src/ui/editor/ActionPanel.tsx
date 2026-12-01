/**
 * Actions for the selected segment, stroke/gap or points, plus the typed-command line.
 * Every change shows as a live preview first; "החל" commits it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Glyph } from '../../core/glyph';
import { segmentLength } from '../../core/outline';
import { getSegment } from '../../core/glyph';
import { lineDegrees, slopeDegrees } from '../../core/snap';
import { actionsFor, defaultParams, defaultChoices, parseCommand, type Action, type Target } from '../../core/actions';
import { remeasureSpan } from '../../core/edits';
import { useAppStore } from '../hooks';

interface Props {
  glyph: Glyph;
  target: Target | null;
  fmt: (u: number) => string;
  /** User units per font unit (mm per unit when showing mm, else 1). */
  userScale: number;
  onTarget: (t: Target | null) => void;
  compact?: boolean;
}

const describe = (glyph: Glyph, t: Target, fmt: (u: number) => string): string => {
  if (t.kind === 'span') return `${t.span.kind === 'stroke' ? 'עובי הקו' : 'רוחב הרווח'}: ${fmt(t.span.length)}`;
  if (t.kind === 'segment') {
    const s = getSegment(glyph, t.ref);
    if (!s) return 'קטע';
    if (s.kind !== 'line') return `קו מעוגל, אורך ${fmt(segmentLength(s))}`;
    const deg = lineDegrees(s.from, s.to);
    const straight = Math.min(deg % 90, 90 - (deg % 90)) < 1e-6;
    return `קו ישר, אורך ${fmt(segmentLength(s))}, זווית ${straight ? `${Math.round(slopeDegrees(deg))}° (ישר ✓)` : `${slopeDegrees(deg).toFixed(1)}°`}`;
  }
  return `${t.keys.size} נקודות`;
};

export function ActionPanel({ glyph, target, fmt, userScale, onTarget, compact }: Props) {
  const store = useAppStore();
  const actions = useMemo(() => actionsFor(target), [target]);
  const [actionId, setActionId] = useState<string | null>(null);
  const action: Action | undefined = actions.find((a) => a.id === actionId);
  const [params, setParams] = useState<Record<string, number>>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [command, setCommand] = useState('');
  const [error, setError] = useState('');

  const round = (v: number) => Math.round(v * 100) / 100;
  /** Defaults shown in the user's unit; "set width" starts from the current width. */
  const userDefaults = (a: Action): Record<string, number> => {
    const d = defaultParams(a);
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(d)) out[k] = round(v * userScale);
    if (a.id === 'setWidth' && target?.kind === 'span') out.width = round(target.span.length * userScale);
    return out;
  };
  const toFont = (p: Record<string, number>): Record<string, number> =>
    Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v / userScale]));

  useEffect(() => {
    if (!action) return;
    setParams(userDefaults(action));
    setChoices(defaultChoices(action));
  }, [action?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live preview of the chosen action.
  const result = useMemo(() => {
    if (!action || !target) return null;
    const p = toFont({ ...userDefaults(action), ...params });
    const c = { ...defaultChoices(action), ...choices };
    try {
      return action.apply(glyph, target, p, c);
    } catch {
      return null;
    }
  }, [action, target, glyph, params, choices, userScale]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (result && result !== glyph) store.setPreview(result, glyph);
    else if (store.preview) store.setPreview(null);
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => store.setPreview(null), [store]);

  const apply = (g: Glyph | null, label: string) => {
    if (!g || g === glyph || !target) return;
    store.commitGlyph(g, label);
    setActionId(null); // no preview until the user picks the next action
    store.setPreview(null);
    if (target.kind === 'span') {
      const next = remeasureSpan(store.doc!.glyph(g.index)!, target.span);
      onTarget(next ? { kind: 'span', span: next } : null);
    } else onTarget(null);
  };

  const runCommand = () => {
    const parsed = parseCommand(command, target);
    if (typeof parsed === 'string') {
      setError(parsed);
      return;
    }
    setError('');
    apply(parsed.action.apply(glyph, target!, toFont(parsed.params), parsed.choices), parsed.action.label);
    setCommand('');
  };

  const commandLine = (
    <form
      className="command"
      onSubmit={(e) => {
        e.preventDefault();
        runCommand();
      }}
    >
      <input
        value={command}
        onChange={(e) => setCommand(e.target.value)}
        placeholder={target ? 'הקלד הוראה: הרחב ב־20 · רוחב 40 · הזז שמאלה 10 · עגל 15' : 'סמן קודם קטע, רווח או נקודות'}
        aria-label="הוראה לאות"
      />
      <button className="btn" type="submit" disabled={!command.trim()}>
        בצע
      </button>
      {error && <span className="error">{error}</span>}
    </form>
  );

  if (compact) {
    return (
      <div className="actions-compact">
        {target && actions.length > 0 && (
          <div className="chips">
            {actions.map((a) => (
              <button key={a.id} className={`chip ${a.id === actionId ? 'on' : ''}`} onClick={() => setActionId(a.id === actionId ? null : a.id)}>
                {a.label}
              </button>
            ))}
          </div>
        )}
        {action && target && <ActionControls action={action} params={params} choices={choices} setParams={setParams} setChoices={setChoices} onApply={() => apply(result, action.label)} onCancel={() => setActionId(null)} />}
        {commandLine}
      </div>
    );
  }

  return (
    <div className="action-panel">
      <div className="action-head">
        <b>{target ? describe(glyph, target, fmt) : ''}</b>
        <button className="link" onClick={() => onTarget(null)}>
          ביטול הסימון
        </button>
      </div>
      <div className="chips" role="radiogroup" aria-label="פעולה">
        {actions.map((a) => (
          <button key={a.id} role="radio" aria-checked={a.id === action?.id} className={`chip ${a.id === action?.id ? 'on' : ''}`} onClick={() => setActionId(a.id)}>
            {a.label}
          </button>
        ))}
      </div>
      {action && <ActionControls action={action} params={params} choices={choices} setParams={setParams} setChoices={setChoices} onApply={() => apply(result, action.label)} />}
      {commandLine}
    </div>
  );
}

function ActionControls({
  action,
  params,
  choices,
  setParams,
  setChoices,
  onApply,
  onCancel,
}: {
  action: Action;
  params: Record<string, number>;
  choices: Record<string, string>;
  setParams: (p: Record<string, number>) => void;
  setChoices: (c: Record<string, string>) => void;
  onApply: () => void;
  onCancel?: () => void;
}) {
  const edited = useRef(false);
  return (
    <div
      className="action-controls"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
          e.preventDefault();
          onApply();
        }
      }}
      onBlur={(e) => {
        // Typed a value and clicked away (not onto the panel's own buttons): keep it.
        const to = e.relatedTarget as Node | null;
        if (edited.current && (e.target as HTMLElement).tagName === 'INPUT' && (!to || !e.currentTarget.contains(to))) {
          edited.current = false;
          onApply();
        }
      }}
    >
      {action.params.map((p) => (
        <label key={p.id} className="num">
          <span>{p.label}</span>
          <input
            type="number"
            inputMode="decimal"
            dir="ltr"
            value={params[p.id] ?? p.default}
            step={p.step ?? 1}
            onChange={(e) => {
              edited.current = true;
              setParams({ ...params, [p.id]: Number(e.target.value) });
            }}
          />
        </label>
      ))}
      {action.choices?.map((c) => (
        <label key={c.id} className="num">
          <span>{c.label}</span>
          <select value={choices[c.id] ?? c.options[0][0]} onChange={(e) => setChoices({ ...choices, [c.id]: e.target.value })}>
            {c.options.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button className="btn primary" onClick={onApply}>
        החל
      </button>
      {onCancel && (
        <button className="btn" onClick={onCancel}>
          סגור
        </button>
      )}
      <small className="muted">Enter או יציאה מהשדה מחילים. המקור מקווקו.</small>
    </div>
  );
}
