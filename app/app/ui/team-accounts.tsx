"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Copy, KeyRound, LogOut, Trash2, UserPlus } from "lucide-react";
import type { Account } from "../../lib/account-store";
import { loadMe, useMe } from "../../lib/current-user";
import { canManageAccounts, ROLES, roleName, type Role } from "../../lib/roles";
import { Badge, Button, Panel } from "./shared";
import "./team-accounts.css";

// People & roles (Marcel's Features list, item 34, priority 1): each person signs in with their own email and password,
// acts under their own name, and their role says what they may change (lib/roles). Your account for everyone (password,
// sign out); the team's accounts and the team password for a division leader.

type Notify = (message: string) => void;
const call = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, { cache: "no-store", headers: { "content-type": "application/json" }, ...init });
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Structor answered ${response.status}.`);
  return body;
};

export function TeamAccounts({ notify }: { notify: Notify }) {
  const me = useMe();
  useEffect(() => { void loadMe(); }, []);
  return <div className="team-accounts">
    <YourAccount notify={notify}/>
    {me && canManageAccounts(me.role) ? <ManageAccounts notify={notify}/> : <Panel title="The team's accounts" subtitle="Managed by a division leader">
      <p className="team-note">A division leader adds people, sets their roles and resets passwords here.</p>
      <RoleList/>
    </Panel>}
  </div>;
}

function RoleList() {
  return <dl className="team-roles">{ROLES.map(r => <div key={r.id}><dt>{r.name}</dt><dd>{r.can}</dd></div>)}</dl>;
}

function YourAccount({ notify }: { notify: Notify }) {
  const me = useMe();
  const [form, setForm] = useState({ current: "", password: "", again: "" });
  const [busy, setBusy] = useState(false);
  async function change(event: FormEvent) {
    event.preventDefault();
    if (form.password !== form.again) { notify("The new password and its repeat aren't the same."); return; }
    setBusy(true);
    try { await call("/api/me", { method: "PATCH", body: JSON.stringify({ current: form.current, password: form.password }) }); setForm({ current: "", password: "", again: "" }); notify("Your password is changed."); }
    catch (error) { notify(error instanceof Error ? error.message : "Your password couldn't be changed."); }
    finally { setBusy(false); }
  }
  async function signOut() {
    await fetch("/api/login", { method: "DELETE" }).catch(() => null);
    window.location.replace("/login");
  }
  return <Panel title="Your account" subtitle={me ? (me.kind === "account" ? `${me.name} · ${me.email}` : "Signed in with the team password") : "Checking who is signed in…"}>
    {me && <div className="team-you">
      <p>{me.kind === "account" ? <>Your role: <strong>{me.roleName}</strong>. {ROLES.find(r => r.id === me.role)?.can} Changes you make are recorded under your name.</>
        : <>The team password opens everything, as a division leader would, and changes are recorded under one name. Ask your division leader for your own account, so your changes carry your name.</>}</p>
      {me.kind === "account" && <form className="team-form" onSubmit={change}>
        <label className="ui-field">Current password<input type="password" autoComplete="current-password" required value={form.current} onChange={e => setForm({ ...form, current: e.target.value })}/></label>
        <label className="ui-field">New password<input type="password" autoComplete="new-password" required minLength={10} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })}/></label>
        <label className="ui-field">New password again<input type="password" autoComplete="new-password" required minLength={10} value={form.again} onChange={e => setForm({ ...form, again: e.target.value })}/></label>
        <Button type="submit" disabled={busy}><KeyRound size={15}/>{busy ? "Changing…" : "Change password"}</Button>
      </form>}
      <Button onClick={() => void signOut()}><LogOut size={15}/>Sign out</Button>
    </div>}
  </Panel>;
}

function ManageAccounts({ notify }: { notify: Notify }) {
  const me = useMe();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [teamSignIn, setTeamSignIn] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<{ name: string; email: string; role: Role }>({ name: "", email: "", role: "estimator" });
  const [shown, setShown] = useState<{ name: string; email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function reload() {
    try { const answer = await call<{ accounts: Account[]; teamSignIn: boolean }>("/api/accounts"); setAccounts(answer.accounts); setTeamSignIn(answer.teamSignIn); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "The accounts couldn't be read."); }
  }
  useEffect(() => { void reload(); }, []);
  async function act<T>(run: () => Promise<T>, done: (answer: T) => void) {
    setBusy(true);
    try { done(await run()); await reload(); }
    catch (e) { notify(e instanceof Error ? e.message : "That couldn't be saved."); }
    finally { setBusy(false); }
  }
  function add(event: FormEvent) {
    event.preventDefault();
    void act(() => call<{ account: Account; password: string }>("/api/accounts", { method: "POST", body: JSON.stringify(draft) }), answer => {
      setShown({ name: answer.account.name, email: answer.account.email, password: answer.password });
      setDraft({ name: "", email: "", role: draft.role });
      notify(`${answer.account.name} added as ${roleName(answer.account.role)}.`);
    });
  }
  const patch = (account: Account, changes: Record<string, unknown>, message: string) => act(() => call<{ account: Account; password?: string }>("/api/accounts", { method: "PATCH", body: JSON.stringify({ id: account.id, ...changes }) }), answer => {
    if (answer.password) setShown({ name: account.name, email: account.email, password: answer.password });
    notify(message);
  });
  const remove = (account: Account) => { if (window.confirm(`Remove ${account.name}'s account? They won't be able to sign in. What they did stays, under their name.`)) void act(() => call(`/api/accounts?id=${encodeURIComponent(account.id)}`, { method: "DELETE" }), () => notify(`${account.name}'s account removed.`)); };
  const toggleTeam = (on: boolean) => act(() => call<{ teamSignIn: boolean }>("/api/accounts", { method: "PUT", body: JSON.stringify({ teamSignIn: on }) }), answer => { void loadMe(true); notify(answer.teamSignIn ? "The team password opens Structor again." : "The team password no longer opens Structor: everyone signs in with their own account."); });
  return <Panel title="The team's accounts" subtitle="Each person signs in with their own email and password; their role says what they may change.">
    {error && <p className="team-error" role="alert">{error}</p>}
    {shown && <div className="team-password-card" role="status">
      <strong>Temporary password for {shown.name}</strong>
      <span><code>{shown.password}</code><Button onClick={() => { void navigator.clipboard?.writeText(shown.password).then(() => notify("Password copied."), () => notify("Copy didn't reach the clipboard: select it instead.")); }}><Copy size={14}/>Copy</Button></span>
      <small>Shown once. Give it to {shown.name} ({shown.email}) yourself; they sign in with their email and change it under Your account.</small>
      <Button onClick={() => setShown(null)}>Done</Button>
    </div>}
    {accounts && <div className="ui-table-wrap"><table className="ui-table team-table">
      <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Sign-in</th><th><span className="team-sr">Actions</span></th></tr></thead>
      <tbody>{accounts.length ? accounts.map(a => <tr key={a.id}>
        <td><strong>{a.name}</strong>{me?.email === a.email && <Badge>You</Badge>}</td>
        <td>{a.email}</td>
        <td><select aria-label={`${a.name}'s role`} value={a.role} disabled={busy} onChange={e => void patch(a, { role: e.target.value }, `${a.name} is now ${roleName(e.target.value as Role)}.`)}>{ROLES.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
        <td><button type="button" className={`team-state ${a.disabled ? "off" : "on"}`} disabled={busy} onClick={() => void patch(a, { disabled: !a.disabled }, a.disabled ? `${a.name} can sign in again.` : `${a.name} can no longer sign in.`)}>{a.disabled ? "Turned off" : "Active"}</button></td>
        <td className="team-actions"><Button disabled={busy} onClick={() => void patch(a, { reset: true }, `${a.name}'s password reset: give them the new temporary password.`)}><KeyRound size={14}/>Reset password</Button><button type="button" className="ui-icon-btn" aria-label={`Remove ${a.name}`} title="Remove account" disabled={busy} onClick={() => remove(a)}><Trash2 size={15}/></button></td>
      </tr>) : <tr><td colSpan={5}>No accounts yet. Everyone signs in with the team password until you add them.</td></tr>}</tbody>
    </table></div>}
    <form className="team-form team-add" onSubmit={add}>
      <strong><UserPlus size={15}/>Add a person</strong>
      <label className="ui-field">Name<input required maxLength={80} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })}/></label>
      <label className="ui-field">Email<input type="email" required value={draft.email} onChange={e => setDraft({ ...draft, email: e.target.value })}/></label>
      <label className="ui-field">Role<select value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value as Role })}>{ROLES.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <Button type="submit" variant="primary" disabled={busy}><UserPlus size={15}/>Add with a temporary password</Button>
    </form>
    <RoleList/>
    <div className="team-signin">
      <div><strong>The team password {teamSignIn ? "opens Structor" : "is turned off"}</strong>
        <p>{teamSignIn ? "Anyone with the shared team password still gets in, with everything a division leader has. Turn it off once everyone has an account; only a division leader signed in with their own account can." : "Everyone signs in with their own account. Turning it back on lets the shared password in again."}</p></div>
      <Button disabled={busy || (teamSignIn && me?.kind !== "account")} onClick={() => void toggleTeam(!teamSignIn)}>{teamSignIn ? "Turn the team password off" : "Turn the team password back on"}</Button>
    </div>
  </Panel>;
}
