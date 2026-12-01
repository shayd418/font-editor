/** Command pattern + undo/redo history. Every edit in the app is a Command. */
import { Observable } from './observable';

export interface Command {
  readonly label: string;
  execute(): void;
  undo(): void;
}

export class History extends Observable {
  private done: Command[] = [];
  private undone: Command[] = [];

  constructor(private readonly limit = 1000) {
    super();
  }

  run(cmd: Command): void {
    cmd.execute();
    this.done.push(cmd);
    if (this.done.length > this.limit) this.done.shift();
    this.undone = [];
    this.emit();
  }

  undo(): Command | undefined {
    const cmd = this.done.pop();
    if (!cmd) return undefined;
    cmd.undo();
    this.undone.push(cmd);
    this.emit();
    return cmd;
  }

  redo(): Command | undefined {
    const cmd = this.undone.pop();
    if (!cmd) return undefined;
    cmd.execute();
    this.done.push(cmd);
    this.emit();
    return cmd;
  }

  clear(): void {
    this.done = [];
    this.undone = [];
    this.emit();
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }
  get canRedo(): boolean {
    return this.undone.length > 0;
  }
  get undoLabel(): string | undefined {
    return this.done[this.done.length - 1]?.label;
  }
  get redoLabel(): string | undefined {
    return this.undone[this.undone.length - 1]?.label;
  }
}

/** Several commands undone and redone as one step. */
export class BatchCommand implements Command {
  constructor(private readonly commands: readonly Command[], readonly label: string) {}
  execute(): void {
    for (const c of this.commands) c.execute();
  }
  undo(): void {
    for (const c of [...this.commands].reverse()) c.undo();
  }
}
