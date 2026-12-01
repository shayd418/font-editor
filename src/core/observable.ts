/** Minimal observable store, compatible with React's useSyncExternalStore. */
export class Observable {
  private listeners = new Set<() => void>();
  private version = 0;

  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  readonly getVersion = (): number => this.version;

  protected emit(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }
}
