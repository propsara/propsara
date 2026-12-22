/**
 * The readable schema (spec 2026-12-17-schema-migrations, R8): reads a database's tables from the Postgres catalogue
 * into a plain object, and writes that object as api/src/schema.ts. Only table definitions are read, never rows.
 *
 *   npm run db:schema    rebuild api/src/schema.ts from a fresh database made only from api/migrations
 */
import { openDb, type Tx } from "./db.js";
import { MIGRATIONS_DIR, migrate, readMigrations } from "./migrations.js";

export interface ColumnInfo {
  readonly type: string;
  /** Only written when the column allows nulls. */
  readonly nullable?: true;
  readonly default?: string;
  readonly primaryKey?: true;
  /** "table.column" */
  readonly references?: string;
  readonly onDelete?: string;
  readonly onUpdate?: string;
  readonly identity?: string;
  readonly generated?: string;
}

export interface TableInfo {
  readonly columns: { readonly [name: string]: ColumnInfo };
  /** Only for a primary key over several columns; a one-column key is marked on the column. */
  readonly primaryKey?: readonly string[];
  readonly unique?: readonly (readonly string[])[];
  /** Everything else, by name, as Postgres writes it: checks, foreign keys over several columns, exclusions. */
  readonly constraints?: { readonly [name: string]: string };
  /** Indexes that do not back a primary key or unique constraint: their columns, plus UNIQUE, USING and WHERE when present. */
  readonly indexes?: { readonly [name: string]: string };
}

export type SchemaInfo = { readonly [table: string]: TableInfo };

type Mutable<T> = { -readonly [K in keyof T]: T[K] extends object ? Mutable<T[K]> : T[K] };

const ACTIONS: Record<string, string | undefined> = { a: undefined, r: "restrict", c: "cascade", n: "set null", d: "set default" };
const SERIALS: Record<string, string> = { integer: "serial", bigint: "bigserial", smallint: "smallserial" };
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0); // not the database's collation, which may differ

/** Reads every table in the public schema except schema_migrations. */
export async function describeSchema(db: Tx): Promise<SchemaInfo> {
  const tables = (await db.query<{ name: string }>(
    `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname <> 'schema_migrations'`,
  )).rows.map((r) => r.name).sort(byName);

  const out: Record<string, TableInfo> = {};
  for (const table of tables) {
    const rel = `public.${JSON.stringify(table)}`; // a quoted identifier, for ::regclass
    const columns: Record<string, Mutable<ColumnInfo>> = {};
    const cols = await db.query<{ name: string; type: string; notnull: boolean; def: string | null; identity: string; generated: string }>(
      `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS notnull,
              pg_get_expr(d.adbin, d.adrelid) AS def, a.attidentity AS identity, a.attgenerated AS generated
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`, [rel]);
    for (const c of cols.rows) {
      const col: Mutable<ColumnInfo> = { type: c.type };
      // A SERIAL column is an integer whose default is its own sequence (R8.4).
      const own = new RegExp(`^nextval\\('(public\\.)?"?${table}_${c.name}_seq"?'::regclass\\)$`);
      if (c.def && SERIALS[c.type] && own.test(c.def)) col.type = SERIALS[c.type];
      else if (c.def && c.generated === "s") col.generated = c.def;
      else if (c.def) col.default = c.def;
      if (!c.notnull) col.nullable = true;
      if (c.identity) col.identity = c.identity === "a" ? "always" : "by default";
      columns[c.name] = col;
    }

    const info: Mutable<TableInfo> = { columns };
    const cons = await db.query<{ name: string; type: string; def: string; cols: string[]; ftable: string | null; fcols: string[]; ondelete: string; onupdate: string }>(
      `SELECT con.conname AS name, con.contype AS type, pg_get_constraintdef(con.oid) AS def,
              ARRAY(SELECT a.attname FROM unnest(con.conkey) WITH ORDINALITY k(n, i)
                    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n ORDER BY k.i)::text[] AS cols,
              CASE WHEN con.contype = 'f' THEN (SELECT relname FROM pg_class WHERE oid = con.confrelid) END AS ftable,
              ARRAY(SELECT a.attname FROM unnest(con.confkey) WITH ORDINALITY k(n, i)
                    JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n ORDER BY k.i)::text[] AS fcols,
              con.confdeltype AS ondelete, con.confupdtype AS onupdate
       FROM pg_constraint con WHERE con.conrelid = $1::regclass`, [rel]);
    const unique: string[][] = [];
    const other: Record<string, string> = {};
    for (const k of [...cons.rows].sort((a, b) => byName(a.name, b.name))) {
      if (k.type === "p" && k.cols.length === 1) columns[k.cols[0]].primaryKey = true;
      else if (k.type === "p") info.primaryKey = k.cols;
      else if (k.type === "u") unique.push(k.cols);
      else if (k.type === "f" && k.cols.length === 1) {
        const col = columns[k.cols[0]];
        col.references = `${k.ftable}.${k.fcols[0]}`;
        if (ACTIONS[k.ondelete]) col.onDelete = ACTIONS[k.ondelete];
        if (ACTIONS[k.onupdate]) col.onUpdate = ACTIONS[k.onupdate];
      } else if (k.type === "c" || k.type === "f" || k.type === "x") other[k.name] = k.def;
      // Postgres 18 also lists NOT NULL as constraints ('n'); nullability is already on the column.
    }
    if (unique.length) info.unique = unique.sort((a, b) => byName(a.join(","), b.join(",")));
    if (Object.keys(other).length) info.constraints = other;

    const idx = await db.query<{ name: string; def: string }>(
      `SELECT i.relname AS name, pg_get_indexdef(x.indexrelid) AS def
       FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid
       WHERE x.indrelid = $1::regclass
         AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = x.indexrelid AND c.contype IN ('p', 'u', 'x'))`, [rel]);
    const indexes: Record<string, string> = {};
    for (const i of [...idx.rows].sort((a, b) => byName(a.name, b.name))) {
      // CREATE UNIQUE INDEX users_phone_uq ON public.users USING btree (phone) WHERE (phone <> ''::text)
      const m = /^CREATE (UNIQUE )?INDEX \S+ ON (?:ONLY )?\S+ USING (\w+) (.*)$/.exec(i.def);
      indexes[i.name] = m ? `${m[1] ?? ""}${m[2] === "btree" ? "" : `USING ${m[2]} `}${m[3]}` : i.def;
    }
    if (Object.keys(indexes).length) info.indexes = indexes;
    out[table] = info;
  }
  return out;
}

const key = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));
const str = (v: unknown) => JSON.stringify(v);
const COLUMN_KEYS = ["type", "nullable", "default", "primaryKey", "references", "onDelete", "onUpdate", "identity", "generated"] as const;

/** The text of api/src/schema.ts. The same schema always gives the same text (R8.5). */
export function renderSchema(schema: SchemaInfo, migrations?: readonly string[]): string {
  const lines = [
    "// Generated by `npm run db:schema` from api/migrations. Do not edit: add a migration, then run it again.",
    "// Spec 2026-12-17-schema-migrations, R8. Tables are in alphabetical order, columns in the table's order.",
    "// A column allows nulls only when it says nullable: true.",
    "",
    'import type { SchemaInfo } from "./schemaDescribe.js";',
    "",
    "export const schema = {",
  ];
  for (const [table, t] of Object.entries(schema)) {
    lines.push(`  ${key(table)}: {`, "    columns: {");
    for (const [name, c] of Object.entries(t.columns)) {
      const parts = COLUMN_KEYS.filter((k) => c[k] !== undefined).map((k) => `${k}: ${str(c[k])}`);
      lines.push(`      ${key(name)}: { ${parts.join(", ")} },`);
    }
    lines.push("    },");
    if (t.primaryKey) lines.push(`    primaryKey: [${t.primaryKey.map(str).join(", ")}],`);
    if (t.unique) lines.push(`    unique: [${t.unique.map((u) => `[${u.map(str).join(", ")}]`).join(", ")}],`);
    for (const group of ["constraints", "indexes"] as const) {
      const entries = Object.entries(t[group] ?? {});
      if (!entries.length) continue;
      lines.push(`    ${group}: {`, ...entries.map(([n, d]) => `      ${key(n)}: ${str(d)},`), "    },");
    }
    lines.push("  },");
  }
  lines.push("} as const satisfies SchemaInfo;", "");
  if (migrations) {
    lines.push(
      "/** Every migration this version of the code includes, in order. The System page compares it with the database",
      " *  (spec 2026-12-22-admin-system-page, D6): the deployed API has no api/migrations folder to read. */",
      "export const migrations = [", ...migrations.map((m) => `  ${str(m)},`), "] as const;", "");
  }
  return lines.join("\n");
}

export const SCHEMA_FILE = new URL("./schema.ts", import.meta.url);

/** Builds a fresh in-memory database from the migrations alone and renders its schema (R8.2). */
export async function generateSchemaText(dir = MIGRATIONS_DIR): Promise<string> {
  const db = await openDb(undefined, undefined);
  try {
    await migrate(db, { dir });
    return renderSchema(await describeSchema(db), readMigrations(dir).map((m) => m.name));
  } finally { await db.close(); }
}

const COLUMN_LABELS: Record<(typeof COLUMN_KEYS)[number], string> = {
  type: "type", nullable: "allows nulls", default: "default", primaryKey: "primary key", references: "references",
  onDelete: "on delete", onUpdate: "on update", identity: "identity", generated: "generated as",
};

/**
 * One line per difference between the schema the migrations make (`expected`, from schema.ts) and a database's (`actual`),
 * for the production build log (R8.6). Column order is not compared.
 */
export function compareSchemas(expected: SchemaInfo, actual: SchemaInfo, where = "production"): string[] {
  const out: string[] = [];
  const onlyIn = (what: string, inExpected: boolean) =>
    out.push(`${what}: ${inExpected ? `in schema.ts, missing in ${where}` : `in ${where}, not in schema.ts`}`);
  const both = (what: string, e: string, a: string) => out.push(`${what}: ${e} in schema.ts, ${a} in ${where}`);
  const names = (a: object, b: object) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort(byName);

  for (const table of names(expected, actual)) {
    const e = expected[table], a = actual[table];
    if (!e || !a) { onlyIn(`table ${table}`, !!e); continue; }
    for (const col of names(e.columns, a.columns)) {
      const ec = e.columns[col], ac = a.columns[col];
      if (!ec || !ac) { onlyIn(`column ${table}.${col}`, !!ec); continue; }
      for (const k of COLUMN_KEYS) {
        if (ec[k] === ac[k]) continue;
        const what = `column ${table}.${col}`;
        // Yes-or-no properties: "allows nulls in production, not in schema.ts".
        if (k === "nullable" || k === "primaryKey") out.push(`${what}: ${COLUMN_LABELS[k]} ${ec[k] ? `in schema.ts, not in ${where}` : `in ${where}, not in schema.ts`}`);
        else both(what, `${COLUMN_LABELS[k]} ${ec[k] ?? "none"}`, String(ac[k] ?? "none"));
      }
    }
    const pk = (t: TableInfo) => (t.primaryKey ? `(${t.primaryKey.join(", ")})` : "none");
    if (pk(e) !== pk(a)) both(`table ${table}`, `primary key ${pk(e)}`, pk(a));
    const uniques = (t: TableInfo) => new Set((t.unique ?? []).map((u) => `(${u.join(", ")})`));
    const eu = uniques(e), au = uniques(a);
    for (const u of [...new Set([...eu, ...au])].sort(byName)) if (!eu.has(u) || !au.has(u)) onlyIn(`unique ${u} on ${table}`, eu.has(u));
    for (const group of ["constraints", "indexes"] as const) {
      const eg = e[group] ?? {}, ag = a[group] ?? {};
      const label = group === "indexes" ? "index" : "constraint";
      for (const n of names(eg, ag)) {
        if (eg[n] === undefined || ag[n] === undefined) onlyIn(`${label} ${n}`, eg[n] !== undefined);
        else if (eg[n] !== ag[n]) both(`${label} ${n}`, eg[n], ag[n]);
      }
    }
  }
  return out;
}
