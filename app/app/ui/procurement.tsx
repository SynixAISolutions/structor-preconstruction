"use client";

import { useCallback, useEffect, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { companiesToOffer, newDirectoryCompany } from "../../lib/directory";
import { rankBidders } from "../../lib/bidder-suggestions";
import type { Project } from "../../lib/projects";
import { RemoveInvitationDialog } from "./remove-company";
import { TradePackageControls } from "./trade-package-controls";
import { AskAboutTrade } from "./ask-entry-points";
import "./project-setup.css";
import { LinkedProjectContent } from "./project-content-links";
import { RepeatedLines } from "./repeated-lines";
import { MatchedMultipleTrades } from "./matched-multiple-trades";
import { TagSearchHint, useTagLegend } from "./tag-search-hint";
import { saysTagRow } from "../../lib/sheet-areas";
import { AI_REFERENCES_KEY, type AiReferences } from "../../lib/sheet-reference-client";
import { PossibleRepeats } from "./possible-repeats";
import { StandardScopePanel } from "./standard-scope";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  Download,
  FileText,
  History,
  LocateFixed,
  Mail,
  MessageSquareText,
  Copy, MoveRight,
  Pencil,
  Phone,
  Plus,
  Send,
  Share2,
  UserPlus,
  Trash2,
} from "lucide-react";
import {
  addScope,
  applyScopeToAllTrades,
  approveScope,
  bidForm,
  editScope,
  inviteBidder,
  inviteCandidates,
  logOutreach,
  markNotificationsRead,
  copyScope, editPackage, moveScope,
  outreachLog,
  packageStatus,
  publishBlockers,
  publishPackage,
  reopenScope,
  setInvitationStatus,
  unreadFor,
  type Invitation,
  type InvitationStatus,
  type OutreachKind,
  type PackageStatus,
  type Procurement,
  type ScopeItem,
  type ScopeOrigin,
} from "../../lib/procurement";
import { useSubmissions } from "../../lib/use-submissions";
import { useProcurement } from "../../lib/use-procurement";
import { useExtraction } from "../../lib/use-extraction";
import { ScopeHeadings } from "./general-scope-ui";
import { initialSpecSections } from "../../lib/data/preconstruction";
import { scopeSources } from "../../lib/scope-sources";
import { OPEN_SCOPE_KEY, tradeColors } from "./drawing-flip-ui";
import { ScopeSourceDialog } from "./scope-source-dialog";
import { InlineScopeDrafts } from "./inline-scope-drafts";
import { SCOPE_TABS, ScopeViewTabs, SectionCoverage } from "./section-coverage";
import { inlineDrafts } from "../../lib/scope-review";
import { OwnerCircle, ScopeDashboardView, tradeOwnerChoices } from "./scope-dashboard";
import { moveLinesToTrade, placeUnderHeading } from "../../lib/general-scope";
import { BidThread, PortalLinkDialog, useBidMessages } from "./bid-portal-link";
import { BidReminders } from "./bid-emails-ui";
import { unreadMessages } from "../../lib/bid-portal";
import { SAMPLE_PROJECT_ID, useActiveProject } from "../../lib/project-scope";
import { useMemoryLearner } from "../../lib/use-memory-learner";
import { ScopeMatrixView } from "./scope-matrix";
import { notOnSheet } from "../../lib/extraction";
import { GeneralScopes } from "./general-scopes";
import { ScopeExportButton } from "./scope-export";
import { FindQuantitiesButton, QuantityChip, ScopeQuantityPanel } from "./scope-quantity";
import { AiScopeWriter } from "./ai-scope-writer";
import { ProposalWorkspace } from "./proposal-review";
import { useLocalDraft } from "../../lib/use-local-draft";
import { conversations, initialBidders, type Bidder } from "../../lib/data/commercial";
import { displayDate, downloadText } from "../../lib/format";
import {
  Badge,
  Button,
  Empty,
  Modal,
  PageHeader,
  Panel,
  PreviewNote,
  SearchBox,
  Stats,
  Tabs,
  type ViewProps,
} from "./shared";
import "./procurement.css";
import { EstimatorSubmissions } from "./submission-ui";
import { AddScopeToEstimate } from "./scope-estimate-ui";
import { OpenSourceButton, PackageScopeSources, ScopeSourceModal } from "./package-scope-sources";
import { DrawingReadNotice } from "./drawing-references";
import { onDrawing } from "../../lib/scope-evidence";
import { useScopeEvidence } from "../../lib/use-scope-evidence";
import { offeredScreen } from "../../lib/screens";
import { CURRENT_USER } from "../../lib/current-user";


type ScopeDraft = Pick<ScopeItem, "title" | "detail" | "source" | "origin"> & { id?: string; packageId: string };
type OutreachTarget = { packageId: string; bidderId: string };
type MessageDraft = { id: string; thread: string; text: string; time: string };

const statusLabels: Record<PackageStatus, string> = { draft: "Draft", ready: "Ready", published: "Published", revised: "Revised" };
const statusTone = (status: PackageStatus) => status === "published" ? "green" : status === "ready" ? "blue" : status === "revised" ? "orange" : "amber";
const invitationTone = (status: InvitationStatus) => status === "submitted" ? "green" : status === "declined" ? "neutral" : status === "bidding" ? "blue" : "amber";
const eventTime = (value: string) => new Date(value).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function runAndNotify(run: ReturnType<typeof useProcurement>["run"], action: (state: Procurement) => Procurement, notify: ViewProps["notify"], success: string) {
  const message = run(action);
  notify(message ?? success);
  return !message;
}

function ScopeEditor({ draft, packages, onClose, onSave }: {
  draft: ScopeDraft;
  packages: Procurement["packages"];
  onClose: () => void;
  onSave: (draft: ScopeDraft) => void;
}) {
  const [value, setValue] = useState(draft);
  return <Modal title={draft.id ? "Edit scope item" : "Add scope item"} subtitle="Every change returns an approved item to draft for review." onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); onSave(value); }}>
      <label className="ui-field">Trade package<select value={value.packageId} onChange={event => setValue({ ...value, packageId: event.target.value })}>{packages.map(pkg => <option key={pkg.id} value={pkg.id}>{pkg.code} · {pkg.name}</option>)}</select></label>
      <label className="ui-field">Scope description<textarea required rows={3} value={value.title} onChange={event => setValue({ ...value, title: event.target.value })}/></label>
      <label className="ui-field">Source reference<input value={value.source} onChange={event => setValue({ ...value, source: event.target.value })} placeholder="e.g. A-101 · Note 04"/></label>
      <label className="ui-field">Detail and coordination notes<textarea rows={4} value={value.detail} onChange={event => setValue({ ...value, detail: event.target.value })}/></label>
      <label className="ui-field">Origin<select value={value.origin} onChange={event => setValue({ ...value, origin: event.target.value as ScopeOrigin })}><option value="estimator">Estimator</option><option value="drawing">Drawing</option><option value="specification">Specification</option><option value="ai">AI draft</option></select></label>
      <div className="proc-form-actions"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save scope item</Button></div>
    </form>
  </Modal>;
}

function historyLabel(event: ScopeItem["history"][number], packages: Procurement["packages"]) {
  if (event.kind === "moved") return `Moved from ${packages.find(pkg => pkg.id === event.from)?.name ?? event.from} to ${packages.find(pkg => pkg.id === event.to)?.name ?? event.to}`;
  if (event.kind === "copied") return `Copied from ${packages.find(pkg => pkg.id === event.from)?.name ?? event.from}`;
  if (event.kind === "applied-to-all") return "Applied to every trade";
  if (event.kind === "quantity") return event.quantity ? `Quantity set to ${event.quantity}` : "Quantity removed";
  if (event.kind === "quantity-checked") return "Quantity checked";
  if (event.kind === "unit-price") return event.price ? `Unit price set to ${event.price}` : "Unit price removed";
  if (event.kind === "merged") return event.from ? `The same work found on ${event.from}` : "The same work found again";
  return event.kind === "created" ? "Created" : event.kind === "approved" ? "Approved" : event.kind === "reopened" ? "Reopened for review" : "Edited";
}

/** How a scope item's origin reads on screen. */
const ORIGIN_LABELS: Record<ScopeOrigin, string> = { ai: "AI", drawing: "Drawing", specification: "Specification", estimator: "Estimator" };

export function ProcurementScopesView({ projectName, notify, navigate }: ViewProps) {
  const review = useExtraction();
  const { procurement: state, runProcurement: run, flip: drawingFlip } = review;
  const [scopeTab, setScopeTab] = useState("Bid forms");
  // Marcel, 4 Dec: two tabs per trade. General scope is the company's standard scope for the trade (its checklist in
  // Templates → General Scopes); Detailed scope is the project's bid form under its headings, like Wyre AI shows it.
  const [packageView, setPackageView] = useState("Detailed scope");
  const projectId = useActiveProject();
  // Every correction made while reviewing goes to the AI memory as a proposal (lib/memory-learn).
  useMemoryLearner(projectId, state, review.extraction);

  const [specSections] = useLocalDraft("specification-sections", initialSpecSections);
  const [generalOpen, setGeneralOpen] = useState(false);
  // Notes the read of every sheet matched to several trades wait in their own section (Danial, 27 Nov), under General.
  const [multipleOpen, setMultipleOpen] = useState(false);
  const [sheetRead] = useLocalDraft<AiReferences | null>(AI_REFERENCES_KEY, null);
  const multipleWaiting = sheetRead?.multiple?.length ?? 0;
  const [sourceKind, setSourceKind] = useState<"drawings" | "spec" | null>(null);
  const [packageId, setPackageId] = useState("demolition");
  useEffect(() => { setMultipleOpen(false); }, [packageId, generalOpen, scopeTab]);
  const [selectedId, setSelectedId] = useState("");
  // A line opened from Drawing Flip's item detail (Marcel, 4 Dec): its trade's detailed scope, the line selected and in view.
  useEffect(() => {
    let id: string | null = null;
    try { id = sessionStorage.getItem(OPEN_SCOPE_KEY); } catch { /* no storage */ }
    // The project's bid forms may still be loading: the line is looked for again once they are.
    const item = id ? state.scopes.find(scope => scope.id === id) : undefined;
    if (!item) return;
    try { sessionStorage.removeItem(OPEN_SCOPE_KEY); } catch { /* no storage */ }
    setScopeTab("Bid forms"); setGeneralOpen(false); setPackageView("Detailed scope"); setPackageId(item.packageId); setSelectedId(item.id);
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(".proc-scope-row.selected")?.scrollIntoView({ block: "center" })));
  }, [state.scopes.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<ScopeDraft | null>(null);
  const [moveItem, setMoveItem] = useState<ScopeItem | null>(null);
  // Lines ticked to place under a heading or move to another trade together (Marcel, 7 Dec: "I want to move this whole
  // group ... I can't"; "I wanna bulk move"; the approval box isn't a selection).
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkTo, setBulkTo] = useState(""), [bulkUnder, setBulkUnder] = useState("");
  const tick = (ids: string[], on: boolean) => setTicked(current => { const next = new Set(current); ids.forEach(id => on ? next.add(id) : next.delete(id)); return next; });
  useEffect(() => { setTicked(new Set()); setBulkTo(""); setBulkUnder(""); }, [packageId, generalOpen, multipleOpen]);
  const [moveTo, setMoveTo] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const evidenceOf = useScopeEvidence();
  const [opened, setOpened] = useState<{ item: ScopeItem; index: number } | null>(null);
  // Trades in CSI order, whatever order the AI or the estimator added them in.
  const trades = [...state.packages].sort((a, b) => a.code.localeCompare(b.code));
  const activePackage = state.packages.find(pkg => pkg.id === packageId) ?? trades[0];
  const form = activePackage ? bidForm(state, activePackage.id) : [];
  // The search finds a line by its words, or by a tag on the drawings it describes (app/ui/tag-search-hint; Marcel, 9 Dec:
  // "WDC" found nothing, as no line calls the wood slat ceiling that); and says which other trades have matching lines.
  const legend = useTagLegend(query);
  const matches = useCallback((item: ScopeItem) => `${item.title} ${item.detail} ${item.source}`.toLowerCase().includes(query.toLowerCase())
    || legend.rows.some(row => saysTagRow(`${item.title}. ${item.detail}`, row, legend.families)), [query, legend.rows, legend.families]);
  const visible = form.filter(matches);
  const otherCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (query.trim()) for (const s of state.scopes) if (!s.allTrades && s.packageId !== activePackage?.id && matches(s)) counts.set(s.packageId, (counts.get(s.packageId) ?? 0) + 1);
    return counts;
  }, [query, state.scopes, activePackage?.id, matches]);
  const others = trades.flatMap(p => otherCounts.has(p.id) ? [{ id: p.id, name: p.name, count: otherCounts.get(p.id)! }] : []);
  const selected = form.find(item => item.id === selectedId) ?? form[0];
  const sources = selected ? scopeSources(selected, drawingFlip, specSections) : null;
  const sourceColors = new Map(state.packages.map((pkg, index) => [pkg.id, tradeColors[index % tradeColors.length]]));
  const proposed = activePackage ? inlineDrafts(review.extraction.drafts, activePackage.id) : [];
  const proposedFor = useMemo(() => { const drafts = review.extraction.drafts; return (id: string) => drafts.filter(d => d.packageId === id && d.status === "pending-review").length; }, [review.extraction.drafts]);
  const pendingScopes = proposed.filter(d => d.kind === "scope" && d.status === "pending-review");
  const blockers = activePackage ? [...publishBlockers(state, activePackage.id), ...(pendingScopes.length ? [`${pendingScopes.length} AI scope proposal(s) still need a decision.`] : [])] : [];
  const packageState = activePackage ? packageStatus(state, activePackage.id) : "draft";
  const unread = unreadFor(state, CURRENT_USER);
  const ownerChoices = useMemo(() => tradeOwnerChoices(state), [state]);
  const coverage = <SectionCoverage procurement={state} run={run} actor={CURRENT_USER} notify={notify} navigate={navigate} onBidForm={id => { setPackageId(id); setGeneralOpen(false); setSelectedId(""); setQuery(""); setScopeTab("Bid forms"); }}/>;

  function saveScope(draft: ScopeDraft) {
    let ok = draft.id
      ? runAndNotify(run, current => editScope(current, draft.id!, { title: draft.title, detail: draft.detail, source: draft.source }, CURRENT_USER), notify, "Scope item saved and returned to review.")
      : runAndNotify(run, current => addScope(current, { packageId: draft.packageId, title: draft.title, detail: draft.detail, source: draft.source, origin: draft.origin }, CURRENT_USER), notify, "Scope item added for review.");
    if (ok && !draft.id && generalOpen) ok = runAndNotify(run,current => applyScopeToAllTrades(current,current.scopes.at(-1)!.id,CURRENT_USER),notify,"General item added to every trade.");
    if (ok) setEditor(null);
  }

  // Marcel, 7 Dec: "we need to have an export button instead [of publish] ... so I need to share the scopes with them":
  // the trade's bid form as a PDF its subcontractors fill in (lib/bid-form-pdf).
  async function exportBidForm(pkg: Procurement["packages"][number]) {
    try {
      const { bidFormSheet, bidFormPdf, bidFormFileName } = await import("../../lib/bid-form-pdf");
      const sheet = bidFormSheet(state, pkg.id);
      const bytes = await bidFormPdf([sheet], { projectName, exportedAt: displayDate(new Date().toISOString().slice(0, 10)), dateLabel: displayDate });
      downloadText(bidFormFileName(projectName, sheet), bytes as Uint8Array<ArrayBuffer>, "application/pdf");
      notify(`${pkg.name} bid form exported as a PDF${sheet.unapproved ? `. ${sheet.unapproved} of its ${sheet.lines} lines aren't approved yet and are in it` : ""}.`);
    } catch (error) { notify(error instanceof Error ? error.message : "The bid form couldn't be exported."); }
  }

  function approveAll() {
    const shown = pendingScopes.filter(d => d.kind === "scope" && d.title.toLowerCase().includes(query.toLowerCase()));
    // A proposal whose quoted words aren't printed on its sheet is accepted on its own, once someone has checked the sheet.
    const proposals = shown.filter(d => !notOnSheet(d)), flagged = shown.length - proposals.length;
    for (const proposal of proposals) { const message = review.accept(proposal.id, CURRENT_USER); if (message) { notify(message); return; } }
    const drafts = visible.filter(item => item.status === "draft");
    // Approving a line places the highlights the AI proposed with it; already-approved lines place any still waiting.
    for (const item of visible.filter(item => item.status === "draft" || item.origin === "ai")) {
      const message = review.approveScopeItem(item.id, CURRENT_USER);
      if (message) { notify(message); return; }
    }
    const left = flagged ? ` ${flagged} not printed on ${flagged === 1 ? "its" : "their"} sheet left for you to check.` : "";
    notify((drafts.length + proposals.length ? `${drafts.length + proposals.length} scope items approved.` : "Every visible item is already approved.") + left);
  }

  const tickedIds = form.filter(item => ticked.has(item.id)).map(item => item.id);
  const bulkDest = state.packages.find(p => p.id === bulkTo);
  const clearTicks = () => { setTicked(new Set()); setBulkTo(""); setBulkUnder(""); };
  function placeTicked(lineId: string) {
    const heading = activePackage?.general?.lines.find(l => l.id === lineId);
    const message = run(current => placeUnderHeading(current, activePackage!.id, tickedIds, heading ? heading.id : null));
    notify(message ?? `${tickedIds.length} line${tickedIds.length === 1 ? "" : "s"} ${heading ? `now under ${heading.text}` : "no longer under a heading"}.`);
    if (!message) clearTicks();
  }
  function moveTicked() {
    if (!bulkDest) return;
    let headings: string[] = [];
    const message = run(current => { const moved = moveLinesToTrade(current, tickedIds, bulkDest.id, CURRENT_USER, bulkUnder || null); headings = moved.headings; return moved.state; });
    notify(message ?? `${tickedIds.length} line${tickedIds.length === 1 ? "" : "s"} moved to ${bulkDest.name}${headings.length ? `, with ${headings.length === 1 ? "the heading" : "the headings"} ${headings.join("; ")}` : ""}. They wait for review there${bulkDest.owner ? `, and ${bulkDest.owner} was told` : ""}.`);
    if (!message) clearTicks();
  }
  function approveTicked() {
    const drafts = form.filter(item => ticked.has(item.id) && item.status === "draft");
    for (const item of drafts) { const message = review.approveScopeItem(item.id, CURRENT_USER); if (message) { notify(message); return; } }
    notify(drafts.length ? `${drafts.length} line${drafts.length === 1 ? "" : "s"} approved.` : "The ticked lines are already approved.");
  }

  // One bid-form line with its review controls, under its heading in the detailed scope (`label` numbers it there).
  const scopeRow = (item: ScopeItem, label: string) => <article className={`proc-scope-row ${selected?.id === item.id ? "selected" : ""} ${ticked.has(item.id) ? "ticked" : ""}`} key={item.id}>
    <input type="checkbox" className="proc-tick" aria-label={`Tick ${item.title}`} title="Tick to place or move with other lines" checked={ticked.has(item.id)} onChange={e => tick([item.id], e.target.checked)}/>
    <button type="button" className={`proc-approval ${item.status}`} aria-label={`${item.status === "approved" ? "Reopen" : "Approve"} ${item.title}`} onClick={() => item.status === "approved" ? runAndNotify(run, current => reopenScope(current, item.id, CURRENT_USER), notify, "Scope item reopened for review.") : notify(review.approveScopeItem(item.id, CURRENT_USER) ?? "Scope item approved.")}>{item.status === "approved" && <Check size={12} strokeWidth={2.4} aria-hidden="true"/>}</button>
    <button className="proc-scope-copy" onClick={() => setSelectedId(item.id)}><span className="proc-scope-meta"><b>{label}</b><Badge tone={item.status === "approved" ? "green" : "amber"}>{item.status === "approved" ? "Approved" : "Needs review"}</Badge>{item.allTrades && <Badge tone="blue">All trades</Badge>}{item.quantity && <QuantityChip quantity={item.quantity}/>}</span><strong>{item.title}</strong><small><FileText size={12}/>{item.source || "Source not linked"} · {ORIGIN_LABELS[item.origin]}</small></button>
    <div className="proc-scope-row-actions">
      <OpenSourceButton evidence={evidenceOf(item)} onOpen={index => setOpened({ item, index })}/>
      <button className="ui-icon-btn" aria-label={`Move ${item.title}`} title="Move or copy to another trade" onClick={() => { setMoveItem(item); setMoveTo(state.packages.find(p => p.id !== item.packageId)?.id || ""); }}><MoveRight size={15}/></button>
      <button className="ui-icon-btn" aria-label={`Delete ${item.title}`} title={item.allTrades ? "Delete from every trade" : "Delete scope"} onClick={() => { const message = review.removeScope(item.id,CURRENT_USER); notify(message || "Scope item removed from the current bid form."); if(!message) setSelectedId(""); }}><Trash2 size={15}/></button>
      <button className="ui-icon-btn" aria-label={`Edit ${item.title}`} onClick={() => setEditor({ id: item.id, packageId: item.packageId, title: item.title, detail: item.detail, source: item.source, origin: item.origin })}><Pencil size={15}/></button>
    </div>
  </article>;

  if (!activePackage) return <div className="proc-view"><PageHeader eyebrow={`${projectName} / Project intelligence`} title="Scopes & bid forms" description="Review scope requirements before they reach subcontractors." actions={<><TradePackageControls state={state} run={run} combine={(from, to) => review.combine(from, to, CURRENT_USER)} notify={notify}/><AiScopeWriter review={review} notify={notify} onOpenFiles={() => navigate("documents")} onReview={id => { setScopeTab("Bid forms"); setPackageId(id); setPackageView("Detailed scope"); setQuery(""); }}/></>}/><ScopeViewTabs value={scopeTab} onChange={setScopeTab}/><div role="tabpanel" id="scope-tab-panel" aria-labelledby={`scope-tab-${SCOPE_TABS.indexOf(scopeTab)}`}>{scopeTab === "Section coverage" ? coverage : <Empty title="No bid packages yet" description="Write scopes with AI suggests trades from your drawings or project manual. Confirm them before reading scopes, or add a trade package yourself."/>}</div></div>;

  return <div className="proc-view">
    <PageHeader eyebrow={`${projectName} / Project intelligence`} title="Scopes & bid forms" description="Review each requirement, correct its trade, and publish one clear bid form." actions={<><TradePackageControls state={state} run={run} combine={(from, to) => review.combine(from, to, CURRENT_USER)} notify={notify}/>{scopeTab === "Bid forms" && <><ScopeExportButton state={state} projectName={projectName} notify={notify}/><AiScopeWriter review={review} notify={notify} onOpenFiles={() => navigate("documents")} onReview={id => { setScopeTab("Bid forms"); setPackageId(id); setPackageView("Detailed scope"); setQuery(""); }}/>{unread.length > 0 && <Button onClick={() => setNotificationsOpen(true)}><Bell size={15}/>{unread.length} notification{unread.length === 1 ? "" : "s"}</Button>}<Button variant="primary" onClick={() => setEditor({ packageId: activePackage.id, title: "", detail: "", source: "", origin: "estimator" })}><Plus size={16}/>Add scope item</Button></>}</>}/>
    <ScopeViewTabs value={scopeTab} onChange={setScopeTab}/>
    <div className="proc-view" role="tabpanel" id="scope-tab-panel" aria-labelledby={`scope-tab-${SCOPE_TABS.indexOf(scopeTab)}`}>{scopeTab === "Scope matrix" ? <ScopeMatrixView review={review} actor={CURRENT_USER} notify={notify} onOpen={(id, itemId) => { setScopeTab("Bid forms"); setGeneralOpen(id === null); if (id) setPackageId(id); setSelectedId(itemId); setQuery(""); }}/> : scopeTab === "Dashboard" ? <ScopeDashboardView state={state} run={run} proposed={proposedFor} notify={notify} onOpen={id => { setScopeTab("Bid forms"); setGeneralOpen(false); setPackageId(id); setSelectedId(""); }}/> : scopeTab === "Section coverage" ? coverage : <><Stats items={[{ label: "Trade packages", value: state.packages.length, detail: "One bid form per trade" }, { label: "Scope items", value: state.scopes.length, detail: "Project requirements" }, { label: "Approved", value: state.scopes.filter(item => item.status === "approved").length, detail: "Reviewed by an estimator", tone: "green" }, { label: "Published", value: state.packages.filter(pkg => packageStatus(state, pkg.id) === "published").length, detail: "Current with bidders" }]}/>
    <DrawingReadNotice packages={state.packages}/>
    <div className="proc-scope-layout">
      <aside className="ui-panel proc-trades"><button className={generalOpen && !multipleOpen ? "active" : ""} onClick={() => { setGeneralOpen(true); setMultipleOpen(false); }}><span className="proc-division">01</span><span><strong>General</strong><small>Applies to every trade</small></span></button>{sheetRead && <button className={multipleOpen ? "active" : ""} onClick={() => setMultipleOpen(true)}><span className="proc-division">··</span><span><strong>Matched multiple trades</strong><small>{multipleWaiting ? `${multipleWaiting} note${multipleWaiting === 1 ? "" : "s"} to place` : "Nothing to choose"}</small></span>{multipleWaiting > 0 && <Badge tone="amber">{multipleWaiting}</Badge>}</button>}<div className="proc-aside-title">TRADE PACKAGES</div>{trades.map(pkg => { const items = bidForm(state, pkg.id); const status = packageStatus(state, pkg.id); const pending = review.extraction.drafts.filter(d => d.packageId === pkg.id && d.status === "pending-review").length; return <button className={!generalOpen && !multipleOpen && pkg.id === activePackage.id ? "active" : ""} key={pkg.id} onClick={() => { setGeneralOpen(false); setMultipleOpen(false); setPackageId(pkg.id); setSelectedId(""); }}><span className="proc-division">{pkg.division}</span><span><strong>{pkg.name}</strong><small>{items.filter(item => item.status === "approved").length}/{items.length} approved{pending > 0 && ` · ${pending} proposed`}</small></span><span className="proc-trade-end"><OwnerCircle owner={pkg.owner}/><Badge tone={statusTone(status)}>{statusLabels[status]}</Badge></span></button>; })}{offeredScreen("packages") && <button className="proc-aside-link" onClick={() => navigate("packages")}>Manage bidders<ArrowRight size={14}/></button>}</aside>
      {multipleOpen ? <MatchedMultipleTrades packages={state.packages} addLines={review.addFoundLines} notify={notify}/> : generalOpen ? <GeneralScopes review={review} by={CURRENT_USER} notify={notify} onEdit={item => setEditor({...item})} onAdd={() => setEditor({packageId:activePackage.id,title:"",detail:"",source:"",origin:"estimator"})}/> : <>
      <Panel title={activePackage.name} subtitle={`${activePackage.code} · Due ${displayDate(activePackage.due)}`} action={<span className="proc-panel-actions"><label className="trade-owner-pick"><OwnerCircle owner={activePackage.owner}/><select aria-label={`Owner of ${activePackage.name}`} value={activePackage.owner} onChange={e => { const name = e.target.value; notify(run(s => editPackage(s, activePackage.id, { owner: name })) ?? (name ? `${name} owns ${activePackage.name}.` : "Owner removed.")); }}><option value="">No owner yet</option>{ownerChoices.map(o => <option key={o} value={o}>{o}</option>)}</select></label><Badge tone={statusTone(packageState)}>{statusLabels[packageState]}{activePackage.published ? ` · v${activePackage.published.version}` : ""}</Badge></span>} className="proc-scope-panel">
        <div className="general-scope-tabs trade-ask-toolbar">
          <Tabs tabs={["General scope", "Detailed scope"]} value={packageView} onChange={setPackageView}/>
          <AskAboutTrade trade={activePackage.name} code={activePackage.code}/>
        </div>
        {packageView === "General scope" ? <StandardScopePanel key={activePackage.id} state={state} pkg={activePackage} run={run} notify={notify} by={CURRENT_USER}/> : <>
        <div className="ui-toolbar"><SearchBox value={query} onChange={setQuery} placeholder="Search this bid form…"/><RepeatedLines key={activePackage.id} pkg={activePackage} items={form} merge={groups => review.mergeRepeats(groups, CURRENT_USER)} notify={notify}/><Button onClick={approveAll}><CheckCheck size={15}/>Approve visible form</Button><FindQuantitiesButton pkg={activePackage} state={state} run={run} notify={notify} by={CURRENT_USER}/></div>
        <TagSearchHint query={query} rows={legend.rows} reading={legend.reading} others={others} onOpen={setPackageId}/>
        <PossibleRepeats key={`repeats-${activePackage.id}`} pkg={activePackage} items={form} merge={groups => review.mergeRepeats(groups, CURRENT_USER)} by={CURRENT_USER} notify={notify}/>
        {tickedIds.length > 0 && <div className="proc-bulk-bar" role="region" aria-label="Ticked lines">
          <strong>{tickedIds.length} line{tickedIds.length === 1 ? "" : "s"} ticked</strong>
          {activePackage.general && activePackage.general.lines.length > 0 && <label>Put under heading<select value="" onChange={e => placeTicked(e.target.value)}><option value="" disabled>Choose a heading…</option>{activePackage.general.lines.map(l => <option key={l.id} value={l.id}>{l.text}</option>)}<option value="-">Not under a heading</option></select></label>}
          <label>Move to trade<select value={bulkTo} onChange={e => { setBulkTo(e.target.value); setBulkUnder(""); }}><option value="">Choose a trade…</option>{trades.filter(p => p.id !== activePackage.id).map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></label>
          {bulkDest?.general && bulkDest.general.lines.length > 0 && <label>Under its heading<select value={bulkUnder} onChange={e => setBulkUnder(e.target.value)}><option value="">None</option>{bulkDest.general.lines.map(l => <option key={l.id} value={l.id}>{l.text}</option>)}</select></label>}
          <span className="proc-bulk-actions"><Button variant="primary" disabled={!bulkDest} onClick={moveTicked}><MoveRight size={15}/>Move</Button><Button onClick={approveTicked}><Check size={15}/>Approve</Button><Button onClick={clearTicks}>Clear</Button></span>
        </div>}
        <ScopeHeadings key={activePackage.id} projectId={projectId} state={state} pkg={activePackage} run={run} by={CURRENT_USER} notify={notify} items={visible} query={query} renderItem={scopeRow} ticked={ticked} onTick={tick}
          top={<div className="proc-scope-list"><InlineScopeDrafts key={activePackage.id} review={review} packageId={activePackage.id} query={query} sections={specSections} colors={sourceColors} by={CURRENT_USER} notify={notify} onMove={setPackageId}/></div>}/>
        {!visible.length && !proposed.some(d => (d.kind === "scope" ? d.title : d.kind === "region" ? d.label : d.item).toLowerCase().includes(query.toLowerCase())) && <Empty title="No scope items found" description="Add a requirement or adjust your search."/>}
        <div className="proc-publish-bar"><div><strong>{form.filter(item => item.status === "approved").length} of {form.length} approved</strong>{blockers.map(reason => <span key={reason}>{reason}</span>)}</div><div className="proc-publish-actions">{offeredScreen("packages") && <Button disabled={blockers.length > 0} onClick={() => runAndNotify(run, current => publishPackage(current, activePackage.id, CURRENT_USER), notify, activePackage.published ? "Revision published and bidder notifications recorded. No email was sent." : "Bid form published and bidder notifications recorded. No email was sent.")}><Send size={15}/>{activePackage.published ? "Publish revision" : "Publish to subcontractors"}</Button>}<Button variant="primary" disabled={!form.length} onClick={() => void exportBidForm(activePackage)}><Download size={15}/>Export PDF</Button></div></div>
        </>}
      </Panel>
      <div className="proc-detail-column">{selected ? <Panel title="Requirement detail" action={<Badge>{ORIGIN_LABELS[selected.origin]}</Badge>}><div className="proc-detail">
        <span className="proc-label">SOURCE REFERENCE</span>{sources?.spec ? <button className="proc-spec-link" onClick={() => setSourceKind("spec")}><FileText size={14}/>{selected.source}<ArrowRight size={13}/></button> : <strong>{selected.source || "No source linked"}</strong>}<p>{selected.detail || "No coordination notes recorded."}</p>
        <div className="proc-detail-actions"><Button onClick={() => { const drawing = evidenceOf(selected).findIndex(onDrawing); if (drawing >= 0) setOpened({ item: selected, index: drawing }); else if (sources?.drawings.some(d => d.regions.length)) { sessionStorage.setItem("drawing-flip-scope", selected.id); navigate("drawing-flip"); } else setSourceKind("drawings"); }}><LocateFixed size={14}/>View on drawings</Button><Button onClick={() => { setMoveItem(selected); setMoveTo(state.packages.find(pkg => pkg.id !== selected.packageId)?.id ?? ""); }}><MoveRight size={14}/>{selected.allTrades ? "Assign to one trade" : "Move trade"}</Button>{!selected.allTrades && <Button onClick={() => runAndNotify(run, current => applyScopeToAllTrades(current, selected.id, CURRENT_USER), notify, "Scope item applied to every trade for review.")}><Share2 size={14}/>Apply to all trades</Button>}</div>
        <ScopeQuantityPanel item={selected} packageId={activePackage.id} run={run} notify={notify} by={CURRENT_USER}/>
        {offeredScreen("takeoffs") && <div className="proc-detail-actions"><AddScopeToEstimate procurement={state} scope={selected} packageId={activePackage.id} notify={notify} navigate={navigate}/></div>}
        <div className="proc-history"><span className="proc-label"><History size={12}/>HISTORY</span>{selected.history.slice().reverse().map((event, index) => <div key={`${event.at}-${index}`}><i/><span><strong>{historyLabel(event, state.packages)}</strong><small>{event.by} · {eventTime(event.at)}</small></span></div>)}</div>
      </div></Panel> : <Panel><Empty title="Select a scope item" description="Choose an item to see its source, notes, and history."/></Panel>}</div>
      </>}
    </div>
    <PreviewNote>The scope checklist is the bidder’s bid form. Only approved items can be published.</PreviewNote></>}</div>
    {opened && <ScopeSourceModal title={opened.item.title} evidence={evidenceOf(opened.item)} index={opened.index} onClose={() => setOpened(null)}/>}
    {sourceKind && selected && sources && <ScopeSourceDialog key={selected.id + sourceKind} title={selected.title} sources={sources} kind={sourceKind} colors={sourceColors} onClose={() => setSourceKind(null)}/>}
    {editor && <ScopeEditor draft={editor} packages={state.packages} onClose={() => setEditor(null)} onSave={saveScope}/>}
    {moveItem && <Modal title={moveItem.allTrades ? "Assign to one trade" : "Move or copy scope item"} subtitle={moveItem.title} onClose={() => setMoveItem(null)}><label className="ui-field">Destination trade<select value={moveTo} onChange={event => setMoveTo(event.target.value)}>{state.packages.filter(pkg => pkg.id !== moveItem.packageId || moveItem.allTrades).map(pkg => <option key={pkg.id} value={pkg.id}>{pkg.code} · {pkg.name}{pkg.owner ? ` · ${pkg.owner}` : ""}</option>)}</select></label><p className="proc-modal-note">{moveItem.allTrades ? "The item returns to draft and the receiving estimator is tagged for review." : "Move takes the item out of this trade; Copy keeps it here and adds a draft to the other trade. Either way the receiving estimator is tagged for review."}</p><div className="proc-form-actions"><Button onClick={() => setMoveItem(null)}>Cancel</Button>{!moveItem.allTrades && <Button disabled={!moveTo} onClick={() => { if (runAndNotify(run, current => copyScope(current, moveItem.id, moveTo, CURRENT_USER), notify, "Scope item copied; the receiving estimator was tagged.")) { setPackageId(moveTo); setMoveItem(null); } }}><Copy size={15}/>Copy item</Button>}<Button variant="primary" disabled={!moveTo} onClick={() => { if (runAndNotify(run, current => moveScope(current, moveItem.id, moveTo, CURRENT_USER), notify, "Scope item moved and the receiving estimator was tagged.")) { setPackageId(moveTo); setSelectedId(moveItem.id); setMoveItem(null); } }}><MoveRight size={15}/>Move item</Button></div></Modal>}
    {notificationsOpen && <Modal title="Your notifications" subtitle={`${unread.length} unread for ${CURRENT_USER}`} onClose={() => setNotificationsOpen(false)}><div className="proc-notifications">{unread.map(item => <div key={item.id}><Bell size={15}/><span>{item.text}</span></div>)}</div><div className="proc-form-actions"><Button onClick={() => setNotificationsOpen(false)}>Close</Button><Button variant="primary" onClick={() => { run(current => markNotificationsRead(current, unread.map(item => item.id))); setNotificationsOpen(false); notify("Notifications marked read."); }}>Mark all read</Button></div></Modal>}
  </div>;
}

/** A company that isn't in the directory yet, typed in while inviting: it joins the directory under this trade. */
function AddCompanyForm({ trade, directory, startName, onAdd, onCancel }: { trade: string; directory: Bidder[]; startName: string; onAdd: (company: Bidder) => void; onCancel: () => void }) {
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    try { onAdd(newDirectoryCompany(directory, { company: text("company"), name: text("name"), email: text("email"), location: text("location") }, trade)); }
    catch (e) { setError(e instanceof Error ? e.message : "The company could not be added."); }
  }
  return <form className="proc-add-company" onSubmit={submit}>
    <h3>New company · {trade}</h3>
    <div className="ui-form-grid">
      <label className="ui-field">Company name<input required name="company" defaultValue={startName} autoFocus/></label>
      <label className="ui-field">Contact name<input required name="name"/></label>
      <label className="ui-field">Email address<input required type="email" name="email"/></label>
      <label className="ui-field">Location (optional)<input name="location"/></label>
    </div>
    {error && <p className="sub-field-error" role="alert">{error}</p>}
    <div className="proc-add-company-actions"><Button onClick={onCancel}>Cancel</Button><Button type="submit" variant="primary"><UserPlus size={14}/>Add and invite</Button></div>
  </form>;
}

function BidderInvite({ state, pkgId, directory, sample, project, setDirectory, run, notify, onClose }: {
  state: Procurement;
  pkgId: string;
  directory: Bidder[];
  /** The open project: suggestions rank its trade's companies by its required certifications and its type (lib/bidder-suggestions). */
  project?: Project;
  /** The sample project: its placeholder companies are offered too (lib/directory companiesToOffer). */
  sample: boolean;
  setDirectory: Dispatch<SetStateAction<Bidder[]>>;
  run: ReturnType<typeof useProcurement>["run"];
  notify: ViewProps["notify"];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const pkg = state.packages.find(item => item.id === pkgId)!;
  const candidates = inviteCandidates(state, companiesToOffer(directory, sample), pkgId, query);
  // Marcel's Features item 5: with no search, the trade's companies come best fit first, each with the reasons it fits.
  const fit = { type: project?.type ?? "", certifications: project?.certifications ?? [], location: project?.location ?? "" };
  const ranked = query ? candidates.map(company => ({ company, reasons: [] as string[] })) : rankBidders(candidates, fit);
  const wants = [...fit.certifications, fit.type].filter(Boolean).join(", ");
  // A trade usually gets several bidders, so the dialog stays open after each invitation; the invited company leaves the list.
  function addAndInvite(company: Bidder) {
    setDirectory(current => [...current, company]);
    if (runAndNotify(run, current => inviteBidder(current, pkgId, company.id, CURRENT_USER), notify, `${company.company} added to your directory and invited. No email was sent.`)) setAdding(false);
  }
  const addButton = <Button onClick={() => setAdding(true)}><Plus size={14}/>Add a company</Button>;
  return <Modal title={`Invite bidders · ${pkg.name}`} subtitle={query ? "Searching the full company directory" : wants ? `Companies in this trade, best fit first for this project (${wants})` : "Suggested companies match this trade"} onClose={onClose} wide>
    <SearchBox value={query} onChange={setQuery} placeholder="Search company, contact, or trade…"/>
    <div className="proc-candidates">{ranked.map(({ company, reasons }) => <article key={company.id}><span className="proc-company-mark">{company.company.slice(0, 2).toUpperCase()}</span><span><strong>{company.company}</strong><small>{company.name} · {company.trade}</small>{reasons.length > 0 && <span className="proc-fit" aria-label={`Why suggested: ${reasons.join(", ")}`}>{reasons.map(r => <em key={r}>{r}</em>)}</span>}</span><Button onClick={() => { runAndNotify(run, current => inviteBidder(current, pkgId, company.id, CURRENT_USER), notify, `Invitation recorded for ${company.company}. No email was sent.`); }}><UserPlus size={14}/>Invite</Button></article>)}</div>
    {adding
      ? <AddCompanyForm trade={pkg.name} directory={directory} startName={query.trim()} onAdd={addAndInvite} onCancel={() => setAdding(false)}/>
      : candidates.length
        ? <div className="proc-add-company-row">{addButton}</div>
        : <Empty title="No available companies found" description={query ? "Try another company, contact, or trade, or add the company here." : "Add the company here, or search the full directory to invite one from another trade."} action={addButton}/>}
  </Modal>;
}

function OutreachDialog({ state, target, directory, run, notify, onClose, messages, setMessages, projectName }: {
  projectName: string;
  messages: ReturnType<typeof useBidMessages>[0];
  setMessages: ReturnType<typeof useBidMessages>[1];
  state: Procurement;
  target: OutreachTarget;
  directory: Bidder[];
  run: ReturnType<typeof useProcurement>["run"];
  notify: ViewProps["notify"];
  onClose: () => void;
}) {
  const [kind, setKind] = useState<OutreachKind>("call");
  const [entry, setEntry] = useState("");
  const pkg = state.packages.find(item => item.id === target.packageId);
  const bidder = directory.find(item => item.id === target.bidderId);
  const history = outreachLog(state, target.packageId, target.bidderId);
  const invitation = state.invitations.find(item => item.packageId === target.packageId && item.bidderId === target.bidderId);
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (runAndNotify(run, current => logOutreach(current, { ...target, kind, text: entry }, CURRENT_USER), notify, "Outreach added to the company log.")) setEntry("");
  }
  return <Modal title={bidder?.company ?? "Bidder outreach"} subtitle={`${pkg?.name ?? "Trade package"} · Calls, notes, and messages`} onClose={onClose} wide>
    {invitation && <BidThread messages={messages} setMessages={setMessages} procurement={state} invitationId={invitation.id} company={bidder?.company ?? "this company"} by={CURRENT_USER} projectName={projectName} notify={notify}/>}
    <h3>Your own log</h3>
    <form className="proc-outreach-form" onSubmit={save}><label className="ui-field">Contact type<select value={kind} onChange={event => setKind(event.target.value as OutreachKind)}><option value="call">Call</option><option value="note">Internal note</option><option value="message">Message</option></select></label><label className="ui-field">What happened?<textarea required rows={3} value={entry} onChange={event => setEntry(event.target.value)} placeholder="Record the question, response, or next step."/></label><Button type="submit" variant="primary"><Plus size={14}/>Add to log</Button></form>
    <div className="proc-outreach-log">{history.map(item => <article key={item.id}><span>{item.kind === "call" ? <Phone size={14}/> : item.kind === "message" ? <MessageSquareText size={14}/> : item.kind === "email" ? <Mail size={14}/> : <FileText size={14}/>}</span><div><strong>{item.kind}</strong><p>{item.text}</p><small>{item.by} · {eventTime(item.at)}</small></div></article>)}</div>
    {!history.length && <Empty title="No outreach yet" description="Log a call, note, or message after contacting this company."/>}
  </Modal>;
}

export function ProcurementPackagesView(props: ViewProps & { project?: Project }) {
  const [proposalPackage, setProposalPackage] = useState<string | null>(null);
  return proposalPackage ? <ProposalWorkspace {...props} initialPackageId={proposalPackage} onBack={() => setProposalPackage(null)}/> : <PackagesWorkspace {...props} onProposals={setProposalPackage}/>;
}

function PackagesWorkspace({ projectName, notify, navigate, onProposals, project }: ViewProps & { onProposals: (packageId: string) => void; project?: Project }) {
  const { procurement: state, runProcurement: run, submissions, run: runSubmissions } = useSubmissions();
  const [directory, setDirectory] = useLocalDraft("directory", initialBidders);
  const [messageDrafts, setMessageDrafts] = useLocalDraft<MessageDraft[]>("messages", []);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All packages");
  const [packageId, setPackageId] = useState("demolition");
  const [invitePackage, setInvitePackage] = useState<string | null>(null);
  const [outreach, setOutreach] = useState<OutreachTarget | null>(null);
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const [removeFor, setRemoveFor] = useState<string | null>(null);
  const projectId = useActiveProject();
  const [bidMessages, setBidMessages] = useBidMessages();
  const [detailTab, setDetailTab] = useState("Scopes");
  const [messageText, setMessageText] = useState("");
  const activePackage = state.packages.find(pkg => pkg.id === packageId) ?? state.packages[0];
  const shown = state.packages.filter(pkg => `${pkg.name} ${pkg.code} ${pkg.owner}`.toLowerCase().includes(query.toLowerCase()) && (filter === "All packages" || packageStatus(state, pkg.id) === filter.toLowerCase()));
  const invitations = activePackage ? state.invitations.filter(item => item.packageId === activePackage.id) : [];
  const conversation = activePackage ? conversations.find(item => item.id === activePackage.id || item.trade.toLowerCase() === activePackage.name.toLowerCase()) : undefined;
  const activeDrafts = activePackage ? messageDrafts.filter(item => item.thread === activePackage.id) : [];

  function saveMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePackage || !messageText.trim()) return;
    setMessageDrafts(previous => [...previous, { id: crypto.randomUUID(), thread: activePackage.id, text: messageText.trim(), time: new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) }]);
    setMessageText("");
    notify("Message saved with this bid package. No message was sent.");
  }

  // An empty bid list says where to start (portal review, Fix 2): the same Add trade package form as Scopes & bid forms,
  // in this project; the new package shows here once saved.
  if (!activePackage) return <div className="proc-view"><PageHeader eyebrow={`${projectName} / Bid management`} title="Bid packages" description="Assign trade owners, invite bidders, and keep outreach with each package."/><Empty title="No bid packages yet" description="Add a trade package to start inviting bidders." action={<TradePackageControls addOnly state={state} run={run} combine={() => null} notify={notify}/>}/></div>;

  return <div className="proc-view">
    <PageHeader eyebrow={`${projectName} / Bid management`} title="Bid packages" description="Assign trade owners, invite bidders, and keep every follow-up with the package." actions={<><Button onClick={() => onProposals(activePackage.id)}><FileText size={16}/>Review proposals</Button><Button variant="primary" onClick={() => setInvitePackage(activePackage.id)}><UserPlus size={16}/>Invite bidders</Button></>}/>
    <PreviewNote>Project scoped package workflow · Invitations and outreach are saved with the open project.</PreviewNote>
    <Stats items={[{ label: "Trade packages", value: state.packages.length, detail: "Across the project" }, { label: "Published", value: state.packages.filter(pkg => packageStatus(state, pkg.id) === "published").length, detail: "Current bid forms", tone: "green" }, { label: "Invitations", value: state.invitations.length, detail: "Companies contacted" }, { label: "Proposals received", value: state.invitations.filter(item => item.status === "submitted").length, detail: "Ready for leveling" }]}/>
    <div className="proc-package-layout">
      <Panel className="proc-package-table"><div className="ui-toolbar"><Tabs tabs={["All packages", "Draft", "Ready", "Published", "Revised"]} value={filter} onChange={setFilter}/><SearchBox value={query} onChange={setQuery} placeholder="Search package, code, or owner…"/></div><div className="ui-table-wrap"><table className="ui-table"><thead><tr><th>Trade package</th><th>Owner</th><th>Bid due</th><th>Coverage</th><th>Status</th><th/></tr></thead><tbody>{shown.map(pkg => { const status = packageStatus(state, pkg.id); const invited = state.invitations.filter(item => item.packageId === pkg.id); const submitted = invited.filter(item => item.status === "submitted").length; return <tr className={pkg.id === activePackage.id ? "proc-active-row" : ""} key={pkg.id}><td><button className="proc-package-link" onClick={() => setPackageId(pkg.id)}><span className="proc-code">{pkg.code}</span><span><strong>{pkg.name}</strong><small>{(n => `${n} bid-form item${n === 1 ? "" : "s"}`)(bidForm(state, pkg.id).length)}</small></span></button></td><td><span className="proc-owner"><i>{pkg.owner[0] || "?"}</i>{pkg.owner || "Unassigned"}</span></td><td><span className="proc-date"><CalendarDays size={14}/>{displayDate(pkg.due)}</span></td><td><strong>{submitted} / {invited.length}</strong><small className="proc-table-sub">proposals received</small></td><td><Badge tone={statusTone(status)}>{statusLabels[status]}</Badge></td><td><Button onClick={() => { setPackageId(pkg.id); setInvitePackage(pkg.id); }}><Mail size={14}/>Invite</Button></td></tr>; })}</tbody></table></div>{!shown.length && <Empty title="No packages match" description="Try another trade, owner, or status."/>}</Panel>
      <Panel title={activePackage.name} subtitle={`${activePackage.code} · ${invitations.length} invited`} action={<Button onClick={() => navigate("scopes")}><FileText size={14}/>Review bid form</Button>} className="proc-invite-panel">
        <div className="proc-package-summary"><span><small>OWNER</small><strong>{activePackage.owner || "Unassigned"}</strong></span><span><small>BID DUE</small><strong>{displayDate(activePackage.due)}</strong></span><span><small>FORM</small><strong>{activePackage.published ? `Published v${activePackage.published.version}` : statusLabels[packageStatus(state, activePackage.id)]}</strong></span></div>
        <LinkedProjectContent kind="package" recordId={activePackage.id}/><Tabs tabs={["Scopes", "Invitations", "Bid responses", "Messages"]} value={detailTab} onChange={setDetailTab}/>
        {detailTab === "Scopes" ? <PackageScopeSources items={bidForm(state, activePackage.id)}/> : detailTab === "Invitations" ? <><BidReminders projectId={projectId} projectName={projectName} pkg={activePackage} state={state} directory={directory} run={run} notify={notify} by={CURRENT_USER}/><div className="proc-invitation-list">{invitations.map(invitation => { const bidder = directory.find(item => item.id === invitation.bidderId); const entries = outreachLog(state, invitation.packageId, invitation.bidderId); return <article key={invitation.id}><span className="proc-company-mark">{(bidder?.company ?? "?").slice(0, 2).toUpperCase()}</span><div><strong>{bidder?.company ?? "Directory company"}</strong><small>{bidder?.name ?? invitation.bidderId} · Invited {displayDate(invitation.invitedAt.slice(0, 10))}</small><button onClick={() => setOutreach({ packageId: invitation.packageId, bidderId: invitation.bidderId })}>{entries.length ? `${entries.length} outreach entr${entries.length === 1 ? "y" : "ies"}` : "Messages & outreach"}{unreadMessages(bidMessages, invitation.id) > 0 && <span className="bid-thread-unread" aria-label={`${unreadMessages(bidMessages, invitation.id)} new messages`}>{unreadMessages(bidMessages, invitation.id)}</span>}<ArrowRight size={12}/></button><button onClick={() => setLinkFor(invitation.id)}>Private link<ArrowRight size={12}/></button><button className="proc-remove-invitation" onClick={() => setRemoveFor(invitation.id)}><Trash2 size={12}/>Remove</button></div>{invitation.status === "submitted" ? <Badge tone="green">Submitted bid</Badge> : <select aria-label={`Invitation status for ${bidder?.company ?? invitation.bidderId}`} value={invitation.status} className={`proc-status-select ${invitationTone(invitation.status)}`} onChange={event => runAndNotify(run, current => setInvitationStatus(current, invitation.id, event.target.value as InvitationStatus), notify, "Invitation status updated.")}><option value="invited">Invited</option><option value="bidding">Bidding</option><option value="declined">Declined</option></select>}</article>; })}</div>{!invitations.length && <Empty title="No bidders invited" description="Invite suggested companies or search the full directory." action={<Button onClick={() => setInvitePackage(activePackage.id)}><UserPlus size={14}/>Invite bidders</Button>}/>}</> : detailTab === "Bid responses" ? <EstimatorSubmissions packageId={activePackage.id} procurement={state} submissions={submissions} directory={directory}/> : <div className="proc-package-thread">
          <header><div><strong>Package message thread</strong><small>{conversation ? `${conversation.company} · ${conversation.name}` : "Questions and replies stay with this trade package."}</small></div><Badge tone="amber">Browser draft</Badge></header>
          <div className="proc-package-messages">{conversation && <article><span className="proc-company-mark">{conversation.initial}</span><div><strong>{conversation.name}<small>{conversation.time}</small></strong><p>{conversation.text}</p></div></article>}{activeDrafts.map(draft => <article className="own" key={draft.id}><span className="proc-company-mark">Y</span><div><strong>You<Badge tone="amber">Local draft</Badge></strong><p>{draft.text}</p><small>{draft.time}</small></div></article>)}</div>
          {!conversation && !activeDrafts.length && <Empty title="No messages yet" description="Start a package conversation below or record a call or note from the Invitations tab."/>}
          <form className="proc-package-compose" onSubmit={saveMessage}><textarea required rows={3} value={messageText} onChange={event => setMessageText(event.target.value)} placeholder={`Add a message to ${activePackage.name}…`}/><div><span>Saved to this project in the demo. Nothing is emailed.</span><Button type="submit" variant="primary"><MessageSquareText size={14}/>Save message</Button></div></form>
        </div>}
      </Panel>
    </div>
    {invitePackage && <BidderInvite state={state} pkgId={invitePackage} directory={directory} sample={projectId === SAMPLE_PROJECT_ID} project={project} setDirectory={setDirectory} run={run} notify={notify} onClose={() => setInvitePackage(null)}/>}
    {removeFor && (() => {
      const invitation = state.invitations.find(item => item.id === removeFor), bidder = directory.find(item => item.id === invitation?.bidderId), pkg = state.packages.find(item => item.id === invitation?.packageId);
      return invitation ? <RemoveInvitationDialog invitation={invitation} company={bidder?.company ?? "This company"} trade={pkg?.name ?? "this trade"} submissions={submissions} runProcurement={run} runSubmissions={runSubmissions} setMessages={setBidMessages} notify={notify} onClose={() => setRemoveFor(null)}/> : null;
    })()}
    {linkFor && (() => {
      const invitation = state.invitations.find(item => item.id === linkFor), bidder = directory.find(item => item.id === invitation?.bidderId), pkg = state.packages.find(item => item.id === invitation?.packageId);
      return invitation ? <PortalLinkDialog projectId={projectId} projectName={projectName} invitationId={invitation.id} trade={pkg?.name ?? "this trade"} company={bidder?.company ?? invitation.bidderId} contact={bidder?.name ?? ""} email={bidder?.email ?? ""} due={pkg?.due} by={CURRENT_USER} notify={notify} onSent={subject => run(current => logOutreach(current, { packageId: invitation.packageId, bidderId: invitation.bidderId, kind: "email", text: `Invitation sent: ${subject}` }, CURRENT_USER))} onClose={() => setLinkFor(null)}/> : null;
    })()}
    {outreach && <OutreachDialog projectName={projectName} messages={bidMessages} setMessages={setBidMessages} state={state} target={outreach} directory={directory} run={run} notify={notify} onClose={() => setOutreach(null)}/>}
  </div>;
}
