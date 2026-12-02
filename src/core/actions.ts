/**
 * Actions on a selection. The action panel and the typed-command line both use this
 * registry, so every action is defined once (DRY) and new ones are added here only.
 */
import { vec } from './geometry';
import type { Glyph, SegmentRef } from './glyph';
import type { Chord } from './outline';
import {
  widenSpan,
  moveSpan,
  moveSegment,
  lengthenSegment,
  straightenSegment,
  curveSegment,
  squareSegment,
  roundSegmentEnds,
  roundPoints,
  movePointGroups,
  type SpanMode,
} from './edits';
import { removeOverlaps } from './boolean';
import { insertPoint, deletePoints, cutAcross } from './pointEdits';

export type Target =
  | { kind: 'points'; keys: ReadonlySet<string> }
  | { kind: 'segment'; ref: SegmentRef }
  | { kind: 'span'; span: Chord };

export type TargetKind = Target['kind'];

export interface ParamSpec {
  readonly id: string;
  readonly label: string;
  readonly default: number;
  readonly step?: number;
}

export interface ChoiceSpec {
  readonly id: string;
  readonly label: string;
  readonly options: ReadonlyArray<readonly [string, string]>;
}

export interface Action {
  readonly id: string;
  readonly label: string;
  readonly targets: readonly TargetKind[];
  readonly params: readonly ParamSpec[];
  readonly choices?: readonly ChoiceSpec[];
  /** Words that select this action in a typed command (Hebrew and English). */
  readonly words: readonly string[];
  /** Extra condition beyond the target kind (e.g. only strokes, not gaps). */
  readonly when?: (t: Target) => boolean;
  apply(g: Glyph, t: Target, p: Record<string, number>, c: Record<string, string>): Glyph;
}

const SPAN_MODES: ChoiceSpec = {
  id: 'mode',
  label: 'לאיזה צד',
  options: [
    ['both', 'שני הצדדים'],
    ['a', 'צד ראשון'],
    ['b', 'צד שני'],
  ],
};

const LENGTH_MODES: ChoiceSpec = {
  id: 'mode',
  label: 'מאיזה קצה',
  options: [
    ['both', 'שני הקצוות'],
    ['start', 'התחלה'],
    ['end', 'סוף'],
  ],
};

const move = (g: Glyph, t: Target, dx: number, dy: number): Glyph => {
  const d = vec(dx, dy);
  if (t.kind === 'span') return moveSpan(g, t.span, d);
  if (t.kind === 'segment') return moveSegment(g, t.ref, d);
  return movePointGroups(g, [{ keys: t.keys, delta: d }]);
};

export const ACTIONS: readonly Action[] = [
  {
    id: 'widen',
    label: 'הרחב / צמצם',
    targets: ['span'],
    params: [{ id: 'amount', label: 'בכמה', default: 20 }],
    choices: [SPAN_MODES],
    words: ['הרחב', 'הרחיב', 'עבה', 'widen', 'thicken'],
    apply: (g, t, p, c) => (t.kind === 'span' ? widenSpan(g, t.span, p.amount, c.mode as SpanMode) : g),
  },
  {
    id: 'narrow',
    label: 'צמצם',
    targets: ['span'],
    params: [{ id: 'amount', label: 'בכמה', default: 20 }],
    choices: [SPAN_MODES],
    words: ['צמצם', 'הצר', 'רזה', 'narrow', 'thin'],
    apply: (g, t, p, c) => (t.kind === 'span' ? widenSpan(g, t.span, -p.amount, c.mode as SpanMode) : g),
  },
  {
    id: 'setWidth',
    label: 'קבע רוחב',
    targets: ['span'],
    params: [{ id: 'width', label: 'רוחב', default: 60 }],
    choices: [SPAN_MODES],
    words: ['רוחב', 'עובי', 'width'],
    apply: (g, t, p, c) => (t.kind === 'span' ? widenSpan(g, t.span, p.width - t.span.length, c.mode as SpanMode) : g),
  },
  {
    id: 'move',
    label: 'הזז',
    targets: ['span', 'segment', 'points'],
    params: [
      { id: 'dx', label: 'ימינה/שמאלה', default: 0 },
      { id: 'dy', label: 'למעלה/למטה', default: 0 },
    ],
    words: ['הזז', 'move'],
    apply: (g, t, p) => move(g, t, p.dx, p.dy),
  },
  {
    id: 'lengthen',
    label: 'הארך / קצר',
    targets: ['segment'],
    params: [{ id: 'amount', label: 'בכמה', default: 20 }],
    choices: [LENGTH_MODES],
    words: ['הארך', 'lengthen', 'extend'],
    apply: (g, t, p, c) => (t.kind === 'segment' ? lengthenSegment(g, t.ref, p.amount, c.mode as 'both') : g),
  },
  {
    id: 'shorten',
    label: 'קצר',
    targets: ['segment'],
    params: [{ id: 'amount', label: 'בכמה', default: 20 }],
    choices: [LENGTH_MODES],
    words: ['קצר', 'shorten'],
    apply: (g, t, p, c) => (t.kind === 'segment' ? lengthenSegment(g, t.ref, -p.amount, c.mode as 'both') : g),
  },
  {
    id: 'round',
    label: 'עגל פינות',
    targets: ['segment', 'points'],
    params: [{ id: 'radius', label: 'רדיוס', default: 20 }],
    words: ['עגל', 'round'],
    apply: (g, t, p) => (t.kind === 'segment' ? roundSegmentEnds(g, t.ref, p.radius) : t.kind === 'points' ? roundPoints(g, t.keys, p.radius) : g),
  },
  {
    id: 'square',
    label: 'רבע (פינה חדה)',
    targets: ['segment'],
    params: [],
    words: ['רבע', 'חדד', 'square', 'sharpen'],
    apply: (g, t) => (t.kind === 'segment' ? squareSegment(g, t.ref) : g),
  },
  {
    id: 'straighten',
    label: 'יישר',
    targets: ['segment'],
    params: [],
    words: ['יישר', 'ישר', 'straighten'],
    apply: (g, t) => (t.kind === 'segment' ? straightenSegment(g, t.ref) : g),
  },
  {
    id: 'curve',
    label: 'קמר',
    targets: ['segment'],
    params: [{ id: 'amount', label: 'כמה (מינוס פנימה)', default: 20 }],
    words: ['קמר', 'עקם', 'curve', 'bend'],
    apply: (g, t, p) => (t.kind === 'segment' ? curveSegment(g, t.ref, p.amount) : g),
  },
  {
    id: 'merge',
    label: 'חבר צורות חופפות',
    targets: ['span', 'segment', 'points'],
    params: [],
    words: ['חבר', 'אחד', 'merge', 'union'],
    apply: (g) => removeOverlaps(g),
  },
  {
    id: 'cut',
    label: 'חתוך (גשר לשבלונה)',
    targets: ['span'],
    when: (t) => t.kind === 'span' && t.span.kind === 'stroke',
    params: [{ id: 'width', label: 'רוחב החתך', default: 30 }],
    words: ['חתוך', 'חתך', 'גשר', 'cut'],
    apply: (g, t, p) => (t.kind === 'span' ? cutAcross(g, t.span, p.width) : g),
  },
  {
    id: 'addPoint',
    label: 'הוסף ריבוע באמצע',
    targets: ['segment'],
    params: [],
    words: ['הוסף', 'ריבוע', 'add'],
    apply: (g, t) => (t.kind === 'segment' ? insertPoint(g, t.ref, 0.5)?.glyph ?? g : g),
  },
  {
    id: 'deletePoints',
    label: 'מחק ריבוע (חבר קווים)',
    targets: ['points'],
    params: [],
    words: ['מחק', 'delete'],
    apply: (g, t) => (t.kind === 'points' ? deletePoints(g, t.keys) : g),
  },
];

export const actionsFor = (t: Target | null): Action[] => (t ? ACTIONS.filter((a) => a.targets.includes(t.kind) && (!a.when || a.when(t))) : []);

export const defaultParams = (a: Action): Record<string, number> => Object.fromEntries(a.params.map((p) => [p.id, p.default]));
export const defaultChoices = (a: Action): Record<string, string> => Object.fromEntries((a.choices ?? []).map((c) => [c.id, c.options[0][0]]));

// ------------------------------------------------------------------ typed commands

export interface ParsedCommand {
  readonly action: Action;
  readonly params: Record<string, number>;
  readonly choices: Record<string, string>;
}

const DIRECTIONS: Record<string, [number, number]> = {
  ימינה: [1, 0], ימין: [1, 0], right: [1, 0],
  שמאלה: [-1, 0], שמאל: [-1, 0], left: [-1, 0],
  למעלה: [0, 1], מעלה: [0, 1], up: [0, 1],
  למטה: [0, -1], מטה: [0, -1], down: [0, -1],
};

/**
 * Parse commands such as "הרחב ב־20", "רוחב 40", "הזז שמאלה 10", "עגל 15",
 * "הרחב 10 צד ראשון", "הארך 30 מהסוף". Returns an error message in Hebrew when it can't.
 */
export const parseCommand = (text: string, target: Target | null): ParsedCommand | string => {
  const words = text
    .trim()
    .replace(/[־–-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^ב(?=\d)/, '').replace(/^[ול](?=[א-ת]{3,})/, (m) => m)) // "ב20" → "20"
    .filter(Boolean);
  if (!words.length) return 'כתוב הוראה, למשל "הרחב ב־20".';
  const action = ACTIONS.find((a) => words.some((w) => a.words.includes(w.toLowerCase()) || a.words.includes(w.replace(/^ו/, ''))));
  if (!action) return `לא הבנתי. אפשר: ${ACTIONS.map((a) => a.words[0]).join(', ')}.`;
  if (!target) return 'קודם סמן קטע, רווח, עובי או נקודות.';
  if (!action.targets.includes(target.kind)) {
    const names = { span: 'רווח או עובי', segment: 'קטע', points: 'נקודות' } as const;
    return `"${action.words[0]}" עובד על ${action.targets.map((k) => names[k]).join(' / ')}. סמן אחד מהם.`;
  }
  const nums = words.map((w) => parseFloat(w.replace(/^ב/, ''))).filter((n) => Number.isFinite(n));
  const params = defaultParams(action);
  const choices = defaultChoices(action);
  if (action.id === 'move') {
    const dir = words.map((w) => DIRECTIONS[w.toLowerCase()]).find(Boolean);
    if (dir) {
      const n = nums[0] ?? 10;
      params.dx = dir[0] * n;
      params.dy = dir[1] * n;
    } else if (nums.length >= 2) {
      params.dx = nums[0];
      params.dy = nums[1];
    } else return 'לאיזה כיוון? למשל "הזז שמאלה 10".';
  } else if (action.params.length) {
    if (nums[0] === undefined) return `כמה? למשל "${action.words[0]} 20".`;
    params[action.params[0].id] = nums[0];
  }
  const joined = words.join(' ');
  if (/צד ראשון|צד א|side a/.test(joined)) choices.mode = 'a';
  if (/צד שני|צד ב|side b/.test(joined)) choices.mode = 'b';
  if (/מההתחלה|בהתחלה|start/.test(joined)) choices.mode = 'start';
  if (/מהסוף|בסוף|end/.test(joined)) choices.mode = 'end';
  return { action, params, choices };
};
