"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle, ArrowRight, Award as AwardIcon, Bell, Check, CheckCircle2,
  Download, Eye, FileCheck2, FileText, History, MessageSquare, PenLine, Plus,
  Send, ShieldCheck, Signature, Trash2, Undo2,
} from "lucide-react";
import {
  DEFAULT_EXHIBIT_TEMPLATE, DEFAULT_SUBCONTRACT_TEMPLATE,
  activeAward, addExhibitComment, agreeExhibit, awardStage,
  cancelAward, executeSubcontract, generateSubcontract,
  latestExhibit, markAwardNotificationsRead, renderDocumentText,
  requestExhibitChanges, reviseExhibit, sendSubcontract, setCommentResolved,
  shareExhibit, signSubcontract, unresolvedComments,
  type AwardContext, type AwardErrors, type AwardStage,
  type AwardState, type DocumentContent, type Party, type Signer,
} from "../../lib/award";
import type { LevelingBasis } from "../../lib/budget";
import { initialBidders, type Bidder } from "../../lib/data/commercial";
import { useAward } from "../../lib/use-award";
import { useClarifications } from "../../lib/clarifications-client";
import type { Project } from "../../lib/projects";
import { useBudget } from "../../lib/use-budget";
import { useLocalDraft, writeDraft } from "../../lib/use-local-draft";
import { useSubmissions } from "../../lib/use-submissions";
import {
  Badge, Button, Empty, Modal, PageHeader, Panel, PreviewNote, Stats, Tabs,
  downloadText, usd, type Screen, type ViewProps,
} from "./shared";
import { AgreementEmail, AwardNotices } from "./bid-emails-ui";
import { TeachMemory } from "./teach-memory";
import { PayApplications } from "./pay-apps-ui";
import { RateCompanyButton } from "./ratings-ui";
import { exhibitADocuments } from "../../lib/project-scopes";
import { useProjectDocuments } from "../../lib/project-files-client";
import { OtherExhibits, ContractScopeDraft, AssetLink } from "./contract-files";
import { templateFor } from "../../lib/company-forms";
import type { CompanyForm } from "../../lib/contract-files";
import { EXHIBITS, missingContractFiles, setContractFiles } from "../../lib/contract-files";
import { assetUrl } from "../../lib/document-assets";
import { applyBestAndFinal, applyEnvelope, AwardRuleError, envelopeRequest, recordEnvelope, type AwardBestAndFinal } from "../../lib/award";
import { bestAndFinalFor, type Bafo } from "../../lib/buyout";
import { bidderCertifications, companyFor, declaredOn, type ProgramShare } from "../../lib/compliance";
import { useBuyout } from "../../lib/use-buyout";
import { canCheck, envelopeLive, type EnvelopeSigners } from "../../lib/docusign";
import { readEnvelopeStatus, sendEnvelope, useDocusign, voidEnvelopeNow } from "../../lib/docusign-client";
import { DocusignPanel, DocusignSetupNote, SignerFields } from "./docusign-send";
import {
  awardChoices, awardSubcontract, ballInCourt, executeAgreement, followEnvelope, reopenAgreement, sendAgreementBack,
  sendAgreementForSignature, unreadContractNotices, type AwardChoice, type ReviewTurn,
} from "../../lib/subcontract-review";
import { AgreementLog, AgreementThread, BallInCourt } from "./agreement-review";
import "./award-ui.css";
import { CURRENT_USER as actor } from "../../lib/current-user";

const basisLabels: Record<LevelingBasis, string> = {
  base: "Base bid", provisional: "Provisional leveled total", reviewed: "Reviewed leveled total",
};
const stageLabels: Record<AwardStage, string> = {
  cancelled: "Cancelled", "exhibit-draft": "Exhibit A draft", "exhibit-shared": "Exhibit A shared",
  "exhibit-changes-requested": "Changes requested", "exhibit-agreed": "Exhibit A agreed",
  "subcontract-draft": "Subcontract draft", "signature-pending": "Awaiting subcontractor",
  "subcontractor-signed": "Needs countersignature", countersigned: "Ready to execute", executed: "Executed",
  "agreement-subcontractor": "Ball in court – Subcontractor", "agreement-contractor": "Ball in court – General contractor", "agreement-agreed": "Agreed · execute it",
};
const flow = ["Awarded", "Exhibit A", "Agreed", "Signatures", "Executed"];
// Marcel, 4 Dec (item 2): an award made with Award subcontract goes back and forth until both sides agree, then is executed.
const reviewFlow = ["Awarded", "Subcontractor review", "Both agree", "Executed"];
const TABS = ["Exhibit A", "All other exhibits", "Subcontract agreement", "Pay applications"];
/** The tab another page asked for; the old Subcontract, Comments and Activity tabs are all under Subcontract agreement now. */
const tabFor = (asked: string | null) => asked && TABS.includes(asked) ? asked : asked ? "Subcontract agreement" : "Exhibit A";

function reviewIndex(stage: AwardStage) {
  if (stage === "executed") return 3;
  if (stage === "agreement-subcontractor" || stage === "agreement-contractor") return 1;
  return 2;
}

function stageIndex(stage: AwardStage) {
  if (stage === "executed") return 4;
  if (["signature-pending", "subcontractor-signed", "countersigned"].includes(stage)) return 3;
  if (["exhibit-agreed", "subcontract-draft"].includes(stage)) return 2;
  if (["exhibit-draft", "exhibit-shared", "exhibit-changes-requested"].includes(stage)) return 1;
  return 0;
}

function stamp(value: string | null | undefined) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function copyDocument(content: DocumentContent): DocumentContent {
  return { title: content.title, sections: content.sections.map(section => ({ heading: section.heading, lines: [...section.lines] })) };
}

function ErrorSummary({ errors }: { errors: AwardErrors }) {
  const messages = [...new Set(Object.values(errors).filter((message): message is string => !!message))];
  return messages.length ? <div className="award-errors" role="alert"><AlertTriangle size={17}/><div>{messages.map(message => <p key={message}>{message}</p>)}</div></div> : null;
}

function DocumentPreview({ content, status, company }: { content: DocumentContent; status: string; company?: import("../../lib/contract-files").CompanyForm }) {
  return <article className="award-paper">
    <header><span className="award-paper-brand">{company?.logo && <img src={assetUrl(company.logo)} alt={`${company.name} logo`} style={{maxWidth:120,maxHeight:45}}/>}{company?.name || "General contractor"}</span><Badge tone="amber">{status}</Badge></header>
    <h2>{content.title}</h2>
    {content.sections.map((section, index) => <section key={`${section.heading}-${index}`}>
      <h3>{/^\d+(?:\.\d+)*[.)]\s/.test(section.heading) ? section.heading : `${String(index + 1).padStart(2, "0")}. ${section.heading}`}</h3>
      {section.lines.length ? <ul>{section.lines.map((line, lineIndex) => <li key={`${line}-${lineIndex}`}>{line}</li>)}</ul> : <p className="award-paper-empty">No entries recorded.</p>}
    </section>)}
    <footer>Prepared in Structor · Browser demo document</footer>
  </article>;
}

/** The bidder's share of each certification program the project requires, and the dollars it would count at its price. */
function CandidateCertifications({ shares }: { shares: ProgramShare[] }) {
  if (!shares.length) return null;
  return <p className="award-candidate-certs">{shares.map(s => <span key={s.program} className={s.percent === null ? "unknown" : ""}>{s.program} {s.percent === null ? "not stated" : `${Number.isInteger(s.percent) ? s.percent : s.percent.toFixed(2)}%`}{s.counted !== null && s.percent ? ` · ${usd(s.counted)}` : ""}{s.source === "bid" ? " (declared on the bid)" : ""}</span>)}</p>;
}

const offerOf = (bafo: Bafo): AwardBestAndFinal => ({ amount: bafo.amount, receivedAt: bafo.receivedAt, source: bafo.source ?? "typed", ...(bafo.revision ? { revision: bafo.revision } : {}) });

/** A company's best and final differs from its contract: use it while the contract can still change, and say so if it can't. */
function BafoNotice({ offer, amount, open, onUse }: { offer: Bafo; amount: number; open: boolean; onUse: () => void }) {
  const from = offer.source === "proposal" && offer.revision ? `from their V${offer.revision} proposal` : `recorded by ${offer.by}`;
  return <div className="award-bafo-notice" role="note"><span><strong>Best and final {usd(offer.amount)}</strong> {from}, {new Date(offer.receivedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}. {open ? `This contract is at ${usd(amount)}.` : `The subcontract already went out at ${usd(amount)}.`}</span>{open && <Button variant="primary" onClick={onUse}>Use best and final</Button>}</div>;
}

/**
 * Contracts and Contract comparison are two tabs of one page (Marcel, 4 Dec: Contract comparison "under Contracts &
 * procurement → Contracts"); each keeps its own screen id, so links and quick find still open either.
 */
export function ContractsTabs({ screen, navigate }: { screen: Screen; navigate: (screen: Screen) => void }) {
  return <div className="contracts-switch"><Tabs tabs={["Subcontracts", "Contract comparison"]} value={screen === "contract-compare" ? "Contract comparison" : "Subcontracts"} onChange={value => navigate(value === "Contract comparison" ? "contract-compare" : "contracts")}/></div>;
}

const errorText = (errors: AwardErrors | null) => errors ? [...new Set(Object.values(errors).filter(Boolean))].join(" ") || "That isn't allowed right now." : null;

export function AwardView({ projectName, notify, navigate, project }: ViewProps & { project: Project }) {
  const { projectId, procurement, runProcurement, submissions } = useSubmissions();
  const { requests: clarifications, loading: clarificationsLoading, error: clarificationsError, reload: reloadClarifications } = useClarifications(projectId);
  const { state: budget } = useBudget();
  const { state, run } = useAward();
  const { state: buyout } = useBuyout();
  const [directory] = useLocalDraft<Bidder[]>("directory", initialBidders);
  const [loadedPackageId] = useLocalDraft("leveling-submission-package", "");
  const [packageId, setPackageId] = useState("");
  const { documents: projectDocuments } = useProjectDocuments();
  const [budgetLineId, setBudgetLineId] = useState("");
  const [allowanceIds, setAllowanceIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<AwardErrors>({});
  // The tab another page asked for (Exhibits' "Exhibit A" or "All other exhibits", buyout's "Subcontract agreement"), kept until this page has opened on it.
  const [tab, setTab] = useState(() => { try { return tabFor(sessionStorage.getItem("contracts-tab")); } catch { return "Exhibit A"; } });
  useEffect(() => { try { sessionStorage.removeItem("contracts-tab"); } catch { /* no storage */ } }, []);
  const [revisionNumber, setRevisionNumber] = useState(0);
  const [editDocument, setEditDocument] = useState<{ content: DocumentContent; note: string } | null>(null);
  const [commentMode, setCommentMode] = useState<"comment" | "changes" | null>(null);
  const [commentParty, setCommentParty] = useState<Party>("contractor");
  const [commentAuthor, setCommentAuthor] = useState(actor);
  const [commentText, setCommentText] = useState("");
  const [agreementOpen, setAgreementOpen] = useState(false);
  const [agreementParty, setAgreementParty] = useState<Party>("subcontractor");
  const [agreementName, setAgreementName] = useState("");
  const [contractorOpen, setContractorOpen] = useState(false);
  const [packageOpen, setPackageOpen] = useState(false);
  const [company] = useLocalDraft<CompanyForm>("company-form", { name: "General contractor" });
  const [contractorName, setContractorName] = useState("General contractor");
  const [signatureParty, setSignatureParty] = useState<Party | null>(null);
  const [signer, setSigner] = useState<Signer>({ name: "", title: "", email: "" });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const docusign = useDocusign();
  const [signers, setSigners] = useState<EnvelopeSigners>({ subcontractor: { name: "", email: "" }, contractor: { name: "", email: "" } });
  const [resendOpen, setResendOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  // Award subcontract (Marcel, 4 Dec): the company from the scope review, the amount, and Reopen after they agreed.
  const [awardOpen, setAwardOpen] = useState(false);
  const [choiceId, setChoiceId] = useState("");
  const [amountText, setAmountText] = useState("");
  const [allChoices, setAllChoices] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");

  // The package another screen asked for (Scope review & buyout's "Award subcontract"), kept until it is shown: reading
  // and clearing it in one pass lost it when the effect ran twice (React's development check), and Concrete opened instead.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    const note = sessionStorage.getItem("contracts-package");
    if (note) { asked.current = note; sessionStorage.removeItem("contracts-package"); }
    const target = asked.current;
    if (target && procurement.packages.some(p => p.id === target)) { if (packageId === target) asked.current = null; else setPackageId(target); return; }
    if (procurement.packages.some(pkg => pkg.id === packageId)) return;
    const first = loadedPackageId || state.awards.find(award => !award.cancelled)?.packageId || procurement.packages.find(pkg => pkg.published)?.id || procurement.packages[0]?.id || "";
    setPackageId(first);
  }, [loadedPackageId, packageId, procurement.packages, state.awards]);

  const pkg = procurement.packages.find(item => item.id === packageId);
  const award = packageId ? activeAward(state, packageId) : undefined;
  const stage = award ? awardStage(award) : null;
  const review = award?.review;
  const currentRevision = award ? award.exhibit.revisions.find(revision => revision.number === revisionNumber) ?? latestExhibit(award) : null;
  const directLines = budget.lines.filter(line => line.classification === "direct");
  // A budget split by cost center (Project 1: New construction and Sitework) has the same line in each; name the cost center.
  const centered = new Set(directLines.map(line => line.costCenter)).size > 1;
  const availableAllowances = budget.allowances.filter(item => item.status !== "excluded");
  const unread = state.notifications.filter(note => !note.read && note.recipientType === "team").length;
  const choices: AwardChoice[] = pkg ? awardChoices({ packageId: pkg.id, procurement, submissions, directory, buyout }) : [];
  const reviewed = choices.filter(choice => choice.reviewed);
  const shownChoices = allChoices || !reviewed.length ? choices : reviewed;
  const chosen = choices.find(choice => choice.invitationId === choiceId) ?? null;
  const awardBafo = award ? bestAndFinalFor(buyout, submissions, award.packageId, directory, { bidderId: award.bidderId, company: award.snapshot.company.name }) : null;
  const bafoDiffers = !!award && !!awardBafo && awardBafo.amount !== award.amount;
  // Under review the amount can change on our turn only; it goes out with the next round.
  const contractOpen = review ? review.status === "with-contractor" : !award?.subcontract || award.subcontract.status === "draft";
  // Exhibit A changes on our turn only, so the subcontractor's comments always refer to what they were sent.
  const exhibitEditable = !!award && (review ? review.status === "with-contractor" : award.exhibit.status !== "agreed");

  function perform(action: (current: AwardState) => AwardState, message: string, close?: () => void) {
    const nextErrors = run(action);
    setErrors(nextErrors ?? {});
    if (!nextErrors) { close?.(); notify(message); }
    return !nextErrors;
  }

  function pick(choice: AwardChoice) {
    setChoiceId(choice.invitationId); setAmountText(choice.amount === null ? "" : String(choice.amount)); setErrors({});
  }
  function openAward() {
    setErrors({}); setAllChoices(false); setBudgetLineId(""); setAllowanceIds([]); setContractorName(company.name || "General contractor");
    const first = reviewed[0] ?? choices[0];
    if (first) pick(first); else { setChoiceId(""); setAmountText(""); }
    setAwardOpen(true);
  }

  function makeAward() {
    if (clarificationsLoading || clarificationsError || !pkg) return;
    if (!chosen) { setErrors({ choice: "Pick the subcontractor." }); return; }
    const amount = amountText.trim() ? Number(amountText) : Number.NaN;
    const context: AwardContext = {
      projectId, projectName, procurement, submissions, candidates: [], budget, directory, clarifications,
      documents: exhibitADocuments(projectDocuments, pkg, procurement.packages),
      projectAddress: project.location, projectStart: project.start, projectFinish: project.finish,
    };
    const bestAndFinal = chosen.offer && chosen.offer.amount === amount ? offerOf(chosen.offer) : null;
    const templates = { exhibit: templateFor(company, "exhibit-a", DEFAULT_EXHIBIT_TEMPLATE), subcontract: templateFor(company, "subcontract", DEFAULT_SUBCONTRACT_TEMPLATE) };
    if (perform(current => awardSubcontract(current, context, { invitationId: chosen.invitationId, amount, contractorName, budgetLineId: budgetLineId || null, allowanceIds, bestAndFinal }, actor, undefined, templates),
      `${pkg.name} awarded to ${chosen.company}. The agreement is in their portal: ball in court – Subcontractor. Tell the bidders sends the award notice and the thank-you to the others.`, () => setAwardOpen(false))) {
      setTab("Subcontract agreement"); setRevisionNumber(0);
    }
  }

  function openUnread() {
    const note = unreadContractNotices(state, 1)[0];
    const target = note ? state.awards.find(item => item.id === note.awardId) : undefined;
    if (target) setPackageId(target.packageId);
    setTab("Subcontract agreement");
    if (note) run(current => markAwardNotificationsRead(current, current.notifications.filter(n => n.awardId === note.awardId && n.recipientType === "team" && !n.read).map(n => n.id)));
  }

  /** The contractor's preview of the subcontractor's portal, opened on this company's Subcontract tab. */
  function previewAsSubcontractor() {
    if (!award) return;
    try { writeDraft(projectId, "portal-acting-invitation", award.invitationId); sessionStorage.setItem("portal-section", "Subcontract"); } catch { /* the preview opens on its first invitation */ }
    navigate("portal");
  }

  function sendBack(turn: ReviewTurn): string | null {
    if (!award) return null;
    const problem = errorText(run(current => sendAgreementBack(current, award.id, turn)));
    if (!problem) notify(`Sent back to ${award.snapshot.company.name}'s portal: ball in court – Subcontractor. No email was sent.`);
    return problem;
  }

  function executeNow() {
    if (!award) return;
    if (docusign.ready) { prepareSigners(); setResendOpen(true); return; }
    perform(current => executeAgreement(current, award.id, actor), `${award.snapshot.packageName} subcontract executed. The final copy is in ${award.snapshot.company.name}'s portal, and the trade shows as Awarded in Scope review & buyout.`);
  }

  function openEditor() {
    if (!award) return;
    setEditDocument({ content: copyDocument(latestExhibit(award).content), note: "" }); setErrors({});
  }

  function saveRevision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!award || !editDocument) return;
    perform(current => reviseExhibit(current, award.id, editDocument.content, editDocument.note, actor), "A new Exhibit A revision was created.", () => { setEditDocument(null); setRevisionNumber(0); });
  }

  function openComment(mode: "comment" | "changes") {
    if (!award) return;
    const party: Party = mode === "changes" ? "subcontractor" : "contractor";
    setCommentMode(mode); setCommentParty(party); setCommentAuthor(party === "subcontractor" ? award.snapshot.company.contact : actor); setCommentText(""); setErrors({});
  }

  function saveComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!award || !commentMode) return;
    const action = commentMode === "changes"
      ? (current: AwardState) => requestExhibitChanges(current, award.id, { author: commentAuthor, text: commentText })
      : (current: AwardState) => addExhibitComment(current, award.id, { author: commentAuthor, party: commentParty, text: commentText });
    perform(action, commentMode === "changes" ? "Change request recorded and the project team was notified." : "Comment added to Exhibit A.", () => setCommentMode(null));
  }

  function openSignature(party: Party) {
    if (!award) return;
    setSignatureParty(party); setSigner(party === "subcontractor"
      ? { name: award.snapshot.company.contact, title: "", email: award.snapshot.company.email }
      : { name: actor, title: "Project manager", email: "" });
    setErrors({});
  }

  function useBafo() {
    if (!award || !awardBafo) return;
    perform(current => applyBestAndFinal(current, award.id, offerOf(awardBafo), actor), `Contract amount is now ${usd(awardBafo.amount)}, the best and final offer.${award.review ? " It goes out with the next round." : ""}`, () => setPackageOpen(false));
  }

  // The people who sign, as last sent if it's going out again.
  function prepareSigners() {
    if (!award) return;
    setSigners(award.subcontract?.docusign?.signers ?? { subcontractor: { name: award.snapshot.company.contact, email: award.snapshot.company.email }, contractor: { name: actor, email: "" } });
    setErrors({});
  }

  /** Sends the package through DocuSign. The subcontract only moves on once DocuSign has it. */
  async function sendWithDocusign(prepare: (current: AwardState) => AwardState, close: () => void) {
    if (!award) return;
    setSending(true); setErrors({});
    const record = award.review ? sendAgreementForSignature : recordEnvelope;
    try {
      const sent = await sendEnvelope(envelopeRequest(prepare(state), award.id, signers));
      perform(current => record(prepare(current), award.id, sent, signers, actor), `Sent to ${signers.subcontractor.name} with DocuSign. ${signers.contractor.name} countersigns after them.`, close);
    } catch (error) {
      setErrors(error instanceof AwardRuleError ? error.errors : { subcontract: error instanceof Error ? error.message : "The subcontract could not be sent." });
    } finally { setSending(false); }
  }

  const envelope = award?.subcontract?.docusign;
  async function checkEnvelope() {
    if (!award || !envelope) return;
    setChecking(true);
    const follow = award.review ? followEnvelope : applyEnvelope;
    try {
      const latest = await readEnvelopeStatus(envelope.envelopeId);
      const problem = run(current => follow(current, award.id, latest));
      setErrors(problem ?? {});
    } catch (error) { setErrors({ subcontract: error instanceof Error ? error.message : "DocuSign could not be reached." }); }
    finally { setChecking(false); }
  }
  // Opening Subcontract agreement reads the envelope, if DocuSign's limit allows it.
  useEffect(() => {
    if (tab === "Subcontract agreement" && docusign.ready && envelope && envelopeLive(envelope.status) && canCheck(envelope.checkedAt)) void checkEnvelope();
  }, [tab, docusign.ready, envelope?.envelopeId]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A live envelope is voided first, so nobody can sign a contract whose award is gone. If that fails, the award stays. */
  async function cancelCurrentAward() {
    if (!award) return;
    if (envelope && envelopeLive(envelope.status) && cancelReason.trim()) {
      setSending(true);
      try { await voidEnvelopeNow(envelope.envelopeId, cancelReason); }
      catch (error) { setErrors({ award: `The DocuSign envelope could not be voided, so the award stays as it is. ${error instanceof Error ? error.message : ""}` }); return; }
      finally { setSending(false); }
    }
    perform(current => cancelAward(current, award.id, cancelReason, actor), "Award cancelled; the trade can be awarded again.", () => setCancelOpen(false));
  }

  const awardsLive = state.awards.filter(item => !item.cancelled);
  const executed = awardsLive.filter(item => item.subcontract?.status === "executed").length;
  const ourTurn = awardsLive.filter(item => item.subcontract?.status !== "executed" && ballInCourt(item).party === "contractor").length;
  const sub = award?.subcontract ?? null;
  const missing = sub?.attachments ? missingContractFiles(sub.attachments) : [];

  return <div className="award-view">
    <ContractsTabs screen="contracts" navigate={navigate}/>
    <PageHeader eyebrow={`${projectName} / Contracts & procurement`} title="Contracts" description="For each trade: Exhibit A with its revisions, all the other exhibits, and the subcontract agreement, which goes back and forth with the subcontractor through their portal until both sides agree." actions={<>
      <Button onClick={() => navigate("settings")}>Company forms & logo</Button>{unread > 0 && <Button onClick={openUnread}><Bell size={16}/>{unread} unread</Button>}
      <Button onClick={() => navigate("buyout")}>Scope review & buyout<ArrowRight size={15}/></Button>
    </>}/>
    <PreviewNote>Nothing is emailed: the subcontractor reviews the agreement in their portal (their private link from Bid packages), and you are told here and under the bell. DocuSign emails its own signers when it is connected.</PreviewNote>
    <Stats items={[
      { label: "Trade packages", value: procurement.packages.length, detail: `${procurement.packages.filter(item => item.published).length} published bid forms` },
      { label: "Awarded", value: awardsLive.length, detail: "One live award per trade" },
      { label: "Your turn", value: ourTurn, detail: "Ball in court – General contractor", tone: ourTurn ? "amber" : undefined },
      { label: "Executed", value: executed, detail: "Final copies in the subs' portals", tone: executed ? "green" : undefined },
    ]}/>

    <div className="award-layout">
      <aside className="award-package-rail" aria-label="Trade packages">
        <header><span>TRADES</span><small>{procurement.packages.length} packages</small></header>
        {procurement.packages.map(item => {
          const itemAward = activeAward(state, item.id);
          const itemStage = itemAward ? awardStage(itemAward) : null;
          const ready = !itemAward && item.published && awardChoices({ packageId: item.id, procurement, submissions, directory, buyout }).some(choice => choice.reviewed);
          return <button key={item.id} className={packageId === item.id ? "active" : ""} onClick={() => { setPackageId(item.id); setErrors({}); }}>
            <span className="award-trade-code">{item.division}</span><span><strong>{item.name}</strong><small>{itemStage ? stageLabels[itemStage] : ready ? "Scope reviewed · ready to award" : item.published ? "Not awarded" : "Bid form not published"}</small></span>
            {itemStage === "executed" ? <CheckCircle2 size={17}/> : itemAward ? <FileCheck2 size={17}/> : <ArrowRight size={15}/>}
          </button>;
        })}
      </aside>

      <main className="award-main">
        {!pkg ? <Panel><Empty title="No trade packages yet" description="Create a bid package before preparing an award." action={<Button onClick={() => navigate("packages")}>Open bid packages</Button>}/></Panel> : <>
          {award && <section className="award-summary">
            <span className="award-summary-icon"><AwardIcon size={25}/></span>
            <div><small>{award.snapshot.packageCode} · {award.snapshot.packageName}</small><h2>{award.snapshot.company.name}</h2><p>{award.snapshot.company.contact}{award.snapshot.company.email ? ` · ${award.snapshot.company.email}` : ""}</p></div>
            <div className="award-summary-value"><small>SUBCONTRACT AMOUNT</small><strong>{usd(award.amount)}</strong><span>{award.bestAndFinal ? "Best and final" : basisLabels[award.basis]}</span></div>
            <Badge tone={stage === "executed" ? "green" : stage === "cancelled" ? "red" : "amber"}>{stage ? stageLabels[stage] : "Awarded"}</Badge>
            {stage !== "executed" && <button className="award-cancel" onClick={() => { setCancelOpen(true); setCancelReason(""); setErrors({}); }}>Cancel award</button>}
            {/* The award notice and the thank-you to the others (lib/bid-emails), sent or written by a person. */}
            {pkg && stage !== "cancelled" && <AwardNotices projectId={projectId} projectName={projectName} pkg={pkg} state={procurement} award={award} directory={directory} run={runProcurement} notify={notify} by={actor}/>}
          </section>}

          {award && stage && (review
            ? <div className="award-flow" style={{ gridTemplateColumns: `repeat(${reviewFlow.length},1fr)` }}>{reviewFlow.map((label, index) => <div className={index < reviewIndex(stage) || stage === "executed" ? "done" : index === reviewIndex(stage) ? "current" : ""} key={label}><span>{index < reviewIndex(stage) || stage === "executed" ? <Check size={14}/> : index + 1}</span><strong>{label}</strong></div>)}</div>
            : <div className="award-flow">{flow.map((label, index) => <div className={index < stageIndex(stage) ? "done" : index === stageIndex(stage) ? "current" : ""} key={label}><span>{index < stageIndex(stage) ? <Check size={14}/> : index + 1}</span><strong>{label}</strong></div>)}</div>)}
          {bafoDiffers && <BafoNotice offer={awardBafo} amount={award.amount} open={contractOpen} onUse={useBafo}/>}
          <Tabs tabs={TABS} value={tab} onChange={value => { setTab(value); setErrors({}); }}/>
          <ErrorSummary errors={errors}/>

          {tab === "Exhibit A" && (!award || !currentRevision ? <Panel><Empty title={`${pkg.name} isn't awarded yet`} description="Exhibit A is drawn up from the awarded company's bid when you award the subcontract, then revised as Rev 2, Rev 3… as the review needs." action={<Button variant="primary" onClick={() => setTab("Subcontract agreement")}>Open Subcontract agreement<ArrowRight size={15}/></Button>}/></Panel> : <div className="award-document-layout">
            <Panel title={`Exhibit A · Rev ${currentRevision.number}`} subtitle={`${currentRevision.template.name} · Created ${stamp(currentRevision.createdAt)}${review && sub?.exhibitRevision === currentRevision.number && sub.status === "draft" ? ` · sent in round ${review.round}` : ""}`} action={<Badge tone={award.exhibit.status === "agreed" ? "green" : "amber"}>{award.exhibit.status.replaceAll("-", " ")}</Badge>}>
              <div className="award-document-actions">
                <Button onClick={() => downloadText(`${slug(award.snapshot.packageName)}-exhibit-a-rev-${currentRevision.number}.txt`, renderDocumentText(currentRevision.content))}><Download size={15}/>Download</Button>
                {exhibitEditable && <ContractScopeDraft key={award.id} award={award} save={(content,note) => perform(current => reviseExhibit(current, award.id, content, note, actor), "Reviewed Section 3 saved as a new revision.", () => setRevisionNumber(0))}/>}{exhibitEditable && <Button onClick={openEditor}><PenLine size={15}/>Create revision</Button>}
                {!review && award.exhibit.status !== "agreed" && award.exhibit.status !== "shared" && <Button variant="primary" onClick={() => perform(current => shareExhibit(current, award.id), "Exhibit A share recorded. No email was sent.")}><Send size={15}/>{award.exhibit.status === "changes-requested" ? "Reshare revision" : "Share for review"}</Button>}
                {!review && award.exhibit.status === "shared" && <><Button onClick={() => openComment("changes")}><MessageSquare size={15}/>Request changes</Button><Button variant="primary" onClick={() => { setAgreementName(award.snapshot.company.contact); setAgreementParty("subcontractor"); setAgreementOpen(true); setErrors({}); }}><Check size={15}/>Record agreement</Button></>}
              </div>
              {review && !exhibitEditable && sub?.status === "draft" && <p className="award-package-missing" role="note">{review.status === "with-subcontractor" ? `With ${award.snapshot.company.name} for review. Create the next revision when it comes back to you.` : `${award.snapshot.company.name} agreed to Rev ${review.agreed?.exhibitRevision}. Reopen the agreement under Subcontract agreement to change it.`}</p>}
              <DocumentPreview company={award.contractFiles?.company} content={currentRevision.content} status={`EXHIBIT A · REV ${currentRevision.number}`}/>
            </Panel>
            <aside className="award-document-side">
              <Panel title="Revisions" subtitle={`${award.exhibit.revisions.length} saved revision${award.exhibit.revisions.length === 1 ? "" : "s"}`}>
                <div className="award-revisions">{[...award.exhibit.revisions].reverse().map(revision => <button className={revision.number === currentRevision.number ? "active" : ""} key={revision.number} onClick={() => setRevisionNumber(revision.number)}><span><History size={15}/></span><span><strong>Rev {revision.number}</strong><small>{revision.note || "No revision note"}</small><small>{revision.createdBy} · {stamp(revision.createdAt)}</small></span></button>)}</div>
              </Panel>
              <Panel title="Award snapshot" subtitle="Frozen when the trade was awarded."><dl className="award-facts"><div><dt>Bid form</dt><dd>Version {award.snapshot.formVersion}</dd></div><div><dt>Bid revision</dt><dd>{award.revisionNumber || "No portal bid"}</dd></div><div><dt>Scope items</dt><dd>{award.snapshot.scope.length}</dd></div><div><dt>Exclusions</dt><dd>{award.snapshot.scope.filter(item => item.answer === "N").length + award.snapshot.exclusions.length}</dd></div><div><dt>Allowances</dt><dd>{award.snapshot.allowances.length}</dd></div><div><dt>Owner</dt><dd>{award.snapshot.packageOwner}</dd></div></dl></Panel>
              {award.exhibit.agreement && <div className="award-agreement"><ShieldCheck size={20}/><div><strong>Rev {award.exhibit.agreement.revisionNumber} agreed</strong><small>{award.exhibit.agreement.by} · {stamp(award.exhibit.agreement.at)}</small></div></div>}
            </aside>
            {!review && <Panel title="Exhibit A comments" subtitle="Both sides of the review in one timeline." action={award.exhibit.status !== "agreed" ? <Button variant="primary" onClick={() => openComment("comment")}><Plus size={15}/>Add comment</Button> : <Badge tone="green">Locked after agreement</Badge>}>
              <div className="award-comments">{award.exhibit.comments.map(comment => <article className={comment.resolved ? "resolved" : ""} key={comment.id}><span className={`award-comment-avatar ${comment.party}`}>{comment.author.slice(0, 1).toUpperCase()}</span><div><header><span><strong>{comment.author}</strong><Badge tone={comment.party === "contractor" ? "blue" : "amber"}>{comment.party}</Badge><Badge tone={comment.resolved ? "green" : "red"}>{comment.resolved ? "Resolved" : "Open"}</Badge></span><small>Rev {comment.revisionNumber} · {stamp(comment.at)}</small></header><p>{comment.text}</p>{comment.resolved && <small>Resolved by {comment.resolvedBy} · {stamp(comment.resolvedAt)}</small>}</div>{award.exhibit.status !== "agreed" && <Button onClick={() => perform(current => setCommentResolved(current, award.id, comment.id, !comment.resolved, actor), comment.resolved ? "Comment reopened." : "Comment resolved.")}>{comment.resolved ? "Reopen" : "Resolve"}</Button>}</article>)}</div>
              {!award.exhibit.comments.length && <Empty title="No comments yet" description="Share Exhibit A, then record questions and decisions from either party."/>}
              {award.exhibit.status === "shared" && <div className="award-comment-footer"><span>{unresolvedComments(award).length} unresolved comment{unresolvedComments(award).length === 1 ? "" : "s"}</span><Button onClick={() => openComment("changes")}>Record subcontractor change request</Button></div>}
            </Panel>}
          </div>)}

          {tab === "Pay applications" && (award && stage !== "cancelled" ? <PayApplications key={award.id} award={award} projectName={projectName} executed={stage === "executed"} notify={notify}/>
            : <Panel><Empty title={`${pkg.name} isn't awarded yet`} description="Pay applications start from the awarded subcontract: its schedule of values, then each month's G702 and G703."/></Panel>)}
          {tab === "All other exhibits" && (award ? <OtherExhibits key={award.id} award={award} locked={review?.status === "agreed" ? `${award.snapshot.company.name} agreed to this package. Reopen the agreement to change it.` : undefined} save={files => perform(current => setContractFiles(current, award.id, files), review ? "Contract package saved. It goes to the subcontractor with the next round." : "Contract package saved. Regenerate an existing draft to include the latest files.")}/>
            : <Panel><Empty title={`${pkg.name} isn't awarded yet`} description="Exhibit B (the list of documents) and Exhibits C to G are prepared on the trade's award, and go to the subcontractor with the agreement." action={<Button variant="primary" onClick={() => setTab("Subcontract agreement")}>Open Subcontract agreement<ArrowRight size={15}/></Button>}/></Panel>)}

          {tab === "Subcontract agreement" && <>
            {/* After execution: the trade's bid form to the AI memory, and the company's rating (either way the agreement was reached). */}
            {award && pkg && sub?.status === "executed" && <div className="award-after">
              <TeachMemory state={procurement} pkg={pkg} project={{ id: projectId, name: projectName }} notify={notify}/>
              <RateCompanyButton companyId={award.bidderId} company={award.snapshot.company.name} project={{ id: projectId, name: projectName }} trade={pkg.name} notify={notify}/>
            </div>}
            {!award && <Panel title={`Award the ${pkg.name} subcontract`} subtitle={pkg.published ? `${reviewed.length ? `${reviewed.length} compan${reviewed.length === 1 ? "y" : "ies"} from the scope review` : "No scope review recorded yet"} · ${choices.length} invited` : "Publish the bid form first: Exhibit A is drawn up from it."}>
              <div className="award-submit"><div><AwardIcon size={20}/><span><strong>Award subcontract</strong><small>Pick the subcontractor you held the scope review with, enter the amount, and the agreement goes to their portal for review.</small></span></div><Button variant="primary" disabled={!pkg.published || !choices.length} onClick={openAward}>Award subcontract<ArrowRight size={16}/></Button></div>
              {pkg.published && !choices.length && <Empty title="Nobody is invited to this trade" description="Invite companies in Bid packages and hold the scope review in Scope review & buyout." action={<Button onClick={() => navigate("packages")}>Open Bid packages</Button>}/>}
            </Panel>}

            {award && review && <>
              <BallInCourt ball={ballInCourt(award)} side="contractor">
                {review.status === "with-subcontractor" && sub?.status === "draft" && <Button onClick={previewAsSubcontractor}><Eye size={15}/>See it as {award.snapshot.company.name}</Button>}
                {pkg && review.status === "with-subcontractor" && sub?.status === "draft" && <AgreementEmail projectId={projectId} projectName={projectName} pkg={pkg} state={procurement} award={award} stage="review" directory={directory} run={runProcurement} notify={notify} by={actor}/>}
                {pkg && sub?.status === "executed" && <AgreementEmail projectId={projectId} projectName={projectName} pkg={pkg} state={procurement} award={award} stage="executed" directory={directory} run={runProcurement} notify={notify} by={actor}/>}
                {review.status === "agreed" && sub?.status === "draft" && <><Button onClick={() => { setReopenReason(""); setErrors({}); setReopenOpen(true); }}><Undo2 size={15}/>Reopen</Button><Button variant="primary" onClick={executeNow}><FileCheck2 size={15}/>{docusign.ready ? "Execute with DocuSign" : "Execute subcontract"}</Button></>}
                {sub?.status === "executed" && <Button variant="primary" onClick={() => downloadText(`${slug(award.snapshot.packageName)}-executed-subcontract.txt`, sub.executedCopy ?? renderDocumentText(sub.content))}><Download size={15}/>Executed copy</Button>}
              </BallInCourt>
              {review.status === "agreed" && sub?.status === "draft" && missing.length > 0 && <p className="award-package-missing" role="note">Not attached yet: {missing.join(", ")}. Reopen the agreement, add them under All other exhibits and send it back; execution needs the package complete.</p>}
              {review.status === "agreed" && sub?.status === "draft" && <DocusignSetupNote setup={docusign}/>}
              <div className="agr-grid">
                <AgreementThread key={`${award.id}-${review.round}-${review.status}`} comments={review.comments} side="contractor" yourTurn={review.status === "with-contractor" && sub?.status !== "executed"} author={actor} sendLabel={`Send back to ${award.snapshot.company.name}`} onSend={sendBack}
                  waitingNote={sub?.status === "executed" ? "The subcontract is executed." : review.status === "with-subcontractor" ? `With ${award.snapshot.company.name} for review. You'll be told under the bell when it comes back.` : review.status === "agreed" ? `${award.snapshot.company.name} agreed. Execute the subcontract, or reopen it to change something.` : "Out for signature."}/>
                <AgreementLog log={review.log}/>
              </div>
              {sub && <div className="award-document-layout">
                <Panel title={`Subcontract agreement · ${sub.status === "executed" ? "Executed" : sub.status === "draft" ? `Round ${review.round}` : "Out for signature"}`} subtitle={`${sub.template.name} · Exhibit A Rev ${sub.exhibitRevision} · ${usd(sub.amount)} · as sent to ${award.snapshot.company.name}`} action={<Badge tone={sub.status === "executed" ? "green" : "amber"}>{sub.status === "draft" ? review.status.replaceAll("-", " ") : sub.status.replaceAll("-", " ")}</Badge>}>
                  <div className="award-document-actions"><Button onClick={() => downloadText(`${slug(award.snapshot.packageName)}-${sub.status === "executed" ? "executed-subcontract" : `subcontract-round-${review.round}`}.txt`, sub.executedCopy ?? renderDocumentText(sub.content))}><Download size={15}/>Download {sub.status === "executed" ? "executed copy" : "this round"}</Button></div>
                  {review.status === "with-contractor" && <p className="award-package-missing" role="note">Your changes (a new Exhibit A revision, other exhibits, the amount) go into the agreement when you send it back.</p>}
                  {sub.attachments && <div className="contract-file-row"><h3>Attached originals</h3><p><AssetLink asset={sub.attachments.company.form}/></p>{Object.entries(sub.attachments.files).map(([code, asset]) => <p key={code}>Exhibit {code}: <AssetLink asset={asset}/></p>)}</div>}
                  <DocumentPreview company={sub.attachments?.company} content={sub.content} status={sub.status === "executed" ? "EXECUTED" : `ROUND ${review.round}`}/>
                </Panel>
                <aside className="award-document-side">{sub.docusign && <DocusignPanel envelope={sub.docusign} signed={!!sub.subcontractorSignature} checking={checking} ready={docusign.ready} onCheck={() => void checkEnvelope()} onResend={() => { prepareSigners(); setResendOpen(true); }}/>}
                  {review.agreed && <div className="award-agreement"><ShieldCheck size={20}/><div><strong>Agreed by {review.agreed.by}</strong><small>Round {review.agreed.round} · Exhibit A Rev {review.agreed.exhibitRevision} · {stamp(review.agreed.at)}</small></div></div>}
                  {sub.status === "executed" && <div className="award-executed"><CheckCircle2 size={22}/><div><strong>Subcontract executed</strong><small>{stamp(sub.executedAt)} · Final copy is frozen and in the subcontractor&apos;s portal</small></div></div>}
                </aside>
              </div>}
            </>}

            {award && !review && <>
              {award.exhibit.status !== "agreed" ? <Panel><Empty title="Agree Exhibit A first" description="This trade was awarded before reviews moved to the subcontractor's portal: the subcontract incorporates the agreed Exhibit A revision. Resolve comments and record agreement on Exhibit A before generating it." action={<Button onClick={() => setTab("Exhibit A")}>Review Exhibit A<ArrowRight size={15}/></Button>}/></Panel> : !award.subcontract ? <Panel><Empty title="Exhibit A is agreed" description="Generate the complete subcontract using the agreed scope and selected award amount." action={<Button variant="primary" onClick={() => { setContractorName(company.name || "General contractor"); prepareSigners(); setPackageOpen(true); }}>Package subcontract<Send size={15}/></Button>}/></Panel> : <div className="award-document-layout">
                <Panel title="Subcontract agreement" subtitle={`${award.subcontract.template.name} · Exhibit A revision ${award.subcontract.exhibitRevision}`} action={<Badge tone={award.subcontract.status === "executed" ? "green" : "amber"}>{award.subcontract.status.replaceAll("-", " ")}</Badge>}>
                  <div className="award-document-actions">
                    <Button onClick={() => downloadText(`${slug(award.snapshot.packageName)}-${award.subcontract!.status === "executed" ? "executed-" : ""}subcontract.txt`, award.subcontract!.executedCopy ?? renderDocumentText(award.subcontract!.content))}><Download size={15}/>Download {award.subcontract.status === "executed" ? "executed copy" : "draft"}</Button>
                    {award.subcontract.status === "draft" && <><Button onClick={() => { setContractorName(award.subcontract?.contractorName || company.name || "General contractor"); setContractorOpen(true); }}><PenLine size={15}/>Regenerate</Button><Button variant="primary" onClick={() => { if (docusign.ready) { prepareSigners(); setResendOpen(true); } else perform(current => sendSubcontract(current, award.id), "Signature request recorded. No email was sent."); }}><Send size={15}/>{docusign.ready ? "Send with DocuSign" : "Send for signature"}</Button></>}
                    {!award.subcontract.docusign && award.subcontract.status === "signature-pending" && <Button variant="primary" onClick={() => openSignature("subcontractor")}><Signature size={15}/>Record subcontractor signature</Button>}
                    {!award.subcontract.docusign && award.subcontract.status === "subcontractor-signed" && <Button variant="primary" onClick={() => openSignature("contractor")}><Signature size={15}/>Countersign</Button>}
                    {!award.subcontract.docusign && award.subcontract.status === "countersigned" && <Button variant="primary" onClick={() => perform(current => executeSubcontract(current, award.id), "Subcontract executed and final copy frozen.")}><FileCheck2 size={15}/>Execute subcontract</Button>}
                  </div>
                  {award.subcontract.status === "draft" && <DocusignSetupNote setup={docusign}/>}
                  {award.subcontract.attachments && <div className="contract-file-row"><h3>Attached originals</h3><p><AssetLink asset={award.subcontract.attachments.company.form}/></p>{Object.entries(award.subcontract.attachments.files).map(([code, asset]) => <p key={code}>Exhibit {code}: <AssetLink asset={asset}/></p>)}</div>}<DocumentPreview company={award.subcontract.attachments?.company} content={award.subcontract.content} status={award.subcontract.status === "executed" ? "EXECUTED" : "SUBCONTRACT"}/>
                </Panel>
                <aside className="award-document-side">{award.subcontract.docusign && <DocusignPanel envelope={award.subcontract.docusign} signed={!!award.subcontract.subcontractorSignature} checking={checking} ready={docusign.ready} onCheck={() => void checkEnvelope()} onResend={() => { prepareSigners(); setResendOpen(true); }}/>}<Panel title="Signature status"><div className="award-signatures">
                  <div className={award.subcontract.subcontractorSignature ? "signed" : ""}><span><Signature size={18}/></span><div><strong>Subcontractor</strong>{award.subcontract.subcontractorSignature ? <><p>{award.subcontract.subcontractorSignature.name} · {award.subcontract.subcontractorSignature.title || "Title not recorded"}</p><small>{award.subcontract.subcontractorSignature.email} · {stamp(award.subcontract.subcontractorSignature.signedAt)}</small></> : <small>Awaiting signature</small>}</div></div>
                  <div className={award.subcontract.contractorSignature ? "signed" : ""}><span><Signature size={18}/></span><div><strong>General contractor</strong>{award.subcontract.contractorSignature ? <><p>{award.subcontract.contractorSignature.name} · {award.subcontract.contractorSignature.title || "Title not recorded"}</p><small>{award.subcontract.contractorSignature.email} · {stamp(award.subcontract.contractorSignature.signedAt)}</small></> : <small>Signs after the subcontractor</small>}</div></div>
                </div></Panel>{award.subcontract.status === "executed" && <div className="award-executed"><CheckCircle2 size={22}/><div><strong>Subcontract executed</strong><small>{stamp(award.subcontract.executedAt)} · Final copy is frozen</small></div></div>}</aside>
              </div>}
              <Panel title="Recorded contract activity" subtitle="What happened on this contract. DocuSign emails its own signers; nothing else here was emailed." action={state.notifications.some(note => note.awardId === award.id && !note.read) ? <Button onClick={() => { const ids = state.notifications.filter(note => note.awardId === award.id && !note.read).map(note => note.id); perform(current => markAwardNotificationsRead(current, ids), "Contract notifications marked read."); }}>Mark all read</Button> : <Badge tone="green">All read</Badge>}>
                <div className="award-activity">{[...state.notifications].filter(note => note.awardId === award.id).reverse().map(note => <article className={note.read ? "read" : ""} key={note.id}><span><Bell size={16}/></span><div><strong>{note.text}</strong><p>{note.recipientType === "team" ? `Project team · ${note.recipient}` : award.snapshot.company.name}</p><small>{stamp(note.at)}</small></div><Badge tone={note.read ? "neutral" : "blue"}>{note.read ? "Read" : "New"}</Badge></article>)}</div>
                {!state.notifications.some(note => note.awardId === award.id) && <Empty title="No recorded activity yet" description="Sharing Exhibit A or sending the subcontract will create a local notification record."/>}
              </Panel>
            </>}
          </>}
        </>}
      </main>
    </div>

    {awardOpen && pkg && <Modal title={`Award the ${pkg.name} subcontract`} subtitle="Pick the subcontractor and enter the amount. The agreement goes to their portal, and the ball is in their court." onClose={() => setAwardOpen(false)} wide><form onSubmit={event => { event.preventDefault(); makeAward(); }}>
      {!reviewed.length && <p className="agr-choice-note">No scope review is recorded for {pkg.name} yet, so its invited companies are listed. Hold the review in Scope review & buyout to have them here first, with their best and final.</p>}
      <div className="agr-choices" role="radiogroup" aria-label="Subcontractor">{shownChoices.map(choice => {
        const submission = submissions.find(item => item.invitationId === choice.invitationId);
        const shares = bidderCertifications(project.certifications, companyFor(directory, { bidderId: choice.bidderId, snapshot: { packageName: "", packageCode: "", company: { name: choice.company } } }), declaredOn(submissions, submission?.id, submission?.revisions.at(-1)?.number), choice.amount);
        return <label key={choice.invitationId} className={`agr-choice${chosen?.invitationId === choice.invitationId ? " selected" : ""}`}>
          <input type="radio" name="award-choice" checked={chosen?.invitationId === choice.invitationId} onChange={() => pick(choice)}/>
          <span><strong>{choice.company}</strong><small>{[choice.contact, choice.email].filter(Boolean).join(" · ") || "Contact not recorded"}</small><small>{choice.why}</small><CandidateCertifications shares={shares}/></span>
          <span>{choice.reviewed ? <Badge tone="green">Scope reviewed</Badge> : <Badge>Bidder</Badge>}{choice.amount !== null && <b>{usd(choice.amount)}</b>}</span>
        </label>;
      })}</div>
      {reviewed.length > 0 && reviewed.length < choices.length && <Button onClick={() => setAllChoices(value => !value)}>{allChoices ? "Only the scope review" : `Show the trade's other bidders (${choices.length - reviewed.length})`}</Button>}
      <div className="award-form-grid">
        <label className="ui-field"><span>Subcontract amount · USD</span><input required type="number" min="0.01" step="0.01" inputMode="decimal" value={amountText} onChange={event => setAmountText(event.target.value)}/><small>{chosen?.offer && Number(amountText) === chosen.offer.amount ? "Their best and final offer." : "The amount as agreed with them; it is written into Exhibit A and the agreement."}</small></label>
        <label className="ui-field"><span>General contractor legal name</span><input required value={contractorName} onChange={event => setContractorName(event.target.value)}/><small>As the agreement names your company.</small></label>
        <label className="ui-field"><span>Budget line · optional</span><select value={budgetLineId} onChange={event => setBudgetLineId(event.target.value)}><option value="">Do not link a budget line</option>{directLines.map(line => <option value={line.id} key={line.id}>{line.description} · {line.csiCode || "No CSI"}{centered && line.costCenter ? ` · ${line.costCenter}` : ""}</option>)}</select><small>Once executed, the amount is this line&apos;s committed cost on the Budget page. Left unlinked, it goes to the trade&apos;s budget line.</small></label>
      </div>
      {availableAllowances.length > 0 && <div className="award-allowances"><header><strong>Allowances included in the award</strong><small>Excluded allowances cannot be selected.</small></header>{availableAllowances.map(item => <label key={item.id}><input type="checkbox" checked={allowanceIds.includes(item.id)} onChange={event => setAllowanceIds(current => event.target.checked ? [...current, item.id] : current.filter(id => id !== item.id))}/><span><strong>{item.name}</strong><small>{item.source || "No source recorded"}</small></span><b>{usd(item.amount)}</b></label>)}</div>}
      <ErrorSummary errors={errors}/>
      {clarificationsLoading && <p role="status">Loading written clarification answers…</p>}
      {clarificationsError && <div role="alert"><p>{clarificationsError} Reload before awarding so written answers are in Exhibit A.</p><Button onClick={reloadClarifications}>Reload clarifications</Button></div>}
      <div className="award-modal-actions"><Button onClick={() => setAwardOpen(false)}>Cancel</Button><Button type="submit" variant="primary" disabled={!chosen || clarificationsLoading || !!clarificationsError}><Send size={15}/>{chosen ? `Award and send to ${chosen.company}` : "Award and send"}</Button></div>
    </form></Modal>}

    {reopenOpen && award && <Modal title="Reopen the agreement?" subtitle={`${award.snapshot.company.name} agreed to round ${award.review?.round}. Reopening lets you change Exhibit A, the other exhibits or the amount; it then goes to them again as a new round.`} onClose={() => setReopenOpen(false)}><form onSubmit={event => { event.preventDefault(); perform(current => reopenAgreement(current, award.id, reopenReason, actor), "Agreement reopened: make the change, then send it back.", () => setReopenOpen(false)); }}>
      <label className="ui-field"><span>What needs to change</span><textarea required rows={3} value={reopenReason} onChange={event => setReopenReason(event.target.value)} placeholder="They see this in their portal."/></label>
      <ErrorSummary errors={errors}/><div className="award-modal-actions"><Button onClick={() => setReopenOpen(false)}>Keep it agreed</Button><Button type="submit" variant="primary">Reopen</Button></div>
    </form></Modal>}

    {editDocument && award && <Modal title="Create Exhibit A revision" subtitle={`Revision ${award.exhibit.revisions.length + 1} will return the document to draft.`} onClose={() => setEditDocument(null)} wide><form onSubmit={saveRevision}>
      <label className="ui-field"><span>Document title</span><input required value={editDocument.content.title} onChange={event => setEditDocument(current => current ? { ...current, content: { ...current.content, title: event.target.value } } : current)}/></label>
      <div className="award-section-editor">{editDocument.content.sections.map((section, index) => <section key={index}><header><strong>Section {index + 1}</strong><button type="button" aria-label={`Remove section ${index + 1}`} onClick={() => setEditDocument(current => current ? { ...current, content: { ...current.content, sections: current.content.sections.filter((_, itemIndex) => itemIndex !== index) } } : current)}><Trash2 size={14}/></button></header><label className="ui-field"><span>Heading</span><input required value={section.heading} onChange={event => setEditDocument(current => current ? { ...current, content: { ...current.content, sections: current.content.sections.map((item, itemIndex) => itemIndex === index ? { ...item, heading: event.target.value } : item) } } : current)}/></label><label className="ui-field"><span>Lines · one per paragraph</span><textarea rows={5} value={section.lines.join("\n")} onChange={event => setEditDocument(current => current ? { ...current, content: { ...current.content, sections: current.content.sections.map((item, itemIndex) => itemIndex === index ? { ...item, lines: event.target.value.split("\n") } : item) } } : current)}/></label></section>)}</div>
      <Button onClick={() => setEditDocument(current => current ? { ...current, content: { ...current.content, sections: [...current.content.sections, { heading: "", lines: [] }] } } : current)}><Plus size={14}/>Add section</Button>
      <label className="ui-field"><span>Revision note</span><input value={editDocument.note} onChange={event => setEditDocument(current => current ? { ...current, note: event.target.value } : current)} placeholder="What changed in this revision?"/></label>
      <ErrorSummary errors={errors}/><div className="award-modal-actions"><Button onClick={() => setEditDocument(null)}>Cancel</Button><Button type="submit" variant="primary">Create revision</Button></div>
    </form></Modal>}

    {commentMode && award && <Modal title={commentMode === "changes" ? "Request Exhibit A changes" : "Add Exhibit A comment"} subtitle={commentMode === "changes" ? "This records the subcontractor's request and returns the exhibit to changes requested." : `Comment on revision ${latestExhibit(award).number}.`} onClose={() => setCommentMode(null)}><form onSubmit={saveComment}>
      {commentMode === "comment" && <label className="ui-field"><span>Commenting party</span><select value={commentParty} onChange={event => { const party = event.target.value as Party; setCommentParty(party); setCommentAuthor(party === "subcontractor" ? award.snapshot.company.contact : actor); }}><option value="contractor">Contractor</option><option value="subcontractor">Subcontractor</option></select></label>}
      <label className="ui-field"><span>Author</span><input required value={commentAuthor} onChange={event => setCommentAuthor(event.target.value)}/></label>
      <label className="ui-field"><span>{commentMode === "changes" ? "Requested change" : "Comment"}</span><textarea required rows={5} value={commentText} onChange={event => setCommentText(event.target.value)} placeholder="Reference the clause or scope item and record the requested decision."/></label>
      <ErrorSummary errors={errors}/><div className="award-modal-actions"><Button onClick={() => setCommentMode(null)}>Cancel</Button><Button type="submit" variant="primary">{commentMode === "changes" ? "Record change request" : "Add comment"}</Button></div>
    </form></Modal>}

    {agreementOpen && award && <Modal title="Record Exhibit A agreement" subtitle={`Revision ${latestExhibit(award).number} will be locked and used in the subcontract.`} onClose={() => setAgreementOpen(false)}><form onSubmit={event => { event.preventDefault(); perform(current => agreeExhibit(current, award.id, agreementName, agreementParty), "Exhibit A agreement recorded.", () => setAgreementOpen(false)); }}>
      <label className="ui-field"><span>Agreeing party</span><select value={agreementParty} onChange={event => setAgreementParty(event.target.value as Party)}><option value="subcontractor">Subcontractor</option><option value="contractor">Contractor</option></select></label>
      <label className="ui-field"><span>Name</span><input required value={agreementName} onChange={event => setAgreementName(event.target.value)}/></label>
      <ErrorSummary errors={errors}/><div className="award-modal-actions"><Button onClick={() => setAgreementOpen(false)}>Cancel</Button><Button type="submit" variant="primary">Agree revision</Button></div>
    </form></Modal>}

    {packageOpen && award && (() => {
      // Marcel (24 Oct): "click package subcontract … it shows the total amount, this is the Exhibit A, all the other
      // exhibits, subcontract … and then we just click send." One step: generate the subcontract and send it for signature.
      const exhibit = award.exhibit.revisions.find(r => r.number === award.exhibit.agreement?.revisionNumber) ?? award.exhibit.revisions.at(-1);
      const files = award.contractFiles;
      const missing = files ? missingContractFiles(files) : [];
      const template = award.subcontract?.template ?? templateFor(company, "subcontract", DEFAULT_SUBCONTRACT_TEMPLATE);
      const generate = (current: AwardState) => generateSubcontract(current, award.id, contractorName, actor, undefined, undefined, template);
      return <Modal title="Package subcontract" subtitle={`${award.snapshot.company.name} · ${usd(award.amount)}`} wide onClose={() => setPackageOpen(false)}>
        {!files ? <Empty title="Prepare All other exhibits first" description="The package attaches Exhibit B and Exhibits C to G. Prepare them, then come back to send it." action={<Button onClick={() => { setPackageOpen(false); setTab("All other exhibits"); }}>Open All other exhibits<ArrowRight size={15}/></Button>}/> : <form onSubmit={event => { event.preventDefault(); if (docusign.ready) void sendWithDocusign(generate, () => setPackageOpen(false)); else perform(current => sendSubcontract(generate(current), award.id), "Subcontract package sent for signature with Exhibit A and the other exhibits attached. No email was sent.", () => setPackageOpen(false)); }}>
          <ul className="award-package-list">
            {bafoDiffers && contractOpen && <li className="award-package-bafo"><BafoNotice offer={awardBafo} amount={award.amount} open onUse={useBafo}/></li>}
            <li><strong>Subcontract total</strong><span>{usd(award.amount)}{award.bestAndFinal ? " · best and final" : ""}</span></li>
            <li><strong>Exhibit A · Scope of work</strong><span>Revision {exhibit?.number ?? "—"}{award.exhibit.agreement ? ` · agreed by ${award.exhibit.agreement.by}` : ""}</span></li>
            <li><strong>Exhibit B · List of documents</strong><span>{missing.includes("Exhibit B") ? "Not provided" : "Attached"}</span></li>
            {(Object.keys(EXHIBITS) as (keyof typeof EXHIBITS)[]).map(code => <li key={code}><strong>Exhibit {code} · {EXHIBITS[code]}</strong><span>{files.files[code]?.name ?? "Not provided"}</span></li>)}
            <li><strong>Agreement form</strong><span>{files.company.form?.name ?? "Not provided"}</span></li>
          </ul>
          {missing.length > 0 && <p className="award-package-missing" role="note">Not provided yet: {missing.join(", ")}. The subcontract lists them as NOT PROVIDED; add them in All other exhibits first if they belong in this package.</p>}
          <label className="ui-field"><span>General contractor legal name</span><input required value={contractorName} onChange={event => setContractorName(event.target.value)}/></label>
          {docusign.ready ? <SignerFields value={signers} onChange={setSigners}/> : <DocusignSetupNote setup={docusign}/>}
          <ErrorSummary errors={errors}/>
          <div className="award-modal-actions"><Button onClick={() => setPackageOpen(false)}>Cancel</Button><Button disabled={sending} onClick={() => perform(generate, "Subcontract draft generated. Review it, then send it for signature.", () => setPackageOpen(false))}>Generate draft only</Button><Button type="submit" variant="primary" disabled={sending}><Send size={15}/>{sending ? "Sending…" : docusign.ready ? "Send with DocuSign" : "Send package"}</Button></div>
        </form>}
      </Modal>;
    })()}
    {resendOpen && award && <Modal title={award.review ? "Execute with DocuSign" : "Send with DocuSign"} subtitle={`${award.snapshot.packageName} · ${usd(award.amount)}. DocuSign emails the subcontractor first, then the countersigner; it is executed when both have signed.`} onClose={() => setResendOpen(false)}><form onSubmit={event => { event.preventDefault(); void sendWithDocusign(current => current, () => setResendOpen(false)); }}>
      <SignerFields value={signers} onChange={setSigners}/>
      <ErrorSummary errors={errors}/><div className="award-modal-actions"><Button onClick={() => setResendOpen(false)}>Cancel</Button><Button type="submit" variant="primary" disabled={sending}><Send size={15}/>{sending ? "Sending…" : "Send with DocuSign"}</Button></div>
    </form></Modal>}
    {contractorOpen && award && <Modal title={award.subcontract ? "Regenerate subcontract" : "Generate subcontract"} subtitle="The agreed Exhibit A revision and award value will be attached." onClose={() => setContractorOpen(false)}><form onSubmit={event => { event.preventDefault(); if (!award.contractFiles) { setErrors({ subcontract: "Prepare All other exhibits before generating the subcontract." }); setContractorOpen(false); setTab("All other exhibits"); return; } perform(current => generateSubcontract(current, award.id, contractorName, actor, undefined, undefined, award.subcontract?.template ?? templateFor(company, "subcontract", DEFAULT_SUBCONTRACT_TEMPLATE)), "Subcontract draft generated.", () => setContractorOpen(false)); }}>
      <label className="ui-field"><span>General contractor legal name</span><input required value={contractorName} onChange={event => setContractorName(event.target.value)}/></label>
      <div className="award-modal-note"><FileText size={17}/><span>The current template is identified inside the generated document. Review every term before signature.</span></div>
      <ErrorSummary errors={errors}/><div className="award-modal-actions"><Button onClick={() => setContractorOpen(false)}>Cancel</Button><Button type="submit" variant="primary">Generate draft</Button></div>
    </form></Modal>}

    {signatureParty && award && <Modal title={signatureParty === "subcontractor" ? "Record subcontractor signature" : "Countersign subcontract"} subtitle="Typed signature for this browser demo; this is not an e-signature integration." onClose={() => setSignatureParty(null)}><form onSubmit={event => { event.preventDefault(); perform(current => signSubcontract(current, award.id, signatureParty, signer), signatureParty === "subcontractor" ? "Subcontractor signature recorded." : "Contractor countersignature recorded.", () => setSignatureParty(null)); }}>
      <label className="ui-field"><span>Signer name</span><input required value={signer.name} onChange={event => setSigner(current => ({ ...current, name: event.target.value }))}/></label>
      <label className="ui-field"><span>Title</span><input value={signer.title} onChange={event => setSigner(current => ({ ...current, title: event.target.value }))}/></label>
      <label className="ui-field"><span>Email</span><input required type="email" value={signer.email} onChange={event => setSigner(current => ({ ...current, email: event.target.value }))}/></label>
      <ErrorSummary errors={errors}/><div className="award-modal-actions"><Button onClick={() => setSignatureParty(null)}>Cancel</Button><Button type="submit" variant="primary"><Signature size={15}/>Record signature</Button></div>
    </form></Modal>}

    {cancelOpen && award && <Modal title="Cancel this award?" subtitle="The package can be awarded again. Executed subcontracts cannot be cancelled here." onClose={() => setCancelOpen(false)}><form onSubmit={event => { event.preventDefault(); void cancelCurrentAward(); }}>
      {envelope && envelopeLive(envelope.status) && <p className="award-package-missing" role="note">This voids the DocuSign envelope, so nobody can sign it. Its signers are told, with your reason.</p>}
      <label className="ui-field"><span>Reason</span><textarea required rows={4} value={cancelReason} onChange={event => setCancelReason(event.target.value)} placeholder="Record why the award is being cancelled."/></label>
      <ErrorSummary errors={errors}/><div className="award-modal-actions"><Button onClick={() => setCancelOpen(false)}>Keep award</Button><Button type="submit" variant="primary" disabled={sending}>{sending ? "Voiding…" : "Cancel award"}</Button></div>
    </form></Modal>}
  </div>;
}
