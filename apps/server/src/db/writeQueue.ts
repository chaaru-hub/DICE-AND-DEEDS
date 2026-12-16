import type { Logger } from '../logger';

/**
 * Runs database writes for one room in order (a player row must exist before
 * its session, a game must start before it ends) without making game logic
 * wait for them. A failing or throwing task is logged and the queue moves on.
 */
export class WriteQueue {
  private readonly tails = new Map<string, Promise<void>>();

  constructor(private readonly logger: Logger) {}

  enqueue(key: string, label: string, task: () => Promise<unknown>): Promise<void> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const next = previous
      .then(task)
      .then(
        () => undefined,
        (error: unknown) => {
          this.logger.error(`write task ${label} threw`, {
            key,
            error: error instanceof Error ? error.message : String(error),
          });
        },
      );
    this.tails.set(key, next);
    void next.then(() => {
      if (this.tails.get(key) === next) this.tails.delete(key);
    });
    return next;
  }

  /** Resolves once every queued write has finished. */
  async drain(): Promise<void> {
    while (this.tails.size > 0) {
      await Promise.all([...this.tails.values()]);
    }
  }
}
