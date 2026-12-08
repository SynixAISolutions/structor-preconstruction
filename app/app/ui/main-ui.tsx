"use client";

// Main UI rebuild (Danial, 26 Nov 2026). Approved mockups: design/main-ui/projects/index.html (main page, "design A")
// and design/main-ui/project-landing/b2.html (each project's landing page, "design B2"). Presentation only: navigation
// comes from lib/screens.ts unchanged, and every number comes from the same hooks the Overview and to-do screens use.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, CalendarDays, ChevronDown, Flag, Inbox, ListChecks, PanelLeftClose, PanelLeftOpen, Plus, Search, Sparkles, Trash2, Users, Wallet } from "lucide-react";
import { SCREEN_GROUPS, SETTINGS_SCREEN, inMenu, menuScreen, offeredScreen, screenOffered, type Screen, type ScreenDef } from "../../lib/screens";
import { ScreenLink } from "./screen-link";
import { PROJECT_TABS, filterProjects, type Project } from "../../lib/projects";
import { projectOverview } from "../../lib/project-overview";
import { useSubmissions } from "../../lib/use-submissions";
import { useStructorCheck } from "../../lib/use-structor-check";
import { budgetTotals } from "../../lib/budget";
import { useBudget } from "../../lib/use-budget";
import { useCommitments } from "../../lib/use-commitments";
import { useTodoSummary } from "../../lib/use-todo-summary";
import { displayDate } from "../../lib/format";
import { openAsk } from "./open-ask";
import { DrawingSetUpload } from "./project-setup";
import "./main-ui.css";

type IconRenderer = (props: { name: string; size: number; id?: Screen }) => ReactNode;

/** $33,328,991 → "$33.3M"; presentation only. */
export const compactUsd = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
const daysUntil = (iso: string) => { if (!iso) return null; const d = new Date(`${iso}T12:00:00`); return Number.isNaN(+d) ? null : Math.round((+d - Date.now()) / 864e5); };
const whenLabel = (iso: string) => { const n = daysUntil(iso); return n === null ? "No date yet" : n === 0 ? "Today" : n > 0 ? `In ${n} day${n === 1 ? "" : "s"}` : `${-n} day${n === -1 ? "" : "s"} ago`; };

// ---------- Ask: "Hey, need help?" + a real text box that opens Ask Structor with the question ----------
export function AskHero({ variant, placeholder = "Just ask me anything", label, hello = true }: { variant: "centred" | "pill"; placeholder?: string; label: string; hello?: boolean }) {
  const [q, setQ] = useState("");
  function submit(e: FormEvent) { e.preventDefault(); openAsk(q.trim()); setQ(""); }
  return <form className={`mu-ask mu-ask-${variant}`} onSubmit={submit} role="search">
    {hello && <p className="mu-ask-hello">Hey, need help? <span className="mu-orb" aria-hidden="true"/></p>}
    <div className="mu-ask-row">
      <label className="mu-sr" htmlFor={`mu-ask-${variant}`}>{label}</label>
      <input id={`mu-ask-${variant}`} value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} autoComplete="off"/>
      {variant === "pill" && <button type="submit" className="mu-send" aria-label="Ask Structor"><ArrowUp size={16}/></button>}
    </div>
  </form>;
}

// ---------- Navigation. Groups, labels and order all come from lib/screens.ts ----------
// Main page and the other workspace screens: the workspace tools only. No project menus there (Danial, 26 Nov: "what are
// the project buttons and navs doing here on main screen?"); you pick a project first. Each tool shows its name on wide
// screens (portal review, Fix 5: bare icons hid the subcontractor directory), and the rail folds to icons on request.
// A screen the workspace doesn't offer yet (Subcontractor ratings, which opens the directory) has no button (Fix 10).
// Inside a project: B2's pill bar, one pill per group with a frosted dropdown.
const GROUP_ICON: Record<string, string> = { WORKSPACE: "LayoutDashboard", PRECONSTRUCTION: "ClipboardCheck", "CONTRACTS & PROCUREMENT": "FileCheck2", OPERATIONS: "CalendarDays" };
// lib/screens.ts gives two pairs of tools the same icon ("Users", "Gauge"); on a rail of icons they need to differ.
const RAIL_ICON: Partial<Record<Screen, string>> = { workload: "CalendarDays", "unit-costs": "Wallet" };
const groupTitle = (label: string) => label.charAt(0) + label.slice(1).toLowerCase();

type NavProps = { screen: Screen; navigate: (s: Screen) => void; icon: IconRenderer; projectName: string; sample?: boolean; railFolded?: boolean; onRailFold?: (folded: boolean) => void };

export function GroupNav({ variant, ...props }: NavProps & { variant: "rail" | "pills" }) {
  return variant === "rail" ? <WorkspaceRail {...props}/> : <ProjectPills {...props}/>;
}

function WorkspaceRail({ screen, navigate, icon: Icon, sample = false, railFolded = false, onRailFold }: NavProps) {
  const tools = SCREEN_GROUPS.filter(g => g.scope === "global").flatMap(g => g.items).filter(t => screenOffered(t, sample));
  const item = (id: Screen, label: string, icon: string) => <ScreenLink key={id} screen={id} className={`mu-rail-item${id === screen ? " is-active" : ""}`}
    aria-label={railFolded ? label : undefined} data-tip={railFolded ? label : undefined} aria-current={id === screen ? "page" : undefined} onOpen={() => navigate(id)}>
    <span className="mu-rail-icon"><Icon id={id} name={icon} size={18}/></span><span className="mu-rail-label">{label}</span></ScreenLink>;
  return <nav className={`mu-nav mu-nav-rail${railFolded ? " is-folded" : ""}`} aria-label="Workspace">
    {tools.map(t => item(t.id, t.label, RAIL_ICON[t.id] ?? t.icon))}
    <span className="mu-rail-sep" aria-hidden="true"/>
    {item(SETTINGS_SCREEN.id, SETTINGS_SCREEN.label, SETTINGS_SCREEN.icon)}
    {onRailFold && <button className="mu-rail-fold" aria-pressed={railFolded} aria-label={railFolded ? "Show menu names" : "Hide menu names"} data-tip={railFolded ? "Show menu names" : undefined} onClick={() => onRailFold(!railFolded)}>
      {railFolded ? <PanelLeftOpen size={16}/> : <><PanelLeftClose size={16}/><span className="mu-rail-label">Hide names</span></>}</button>}
  </nav>;
}

function ProjectPills({ screen, navigate, icon: Icon, projectName, sample = false }: NavProps) {
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(null); (root.current?.querySelector(`[data-group="${open}"]`) as HTMLElement | null)?.focus(); } };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const go = (s: Screen) => { setOpen(null); navigate(s); };
  // Only the pages offered here (lib/screens screenOffered): a group with none left has no pill (the clean site for MCN's
  // test hides Contracts & procurement and Operations), and Home goes with the to-do page it opens.
  const groups = [...SCREEN_GROUPS.filter(g => g.scope === "project"), ...SCREEN_GROUPS.filter(g => g.scope === "global")]
    .map(g => ({ ...g, items: g.items.filter(i => screenOffered(i, sample)) })).filter(g => g.items.some(inMenu));
  const current = (items: ScreenDef[]) => items.some(i => i.id === screen);
  const home = SCREEN_GROUPS.flatMap(g => g.items).find(i => i.id === "turnover");
  return <nav ref={root} className="mu-nav mu-nav-pills" aria-label="Project">
    {home && screenOffered(home, sample) && <ScreenLink screen="turnover" className={`mu-pill${screen === "turnover" ? " is-on" : ""}`} aria-current={screen === "turnover" ? "page" : undefined} onOpen={() => go("turnover")}><Icon name="Building2" size={15}/>Home</ScreenLink>}
    {groups.map(g => {
      const isOpen = open === g.label, project = g.scope === "project";
      return <div className="mu-nav-item" key={g.label}>
        <button data-group={g.label} className={`mu-pill${current(g.items) ? " is-on" : ""}`}
          aria-haspopup="true" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.label)}>
          <Icon name={GROUP_ICON[g.label] ?? "Box"} size={15}/>{groupTitle(g.label)}<ChevronDown size={13}/>
        </button>
        {isOpen && <div className="mu-menu" role="menu">
          <h4>{g.label}{project && projectName ? ` · ${projectName.toUpperCase()}` : ""}</h4>
          {g.items.filter(inMenu).map((item, i, shown) => <div key={item.id}>
            {item.section && item.section !== shown[i - 1]?.section && <h5>{item.section}</h5>}
            <ScreenLink role="menuitem" screen={item.id} className={item.id === menuScreen(screen) ? "is-current" : ""} onOpen={() => go(item.id)}><Icon id={item.id} name={item.icon} size={15}/>{item.label}</ScreenLink>
          </div>)}
        </div>}
      </div>;
    })}
  </nav>;
}

// ---------- Main page (design A, with the portal review of 30 Nov): pick a project ----------
// Fix 4: one panel that grows with wide screens (the page used about 30% of an ultrawide), names and bid dates together on
// each card, the drawing behind dimmed; fewer columns on smaller screens. Fix 3: the next bid deadline first. Fix 6: what
// the progress measures. Fix 11: a blank planning value is "Value not set", apart from an entered $0.
const valueLabel = (p: Project) => p.valueBlank ? "Value not set" : compactUsd(p.value);
const statusClass = (status: string) => `s-${status.toLowerCase().replace(/\s+/g, "-")}`;

export function MainHome({ projects, active, onOpen, onNew, onDemo, onDelete, canDelete, navigate }: {
  projects: Project[]; active: Project | null; onOpen: (p: Project) => void; onNew: () => void; onDemo: () => void; onDelete: (p: Project) => void; canDelete: (p: Project) => boolean; navigate: (s: Screen) => void;
}) {
  const [q, setQ] = useState(""); const [tab, setTab] = useState(PROJECT_TABS[0]); const [searching, setSearching] = useState(false);
  const shown = filterProjects(projects, q, tab);
  // An entered $0 counts as a recorded value; a blank one doesn't, and adds nothing to the total.
  const valued = projects.filter(p => !p.valueBlank);
  const total = valued.reduce((s, p) => s + (p.value || 0), 0), area = projects.reduce((s, p) => s + (p.squareFeet || 0), 0);
  const split = valued.filter(p => p.value > 0);
  return <div className="mu-main">
    <header className="mu-main-head">
      <h1>All projects</h1>
      <AskHero variant="pill" hello={false} placeholder="Ask Structor about a project" label="Ask Structor about any project"/>
      <div className="mu-pills" role="toolbar" aria-label="Find a project">
        {searching && <label className="mu-pill mu-search"><span className="mu-sr">Search projects</span><input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search projects…"/></label>}
        <button className="mu-circle" aria-label="Search projects" aria-expanded={searching} onClick={() => { setSearching(v => !v); if (searching) setQ(""); }}><Search size={17}/></button>
        {PROJECT_TABS.map(t => <button key={t} className={`mu-pill${tab === t ? " is-on" : ""}`} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}
        <button className="mu-pill" onClick={onDemo}><Sparkles size={15}/>Demo project</button>
        <button className="mu-pill is-primary" onClick={onNew}><Plus size={15}/>New project</button>
      </div>
    </header>
    <div className="mu-projects">
      {shown.map(p => <div className="mu-project-wrap" key={p.id}>
        <button className={`mu-card mu-project${p.id === active?.id ? " is-active" : ""}`} onClick={() => onOpen(p)}>
          <span className={`mu-project-status ${statusClass(p.status)}`}>{p.status}</span>
          <span className="mu-project-name">{p.name}</span>
          <span className={`mu-stat${p.valueBlank ? " is-unset" : ""}`}>{valueLabel(p)}</span>
          <span className="mu-stat-label">Planning value{p.squareFeet ? ` · ${p.squareFeet.toLocaleString()} sq ft` : ""}</span>
          <span className="mu-project-bid"><CalendarDays size={13} aria-hidden="true"/>{p.due ? `Bids ${displayDate(p.due)}` : "No bid date"}</span>
        </button>
        {canDelete(p) && <button className="mu-delete" aria-label={`Delete ${p.name}`} title="Delete project" onClick={() => onDelete(p)}><Trash2 size={14}/></button>}
      </div>)}
      {!projects.length && <button className="mu-card mu-new" onClick={onNew}><Plus size={22}/><strong>Your first project</strong><small>Bring the whole team and workflow together.</small></button>}
      {!!projects.length && !shown.length && <p className="mu-empty">No projects match. Try another stage or name.</p>}
    </div>
    <div className="mu-row3">
      <section className="mu-card mu-wide"><h3>Portfolio planning value</h3>
        <div className="mu-wide-mid"><strong>{compactUsd(total)}</strong><span>{valued.length} of {projects.length} project{projects.length === 1 ? "" : "s"} with a planning value</span><small>{area.toLocaleString()} sq ft in total</small></div>
        {split.length > 0 && <><div className="mu-split" aria-hidden="true">{split.map((p, i) => <i key={p.id} className={`c${i % 3}`} style={{ flexGrow: p.value }}/>)}</div>
          <div className="mu-split-legend">{split.map((p, i) => <span key={p.id}><i className={`c${i % 3}`}/>{p.name} · {compactUsd(p.value)}</span>)}</div></>}
      </section>
      <BidDeadlines projects={projects} onOpen={onOpen}/>
      {active ? <ContinueCard project={active} onOpen={() => onOpen(active)}/> : <section className="mu-card mu-continue"><span className="mu-kicker">Continue where you left off</span><p className="mu-continue-loading">Open a project to pick up where you left off.</p></section>}
    </div>
    {/* Only the tools this site offers (lib/screens): the clean site for MCN's test hides all three, AI memory included.
        Hidden is not removed: every scan still reads the AI memory. */}
    {(["bidders", "workload", "memory"] as const).some(id => offeredScreen(id)) && <div className="mu-more">
      {offeredScreen("bidders") && <button className="mu-card" onClick={() => navigate("bidders")}><span className="mu-card-head"><span className="mu-tile"><Users size={16}/></span><span className="mu-card-title">Subcontractor directory</span><ArrowRight size={15}/></span><small>Every company you invite, by trade</small></button>}
      {offeredScreen("workload") && <button className="mu-card" onClick={() => navigate("workload")}><span className="mu-card-head"><span className="mu-tile"><CalendarDays size={16}/></span><span className="mu-card-title">Estimator workload</span><ArrowRight size={15}/></span><small>Who is free, who is over capacity</small></button>}
      {offeredScreen("memory") && <button className="mu-card" onClick={() => navigate("memory")}><span className="mu-card-head"><span className="mu-tile"><Sparkles size={16}/></span><span className="mu-card-title">AI memory</span><ArrowRight size={15}/></span><small>What Structor has learned about how you work</small></button>}
    </div>}
  </div>;
}

/**
 * Fix 3: bids due today first, then the upcoming ones in date order; past deadlines grouped below, newest first. With
 * nothing due today or later, the panel says "No upcoming bid deadlines."
 */
export function bidDeadlines(projects: Project[]): { upcoming: Project[]; past: Project[] } {
  const dated = projects.filter(p => daysUntil(p.due) !== null);
  return {
    upcoming: dated.filter(p => daysUntil(p.due)! >= 0).sort((a, b) => a.due.localeCompare(b.due)),
    past: dated.filter(p => daysUntil(p.due)! < 0).sort((a, b) => b.due.localeCompare(a.due)),
  };
}

function BidDeadlines({ projects, onOpen }: { projects: Project[]; onOpen: (p: Project) => void }) {
  const { upcoming, past } = bidDeadlines(projects);
  const [next, ...later] = upcoming;
  return <section className="mu-card mu-deadlines"><h3>Bid deadlines</h3>
    {next ? <button className="mu-deadline-next" onClick={() => onOpen(next)}>
      <span className="mu-kicker">Next bid due</span>
      <strong>{next.name}</strong>
      <span className="mu-deadline-when"><span>{displayDate(next.due)}</span><span className="mu-chip">{whenLabel(next.due)}</span></span>
    </button> : <p className="mu-deadline-none">No upcoming bid deadlines.</p>}
    {later.length > 0 && <ul className="mu-list">{later.slice(0, 2).map(p => <li key={p.id}><button onClick={() => onOpen(p)}><span className="mu-dot"/>{p.name}<small>{displayDate(p.due)} · {whenLabel(p.due)}</small></button></li>)}</ul>}
    {past.length > 0 && <details className="mu-deadline-past"><summary><span>Past deadlines ({past.length})</span><small>{past[0].name} · {displayDate(past[0].due)}</small></summary>
      <ul className="mu-list">{past.map(p => <li key={p.id}><button onClick={() => onOpen(p)}><span className="mu-dot is-dim"/>{p.name}<small>{displayDate(p.due)}</small></button></li>)}</ul></details>}
  </section>;
}

/** Fix 6: the percentage is milestones, named and counted; open tasks on their own line. The same count as the project home. */
function ContinueCard({ project, onOpen }: { project: Project; onOpen: () => void }) {
  const todo = useTodoSummary(project);
  const open = todo.tasks.length, { done, total, percent } = todo.progress;
  return <section className="mu-card mu-continue">
    <span className="mu-kicker">Continue where you left off</span>
    <h3>{project.name}</h3>
    {todo.ready ? <>
      <div className="mu-progress-head"><span>{done} of {total} milestone{total === 1 ? "" : "s"} complete</span><b>{percent}%</b></div>
      <div className="mu-bar" role="progressbar" aria-label={`${project.name}: milestones complete`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ width: `${percent}%` }}/></div>
    </> : <p className="mu-continue-loading">Loading progress…</p>}
    <div className="mu-continue-foot"><span>{todo.ready ? `${open} open task${open === 1 ? "" : "s"}` : ""}</span><button className="mu-pill is-primary" onClick={onOpen}>Open project<ArrowRight size={15}/></button></div>
  </section>;
}

// ---------- Project landing (design B2): what a project opens on ----------
/** The Preconstruction to-do below the project home (TurnoverView): Fix 9's "View checklist" lands on its heading. */
export const CHECKLIST_ANCHOR = "preconstruction-todo";

export function ProjectHome({ project, navigate, notify }: { project: Project; navigate: (s: Screen) => void; notify: (text: string) => void }) {
  const { procurement, submissions } = useSubmissions();
  const { state: check } = useStructorCheck();
  const info = projectOverview(procurement, submissions, check, project.id);
  const { state: budgetState } = useBudget();
  const { budget } = useCommitments(budgetState, procurement);
  const costs = budgetTotals(budget);
  const todo = useTodoSummary(project);
  const invited = info.packages.reduce((s, p) => s + p.invited, 0);
  const planning = project.valueBlank ? "Planning value not set" : `Planning value ${compactUsd(project.value)}`;
  const diff = costs.budget && !project.valueBlank ? costs.budget - project.value : 0;
  const boughtOut = costs.budget > 0 ? Math.round((costs.committed / costs.budget) * 100) : null;
  // Fix 1: the checklist decides the moves. A missing drawing set comes first, with its upload; a move whose count is
  // zero isn't offered (no bids to compare, no drafts, no open issues).
  const drawingSet = todo.setup?.steps.find(s => s.id === "documents")?.items.find(i => i.id === "drawings");
  const drawingsMissing = todo.ready && drawingSet?.status === "missing";
  const moves = [
    ...(info.bidCount > 0 ? [{ title: "Compare incoming bids", detail: `${info.bidCount} submitted across ${info.packageCount} packages`, screen: "leveling" as const }] : []),
    ...(info.drafts > 0 ? [{ title: "Review scope drafts", detail: `${info.drafts} waiting for approval`, screen: "scopes" as const }] : []),
    ...(info.issueCount > 0 ? [{ title: "Review document issues", detail: `${info.issueCount} open · ${info.highIssues} high priority`, screen: "checks" as const }] : []),
  ];
  /** Fix 9: to the checklist on this page, its heading below the top bar and keyboard focus on it. */
  function viewChecklist() {
    const heading = document.querySelector<HTMLElement>(`#${CHECKLIST_ANCHOR} h1`) ?? document.getElementById(CHECKLIST_ANCHOR);
    if (!heading) { navigate("turnover"); return; }
    heading.setAttribute("tabindex", "-1");
    heading.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    heading.focus({ preventScroll: true });
  }
  const openTasks = todo.tasks.length;
  return <div className="mu-home">
    <div className="mu-home-grid">
      <div className="mu-home-left">
        <div className="mu-title"><small>{project.status} · {project.type}</small><h1>{project.name}</h1></div>
        <AskHero variant="pill" label={`Ask Structor about ${project.name}`}/>
        <section className="mu-card mu-readiness"><div className="mu-card-head"><span className="mu-card-title">Readiness</span><button className="mu-pill is-primary sm" onClick={viewChecklist}>View checklist<ArrowDown size={14}/></button></div>
          <strong className="mu-readiness-pct">{todo.ready ? `${todo.progress.percent}%` : "…"}</strong>
          <p className="mu-readiness-sub">{todo.ready ? `${todo.progress.done} of ${todo.progress.total} milestones complete` : "Loading progress…"}</p>
          {todo.ready && <div className="mu-bar" aria-hidden="true"><i style={{ width: `${todo.progress.percent}%` }}/></div>}
          {todo.ready && <small className="mu-readiness-tasks">{openTasks} open task{openTasks === 1 ? "" : "s"}</small>}
        </section>
        <div className="mu-two">
          <section className="mu-card mu-mini"><span className="mu-card-title">Bid deadline</span><strong>{project.due ? displayDate(project.due) : "—"}</strong><small><Flag size={12}/>{project.due ? whenLabel(project.due) : "Set it in Project information"}{project.rfi ? ` · RFIs ${displayDate(project.rfi)}` : ""}</small></section>
          <section className="mu-card mu-mini"><span className="mu-card-title">Bids received</span><strong>{info.bidCount}<em> / {invited}</em></strong><small><Inbox size={12}/>Submitted of invited</small></section>
        </div>
        <section className="mu-card"><div className="mu-card-head"><span className="mu-card-title">Budget vs planning value</span><button className="mu-link" onClick={() => navigate("budget")}>Budget summary</button></div>
          <div className="mu-budget"><strong>{costs.budget ? compactUsd(costs.budget) : "—"}</strong><span>{!costs.budget ? `${planning} · no budget lines yet` : project.valueBlank ? `${planning}: nothing to compare yet` : Math.abs(diff) < 5e4 ? `In line with planning value ${compactUsd(project.value)}` : `${diff < 0 ? "−" : "+"}${compactUsd(Math.abs(diff))} ${diff < 0 ? "under" : "over"} planning value ${compactUsd(project.value)}`}</span></div>
          <div className="mu-bar"><i style={{ width: `${Math.min(100, project.value && !project.valueBlank ? (costs.budget / project.value) * 100 : 0)}%` }}/></div>
          <div className="mu-foot"><span><small>Bought out</small><b>{boughtOut === null ? "—" : `${boughtOut}%`}</b></span><span><small>Committed</small><b>{compactUsd(costs.committed)}</b></span></div>
        </section>
      </div>
      <div className="mu-home-right">
        <section className="mu-window" aria-label="Project image">
          <div className="mu-window-title"><h2>{project.name}<br/>Preconstruction overview</h2><small>{[project.squareFeet ? `${project.squareFeet.toLocaleString()} sq ft` : "", project.location].filter(Boolean).join(" · ")}</small></div>
          <div className="mu-window-chips">
            <span className="mu-pill"><CalendarDays size={14}/>{project.due ? `Bids due ${displayDate(project.due)}` : "No bid date"}</span>
            <span className="mu-pill"><Wallet size={14}/>{project.valueBlank ? "Value not set" : `${compactUsd(project.value)} planning`}</span>
            <button className="mu-pill is-primary" onClick={() => navigate("packages")}><Plus size={14}/>Invite bidders</button>
          </div>
        </section>
        <section className="mu-card mu-table-card">
          <h3>Trade packages <span>/ {info.packageCount} packages · {info.published} of {info.packageCount} bid forms published</span></h3>
          {info.packages.length ? <div className="mu-table-wrap"><table>
            <thead><tr><th>Trade</th><th>Estimator</th><th>Scope items</th><th>Bids / invited</th><th>Bid form</th><th/></tr></thead>
            <tbody>{[...info.packages].sort((a, b) => b.bids - a.bids || b.invited - a.invited).slice(0, 6).map(p => <tr key={p.id}>
              <td><span className="mu-tile sm"><ListChecks size={13}/></span>{p.code} · {p.name}</td><td>{p.owner || "Unassigned"}</td><td>{p.requirements}</td><td>{p.bids} / {p.invited}</td>
              <td><span className={`mu-status ${p.status === "published" ? "s-ok" : "s-warn"}`}>{p.status}</span></td>
              <td><button className="mu-pill sm" onClick={() => navigate(p.bids ? "leveling" : "packages")}>{p.bids ? "Level" : "Open"}</button></td>
            </tr>)}</tbody>
          </table>{info.packages.length > 6 && <button className="mu-link mu-table-more" onClick={() => navigate("packages")}>View all {info.packages.length} packages<ArrowRight size={13}/></button>}</div> : <p className="mu-empty">No trade packages yet. They appear here as soon as scopes are grouped into packages.</p>}
        </section>
      </div>
    </div>
    <div className="mu-more">
      <section className="mu-card mu-moves"><div className="mu-card-head"><span className="mu-tile"><Sparkles size={16}/></span><span className="mu-card-title">Your next moves</span></div>
        {drawingsMissing && <div className="mu-move-first"><strong>Drawing set missing</strong><small>Needed to start</small><DrawingSetUpload projectId={project.id} notify={notify}/></div>}
        {moves.length > 0 && <ul className="mu-list">{moves.map(m => <li key={m.screen}><button onClick={() => navigate(m.screen)}><span className="mu-dot"/>{m.title}<small>{m.detail}</small></button></li>)}</ul>}
        {!drawingsMissing && !moves.length && <p className="mu-moves-none">{todo.ready ? "Nothing waiting on you here. The checklist below shows every step." : "Checking the project…"}</p>}
      </section>
      <section className="mu-card"><div className="mu-card-head"><span className="mu-tile"><Flag size={16}/></span><span className="mu-card-title">Recent activity</span><span className="mu-meta-right">{info.issueCount} open issues</span></div>
        <ul className="mu-list">{info.activity.slice(0, 3).map(a => <li key={a.id}><button onClick={() => navigate(a.screen)}><span className="mu-dot is-amber"/>{a.title}<small>{a.detail}</small></button></li>)}{!info.activity.length && <li><span className="mu-dot is-dim"/>No activity yet</li>}</ul></section>
      <section className="mu-card"><div className="mu-card-head"><span className="mu-tile"><Users size={16}/></span><span className="mu-card-title">Project team</span></div>
        <div className="mu-team">{project.team.map(m => <span key={m.name}><i>{m.name.split(/\s+/).map(w => w[0]).join("").slice(0, 2)}</i>{m.name}<small>{m.role}</small></span>)}{!project.team.length && <small>No team members yet</small>}</div></section>
    </div>
  </div>;
}
