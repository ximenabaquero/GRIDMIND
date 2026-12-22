import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_SESSION_ERROR } from "@/app/db/queries/_auth";

// The real queries run against this fake Supabase client: three tables, and an answer
// that is never longer than `maxRows`, as PostgREST's "Max rows" setting does.
type Row = Record<string, unknown>;
interface SentQuery {
  table: string;
  columns: string;
  count: unknown;
  filters: [string, unknown][];
  order: [string, unknown];
  range: [number, number];
}
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  maxRows: 1000,
  session: { user: { id: "user-1" } } as { user: { id: string } } | null,
  /** Fails the request with this number (1 = the first one). */
  failRequest: 0,
  requests: [] as SentQuery[],
}));

vi.mock("@/app/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: db.session }, error: null }) },
    from: (table: string) => ({
      select: (columns: string, options?: { count?: string }) => {
        const request: SentQuery = { table, columns, count: options?.count, filters: [], order: ["", null], range: [0, 0] };
        const query = {
          eq: (column: string, value: unknown) => {
            request.filters.push([column, value]);
            return query;
          },
          order: (column: string, options: unknown) => {
            request.order = [column, options];
            return query;
          },
          range: (from: number, to: number) => {
            request.range = [from, to];
            return query;
          },
          then: (resolve: (answer: unknown) => void) => {
            db.requests.push(request);
            if (db.requests.length === db.failRequest) {
              return resolve({ data: null, error: new Error("offline"), count: null });
            }
            const [orderColumn] = request.order;
            const matching = (db.tables[table] ?? [])
              .filter((row) => request.filters.every(([column, value]) => row[column] === value))
              .sort((a, b) => (String(a[orderColumn]) < String(b[orderColumn]) ? -1 : 1));
            const [from, to] = request.range;
            const data = matching.slice(from, Math.min(to + 1, from + db.maxRows));
            return resolve({ data, error: null, count: matching.length });
          },
        };
        return query;
      },
    }),
  },
}));

const { EXPORT_PAGE_SIZE, getExportRows } = await import("@/app/features/export/exportQueries");

const cells = (n: number, userId = "user-1"): Row[] =>
  // Stored in no particular order: the query has to ask for one.
  Array.from({ length: n }, (_, i) => ({ id: `cell-${String((i * 7919) % n).padStart(5, "0")}`, user_id: userId }));
const ids = (rows: Row[]) => rows.map((row) => row.id);
const requestsTo = (table: string) => db.requests.filter((r) => r.table === table);

describe("getExportRows", () => {
  beforeEach(() => {
    db.tables = {
      tracks: [
        { id: "guitar", user_id: "user-1", archived_at: null },
        { id: "piano", user_id: "user-1", archived_at: 1767225600000 },
        { id: "theirs", user_id: "user-2", archived_at: null },
      ],
      cells: [...cells(3), ...cells(2, "user-2")],
      boss_results: [
        { user_id: "user-1", week_id: "2026-W50", pct: 95 },
        { user_id: "user-1", week_id: "2026-W49", pct: 100 },
        { user_id: "user-2", week_id: "2026-W50", pct: 10 },
      ],
    };
    db.maxRows = 1000;
    db.session = { user: { id: "user-1" } };
    db.failRequest = 0;
    db.requests = [];
  });

  it("reads the user's tracks (archived too), cells and boss results, one request each", async () => {
    const rows = await getExportRows({ withBossResults: true });
    expect(ids(rows.tracks)).toEqual(["guitar", "piano"]);
    expect(ids(rows.cells)).toEqual(["cell-00000", "cell-00001", "cell-00002"]);
    expect(rows.bossResults.map((r) => r.week_id)).toEqual(["2026-W49", "2026-W50"]);
    expect(db.requests).toHaveLength(3);
    for (const request of db.requests) {
      expect(request.columns).toBe("*");
      expect(request.count).toBe("exact");
      // Narrowed to the signed-in user and nothing else: no archived_at filter.
      expect(request.filters).toEqual([["user_id", "user-1"]]);
      expect(request.range).toEqual([0, EXPORT_PAGE_SIZE - 1]);
    }
    expect(db.requests.map((r) => [r.table, r.order[0]])).toEqual(
      expect.arrayContaining([["tracks", "id"], ["cells", "id"], ["boss_results", "week_id"]])
    );
  });

  it("doesn't ask for the boss results when the export doesn't use them", async () => {
    const rows = await getExportRows({ withBossResults: false });
    expect(rows.bossResults).toEqual([]);
    expect(requestsTo("boss_results")).toHaveLength(0);
    expect(rows.tracks).toHaveLength(2);
    expect(rows.cells).toHaveLength(3);
  });

  it("reads a table longer than a page to the end, without gaps or repeats", async () => {
    db.tables.cells = cells(2345);
    const rows = await getExportRows({ withBossResults: false });
    expect(requestsTo("cells").map((r) => r.range)).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(rows.cells).toHaveLength(2345);
    expect(new Set(ids(rows.cells)).size).toBe(2345);
    expect(ids(rows.cells)).toEqual([...ids(rows.cells)].sort());
  });

  it("stops at a table that fills its last page exactly", async () => {
    db.tables.cells = cells(2000);
    const rows = await getExportRows({ withBossResults: false });
    expect(rows.cells).toHaveLength(2000);
    expect(requestsTo("cells")).toHaveLength(2);
  });

  it("keeps going when the server answers with fewer rows than it was asked for", async () => {
    db.maxRows = 400;
    db.tables.cells = cells(1001);
    const rows = await getExportRows({ withBossResults: false });
    expect(requestsTo("cells").map((r) => r.range[0])).toEqual([0, 400, 800]);
    expect(rows.cells).toHaveLength(1001);
    expect(new Set(ids(rows.cells)).size).toBe(1001);
  });

  it("answers with nothing, not an error, for a user with no data", async () => {
    db.tables = {};
    await expect(getExportRows({ withBossResults: true })).resolves.toEqual({ tracks: [], cells: [], bossResults: [] });
    expect(db.requests).toHaveLength(3);
  });

  it("rejects when a page fails, instead of returning the pages it already has", async () => {
    db.tables.cells = cells(2345);
    db.tables.tracks = [];
    // tracks is request 1 and the first page of cells is request 2: fail a later page.
    db.failRequest = 3;
    await expect(getExportRows({ withBossResults: false })).rejects.toThrow("offline");
  });

  it("rejects without a session, before asking for anything", async () => {
    db.session = null;
    await expect(getExportRows({ withBossResults: true })).rejects.toThrow(NO_SESSION_ERROR);
    expect(db.requests).toHaveLength(0);
  });
});
