// The team's accounts (lib/roles): one row a person, with a scrypt hash of their password (lib/passwords), kept in the
// same Neon Postgres as shared saving (lib/shared-store), in its own table so no screen's saved data can reach a hash;
// and the workspace's sign-in setting (whether the team password still opens Structor). Locally, without a database, a
// JSON file under .data/ stands in. Server only.

import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import type { Role } from "./roles";

export type Account = { id: string; email: string; name: string; role: Role; disabled: boolean; createdAt: string; updatedAt: string };
export type StoredAccount = Account & { hash: string };
export type AccountChanges = Partial<Pick<StoredAccount, "name" | "role" | "disabled" | "hash">>;
export type SignInSettings = { teamSignIn: boolean };

export interface AccountStore {
  list(): Promise<Account[]>;
  byEmail(email: string): Promise<StoredAccount | null>;
  byId(id: string): Promise<StoredAccount | null>;
  /** Adds a person; refused (null) when the email is taken. */
  create(input: { email: string; name: string; role: Role; hash: string }): Promise<Account | null>;
  update(id: string, changes: AccountChanges): Promise<Account | null>;
  remove(id: string): Promise<boolean>;
  settings(): Promise<SignInSettings>;
  saveSettings(settings: SignInSettings): Promise<void>;
}

/** An email as compared and kept: trimmed, lower case. */
export const emailKey = (email: string): string => email.trim().toLowerCase();
export const validEmail = (email: unknown): email is string => typeof email === "string" && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email.trim());
const newId = () => randomBytes(9).toString("hex");
const DEFAULT_SETTINGS: SignInSettings = { teamSignIn: true };
const publicAccount = ({ hash: _hash, ...account }: StoredAccount): Account => account;

type Row = { id: string; email: string; name: string; role: Role; hash: string; disabled: boolean; created_at: string | Date; updated_at: string | Date };
const fromRow = (r: Row): StoredAccount => ({ id: r.id, email: r.email, name: r.name, role: r.role, hash: r.hash, disabled: !!r.disabled, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString() });

function postgresStore(url: string): AccountStore {
  const sql = neon(url);
  let ready: Promise<unknown> | null = null;
  const tables = () => ready ??= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS structor_accounts (id text PRIMARY KEY, email text NOT NULL UNIQUE, name text NOT NULL, role text NOT NULL, hash text NOT NULL, disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`;
    await sql`CREATE TABLE IF NOT EXISTS structor_account_settings (key text PRIMARY KEY, value text NOT NULL)`;
  })().catch(error => { ready = null; throw error; });
  const one = async (rows: Promise<unknown>) => { const found = ((await rows) as Row[])[0]; return found ? fromRow(found) : null; };
  return {
    async list() { await tables(); return ((await sql`SELECT * FROM structor_accounts ORDER BY lower(name)`) as Row[]).map(r => publicAccount(fromRow(r))); },
    async byEmail(email) { await tables(); return one(sql`SELECT * FROM structor_accounts WHERE email = ${emailKey(email)}`); },
    async byId(id) { await tables(); return one(sql`SELECT * FROM structor_accounts WHERE id = ${id}`); },
    async create({ email, name, role, hash }) {
      await tables();
      const created = await one(sql`INSERT INTO structor_accounts (id, email, name, role, hash) VALUES (${newId()}, ${emailKey(email)}, ${name.trim()}, ${role}, ${hash}) ON CONFLICT (email) DO NOTHING RETURNING *`);
      return created ? publicAccount(created) : null;
    },
    async update(id, changes) {
      await tables();
      const current = await one(sql`SELECT * FROM structor_accounts WHERE id = ${id}`);
      if (!current) return null;
      const next = { ...current, ...changes };
      const saved = await one(sql`UPDATE structor_accounts SET name = ${next.name}, role = ${next.role}, disabled = ${next.disabled}, hash = ${next.hash}, updated_at = now() WHERE id = ${id} RETURNING *`);
      return saved ? publicAccount(saved) : null;
    },
    async remove(id) { await tables(); return ((await sql`DELETE FROM structor_accounts WHERE id = ${id} RETURNING id`) as unknown[]).length > 0; },
    async settings() {
      await tables();
      const found = ((await sql`SELECT value FROM structor_account_settings WHERE key = 'sign-in'`) as { value: string }[])[0];
      try { return found ? { ...DEFAULT_SETTINGS, ...JSON.parse(found.value) } : DEFAULT_SETTINGS; } catch { return DEFAULT_SETTINGS; }
    },
    async saveSettings(settings) {
      await tables();
      await sql`INSERT INTO structor_account_settings (key, value) VALUES ('sign-in', ${JSON.stringify(settings)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    },
  };
}

/** The accounts in a JSON file: a local copy without a database, and the checks. */
export function fileAccountStore(file: string): AccountStore {
  type Saved = { accounts: StoredAccount[]; settings: SignInSettings };
  const read = async (): Promise<Saved> => {
    try { const saved = JSON.parse(await fs.readFile(file, "utf8")) as Saved; return { accounts: saved.accounts ?? [], settings: { ...DEFAULT_SETTINGS, ...saved.settings } }; }
    catch { return { accounts: [], settings: DEFAULT_SETTINGS }; }
  };
  const write = async (saved: Saved) => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, JSON.stringify(saved, null, 1)); };
  return {
    async list() { return (await read()).accounts.map(publicAccount).sort((a, b) => a.name.localeCompare(b.name)); },
    async byEmail(email) { return (await read()).accounts.find(a => a.email === emailKey(email)) ?? null; },
    async byId(id) { return (await read()).accounts.find(a => a.id === id) ?? null; },
    async create({ email, name, role, hash }) {
      const saved = await read();
      if (saved.accounts.some(a => a.email === emailKey(email))) return null;
      const at = new Date().toISOString();
      const account: StoredAccount = { id: newId(), email: emailKey(email), name: name.trim(), role, hash, disabled: false, createdAt: at, updatedAt: at };
      await write({ ...saved, accounts: [...saved.accounts, account] });
      return publicAccount(account);
    },
    async update(id, changes) {
      const saved = await read();
      const current = saved.accounts.find(a => a.id === id);
      if (!current) return null;
      const next: StoredAccount = { ...current, ...changes, updatedAt: new Date().toISOString() };
      await write({ ...saved, accounts: saved.accounts.map(a => a.id === id ? next : a) });
      return publicAccount(next);
    },
    async remove(id) {
      const saved = await read();
      if (!saved.accounts.some(a => a.id === id)) return false;
      await write({ ...saved, accounts: saved.accounts.filter(a => a.id !== id) });
      return true;
    },
    async settings() { return (await read()).settings; },
    async saveSettings(settings) { const saved = await read(); await write({ ...saved, settings }); },
  };
}

let store: AccountStore | null | undefined;
/** The accounts: Neon when the database is connected, the local file in development, none otherwise. */
export function accountStore(): AccountStore | null {
  if (store !== undefined) return store;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  store = url ? postgresStore(url) : process.env.NODE_ENV !== "production" ? fileAccountStore(path.join(process.cwd(), ".data", "accounts.json")) : null;
  return store;
}
