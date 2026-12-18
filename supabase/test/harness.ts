import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

/**
 * A stand-in for a Supabase project, for testing the migration without one.
 * PGlite is real Postgres compiled to WebAssembly; this adds the few things
 * Supabase provides that the migration relies on: the auth schema, auth.uid(),
 * the three API roles and the privileges Supabase hands them by default.
 */
const SUPABASE_BASELINE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create table auth.users (id uuid primary key);
  -- Supabase reads the signed-in user's id from the request's token; here a test sets it directly.
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;

  -- Supabase gives the API roles everything on new tables and functions in public,
  -- and leaves it to row-level security and revokes to take it back.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url));

export type Role = 'anon' | 'authenticated' | 'service_role';
export type Row = Record<string, any>;

export interface Db {
  /** Runs one statement the way a request from that role would, as the signed-in user `uid` if given. */
  as(role: Role, uid: string | null, sql: string, params?: unknown[]): Promise<Row[]>;
  /** Runs one statement as the database owner, like the SQL editor does. */
  admin(sql: string, params?: unknown[]): Promise<Row[]>;
  /** Adds a signed-up user and returns their id. */
  newUser(): Promise<string>;
  /** Empties every table, keeping the schema. */
  reset(): Promise<void>;
  /** Runs every migration file again, in order. */
  migrate(): Promise<void>;
}

export async function openDatabase(): Promise<Db> {
  const pg = new PGlite();
  await pg.exec(SUPABASE_BASELINE);

  const migrate = async () => {
    for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort()) {
      await pg.exec(readFileSync(MIGRATIONS + file, 'utf8'));
    }
  };
  await migrate();

  return {
    migrate,
    async admin(sql, params = []) {
      return (await pg.query<Row>(sql, params)).rows;
    },
    async as(role, uid, sql, params = []) {
      await pg.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
      await pg.exec(`set role ${role}`);
      try {
        return (await pg.query<Row>(sql, params)).rows;
      } finally {
        await pg.exec('reset role');
      }
    },
    async newUser() {
      const [row] = (await pg.query<Row>('insert into auth.users (id) values (gen_random_uuid()) returning id')).rows;
      return row!.id as string;
    },
    async reset() {
      await pg.exec('truncate auth.users cascade');
    },
  };
}
