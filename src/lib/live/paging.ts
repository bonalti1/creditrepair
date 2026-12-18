type Row = Record<string, unknown>;

/** Keep PostgREST URLs and result pages small during a busy live class. */
export async function inBatches<T>(values: readonly string[], read: (batch: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < values.length; i += 60) out.push(...await read(values.slice(i, i + 60)));
  return out;
}

/** Cursor is a unique, immutable key so rows updated during the sweep do not shift the next page. */
export async function allPages(key: string, read: (after: string | null, limit: number) => Promise<Row[]>): Promise<Row[]> {
  const result: Row[] = [];
  const size = 250;
  let after: string | null = null;
  for (;;) {
    const page = await read(after, size);
    result.push(...page);
    if (page.length < size) return result;
    const cursor = String(page.at(-1)?.[key] ?? "");
    if (!cursor || after === cursor) throw new Error("Could not advance live record page");
    after = cursor;
  }
}
