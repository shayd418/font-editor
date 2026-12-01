import type { Tool } from './Tool';
import { SelectTool } from './SelectTool';

/** Register tools here; the toolbar and editor pick them up automatically. */
export const createTools = (): Tool[] => [new SelectTool()];
