/** Progress reporting shared by every long operation (load, export, batch edits). */
export type ProgressFn = (fraction: number, detail?: string) => void;

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Process items in chunks, yielding to the UI between chunks so the progress bar paints.
 * `from` / `to` map this loop onto a slice of an outer progress range.
 */
export async function forEachChunked<T>(
  items: readonly T[],
  fn: (item: T, i: number) => void,
  progress: ProgressFn,
  { from = 0, to = 1, chunkMs = 12 }: { from?: number; to?: number; chunkMs?: number } = {},
): Promise<void> {
  let start = performance.now();
  for (let i = 0; i < items.length; i++) {
    fn(items[i], i);
    if (performance.now() - start > chunkMs) {
      progress(from + ((to - from) * (i + 1)) / items.length);
      await nextFrame();
      start = performance.now();
    }
  }
  progress(to);
}

/** Map a sub-task's 0..1 progress onto [from, to] of a parent. */
export const subProgress = (parent: ProgressFn, from: number, to: number): ProgressFn => (f, d) =>
  parent(from + (to - from) * f, d);

export { nextFrame };
