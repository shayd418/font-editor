import { useEffect, useState } from 'react';
import type { Glyph } from '../core/glyph';
import { checkLetter, type PenCheck } from '../core/pen/penPass';
import type { PenSettings } from '../core/pen/penSettings';
import type { PenContext } from './penContext';

const cache = new WeakMap<Glyph, { key: string; check: PenCheck }>();

/** Pen check for a glyph, computed after edits settle and cached per glyph + settings. */
export const usePenCheck = (glyph: Glyph | null, target: Glyph | null, pen: PenSettings, ctx: PenContext | null, enabled: boolean): PenCheck | null => {
  const key = JSON.stringify(pen) + (ctx ? `${ctx.mmPerUnit}|${ctx.baseline}|${ctx.topLine}` : '') + (target ? 't' : '');
  const cached = glyph ? cache.get(glyph) : undefined;
  const [, force] = useState(0);
  useEffect(() => {
    if (!enabled || !glyph || !ctx || (cached && cached.key === key)) return;
    const id = setTimeout(() => {
      const check = checkLetter(glyph, target ?? glyph, pen, ctx.mmPerUnit, ctx.baseline, ctx.topLine);
      cache.set(glyph, { key, check });
      force((n) => n + 1);
    }, 120);
    return () => clearTimeout(id);
  }, [glyph, target, key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return enabled && cached && cached.key === key ? cached.check : null;
};
