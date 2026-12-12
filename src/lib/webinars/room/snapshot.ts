// What every viewer's screen follows during a class (docs/WEBINAR-PLAN.md,
// step 3): the step of the run of show, the question on screen, whether the
// next-step card is showing, and who is on stage. Hundreds of phones ask for
// it every few seconds; the database is read once per change (revision), not
// once per phone. The video itself never goes through here.

export interface ClassSnapshot {
  revision: number;
  step: number;
  onAir: { text: string; count: number } | null;
  nextStepShown: boolean;
  /** "Rosa G." only. */
  onStage: string[];
}

export interface SnapshotCacheOptions<T extends { revision: number } = ClassSnapshot> {
  /** Reads the class's current revision cheaply (one small row). */
  readRevision: () => Promise<number>;
  /** Builds the full snapshot (the expensive read). */
  load: () => Promise<T>;
  /** How long a revision check is trusted, in ms (viewers poll; staff changes bump the revision). */
  revisionTtlMs: number;
  now: () => number;
}

/**
 * One cache per class per server. Concurrent requests share one load; a
 * revision check is made at most once per `revisionTtlMs`.
 */
export class SnapshotCache<T extends { revision: number } = ClassSnapshot> {
  private snapshot: T | null = null;
  private checkedAt = -Infinity;
  private pending: Promise<T> | null = null;
  constructor(private readonly opts: SnapshotCacheOptions<T>) {}

  async get(): Promise<T> {
    if (this.pending) return this.pending;
    const fresh = this.snapshot && this.opts.now() - this.checkedAt < this.opts.revisionTtlMs;
    if (fresh) return this.snapshot!;
    this.pending = (async () => {
      try {
        const revision = await this.opts.readRevision();
        this.checkedAt = this.opts.now();
        if (this.snapshot && this.snapshot.revision === revision) return this.snapshot;
        this.snapshot = await this.opts.load();
        return this.snapshot;
      } finally {
        this.pending = null;
      }
    })();
    return this.pending;
  }

  /** Staff changed something on this server: drop the trust in the last check. */
  invalidate(): void {
    this.checkedAt = -Infinity;
  }
}

/** A viewer that already has this revision gets "not modified" (no body). */
export function notModified(snapshot: { revision: number }, viewerRevision: number | null): boolean {
  return viewerRevision !== null && viewerRevision === snapshot.revision;
}
