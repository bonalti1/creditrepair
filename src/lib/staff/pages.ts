// The database API caps a single response. Apply a stable order *before* paging and
// preserve the caller's RLS context. Never return the first page as a complete list
// after a later read fails. The query builder replaces offset/limit on each range.
type Page = PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
interface PagedQuery {
  order(column: string): this;
  range(from: number, to: number): Page;
}
type Row = Record<string, unknown>;
const KEY: Record<string, string[]> = {
  staff_preferences: ["user_id"], staff_alert_topics: ["user_id", "topic"],
  review_requests: ["user_id"], staff_members: ["user_id"], client_assignments: ["user_id"], aftercare_marks: ["seq"],
  program_completions: ["user_id"], notification_settings: ["user_id"], client_service_options: ["user_id"],
  autopilot_ready_rounds: ["user_id", "round_number", "plan_key"], letter_items: ["letter_id", "item_id"],
};
export async function readPages(query: PagedQuery, table: string, optional = false): Promise<Row[]> {
  for (const key of KEY[table] ?? ["id"]) query.order(key);
  const rows: Row[] = [];
  const pageSize = 400;
  for (;;) {
    const { data, error } = await query.range(rows.length, rows.length + pageSize - 1);
    if (error) {
      if (optional && !rows.length && (error.code === "42P01" || error.code === "PGRST205")) return [];
      throw new Error(`${table}: ${error.message}`);
    }
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

/** Keep the REST request line short even with thousands of UUIDs. */
export async function byIdBatch(ids: string[], read: (slice: string[]) => Promise<Row[]>): Promise<Row[]> {
  const all: Row[] = [];
  for (let i = 0; i < ids.length; i += 75) all.push(...await read(ids.slice(i, i + 75)));
  return all;
}
