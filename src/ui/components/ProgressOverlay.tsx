import { useAppStore } from '../hooks';

/** The one progress bar for every long operation. */
export function ProgressOverlay() {
  const { task } = useAppStore();
  if (!task) return null;
  const pct = Math.round(task.fraction * 100);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={task.label}>
      <div className="progress-card">
        <div className="progress-head">
          <b>{task.label}</b>
          <span dir="ltr">{pct}%</span>
        </div>
        <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div style={{ width: `${pct}%` }} />
        </div>
        <small className="muted">{task.detail ?? ' '}</small>
      </div>
    </div>
  );
}

export function Toasts() {
  const store = useAppStore();
  return (
    <div className="toasts" aria-live="polite">
      {store.toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => store.dismiss(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
