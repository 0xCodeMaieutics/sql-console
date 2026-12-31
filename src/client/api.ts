import type {
  ApiError,
  CellUpdate,
  ColumnSort,
  HistoryEntry,
  LoginInfo,
  PgLogin,
  RowFilter,
  RunResult,
  ScanRange,
  ScanResult,
  Settings,
  TableInfo,
  TablePage,
  TableTail,
  Target,
  UpdatedRow,
} from "../shared/types";

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(`/api${url}`, {
    method: init?.method ?? "GET",
    headers: init?.body === undefined ? undefined : { "content-type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await response.json().catch(() => ({ error: response.statusText }))) as T | ApiError;
  if (!response.ok) {
    const error = data as ApiError;
    throw new RequestError(error.error, response.status, error.code);
  }
  return data as T;
}

function targetQuery(target: Target, extra: Record<string, string> = {}): string {
  const params: Record<string, string> =
    target.engine === "postgres"
      ? { engine: "postgres", port: String(target.port), database: target.database }
      : { engine: "sqlite", path: target.path };
  return new URLSearchParams({ ...params, ...extra }).toString();
}

function sortQuery(sort: ColumnSort | undefined): Record<string, string> {
  return sort ? { sort: sort.column, direction: sort.direction } : {};
}

function filtersQuery(filters: RowFilter[]): Record<string, string> {
  return filters.length > 0 ? { filters: JSON.stringify(filters) } : {};
}

export const api = {
  settings: () => request<Settings>("/settings"),
  saveScanRange: (scanRange: ScanRange) => request<Settings>("/settings", { method: "PUT", body: { scanRange } }),
  scan: (savedPorts: readonly number[] = []) =>
    request<ScanResult>(savedPorts.length > 0 ? `/scan?${new URLSearchParams({ ports: savedPorts.join(",") })}` : "/scan"),

  login: (port: number) => request<LoginInfo>(`/pg/${port}/login`),
  saveLogin: (port: number, login: PgLogin) =>
    request<LoginInfo>(`/pg/${port}/login`, { method: "PUT", body: login }),
  forgetLogin: (port: number) => request<LoginInfo>(`/pg/${port}/login`, { method: "DELETE" }),
  databases: (port: number, database: string) =>
    request<{ databases: string[] }>(`/pg/${port}/databases?${new URLSearchParams({ database })}`),

  recentSqlite: () => request<{ files: string[] }>("/sqlite/recent"),
  openSqlite: (path: string) => request<{ path: string }>("/sqlite/open", { method: "POST", body: { path } }),
  removeRecentSqlite: (path: string) =>
    request<{ files: string[] }>(`/sqlite/recent?${new URLSearchParams({ path })}`, { method: "DELETE" }),

  schemas: (target: Target) => request<{ schemas: string[] }>(`/session/schemas?${targetQuery(target)}`),
  tables: (target: Target, schema: string) =>
    request<{ tables: TableInfo[] }>(`/session/tables?${targetQuery(target, { schema })}`),
  rows: (target: Target, schema: string, table: string, offset: number, sort?: ColumnSort, filters: RowFilter[] = []) =>
    request<TablePage>(
      `/session/rows?${targetQuery(target, { schema, table, offset: String(offset), ...sortQuery(sort), ...filtersQuery(filters) })}`,
    ),
  tail: (target: Target, schema: string, table: string, sort?: ColumnSort, filters: RowFilter[] = []) =>
    request<TableTail>(
      `/session/rows/tail?${targetQuery(target, { schema, table, ...sortQuery(sort), ...filtersQuery(filters) })}`,
    ),
  truncate: (target: Target, schema: string, table: string) =>
    request<{ ok: true }>(`/session/truncate?${targetQuery(target)}`, { method: "POST", body: { schema, table } }),
  updateCell: (target: Target, update: CellUpdate) =>
    request<UpdatedRow>(`/session/cell?${targetQuery(target)}`, { method: "POST", body: update }),
  run: (target: Target, sql: string) =>
    request<RunResult>(`/session/run?${targetQuery(target)}`, { method: "POST", body: { sql } }),
  history: (target: Target) => request<{ entries: HistoryEntry[] }>(`/session/history?${targetQuery(target)}`),
  removeHistoryEntry: (target: Target, id: number) =>
    request<{ entries: HistoryEntry[] }>(`/session/history/${id}?${targetQuery(target)}`, { method: "DELETE" }),
  clearHistory: (target: Target) =>
    request<{ entries: HistoryEntry[] }>(`/session/history?${targetQuery(target)}`, { method: "DELETE" }),
};

export { targetKey } from "../shared/types";

const lastDatabaseKey = (port: number) => `sql-console:last-database:${port}`;

export const lastDatabase = {
  get: (port: number) => localStorage.getItem(lastDatabaseKey(port)) ?? undefined,
  set: (port: number, database: string) => localStorage.setItem(lastDatabaseKey(port), database),
};

const SAVED_PORTS_KEY = "sql-console:saved-ports";

function readSavedPorts(): number[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SAVED_PORTS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((p): p is number => Number.isInteger(p) && p >= 1 && p <= 65535) : [];
  } catch {
    return [];
  }
}

/** Ports the user added by hand (e.g. 54322); kept in this browser and probed on every scan. */
export const savedPorts = {
  get: readSavedPorts,
  set: (ports: readonly number[]) => localStorage.setItem(SAVED_PORTS_KEY, JSON.stringify(ports)),
};
