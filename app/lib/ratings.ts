// Subcontractor ratings (roadmap: "Ratings for every subcontractor after each job, once the rating criteria are agreed").
// The criteria aren't settled, so they are the company's to edit: four to start, the ones on the old placeholder page,
// each scored 1 to 5 with a weight. Anyone who can change the work rates a company for a project and trade, with a note;
// rating it again for the same job replaces their earlier rating. A company's scorecard averages each criterion over its
// ratings and weighs them into one score. A criterion taken out after ratings used it is retired, not deleted: the old
// scores stay readable but no longer count. Pure; the organization keeps "rating-criteria" (project managers and
// division leaders change them, lib/roles) and "subcontractor-ratings" (everyone who can change the work).

export type RatingCriterion = { id: string; name: string; description: string; weight: number; retired?: boolean };
export type Rating = {
  id: string; companyId: string; company: string; projectId: string; projectName: string; trade: string;
  /** Criterion id to 1-5; a criterion left out wasn't scored. */
  scores: Record<string, number>;
  note: string; by: string; at: string;
};
export type RatingsState = { ratings: Rating[] };
export const EMPTY_RATINGS: RatingsState = { ratings: [] };
export const SCALE = 5;

export const DEFAULT_CRITERIA: RatingCriterion[] = [
  { id: "change-orders", name: "Change-order performance", description: "Prices changes fairly and on time, with backup; few surprises.", weight: 1 },
  { id: "bid-responsiveness", name: "Bid responsiveness", description: "Answers invitations, bids complete and on time, answers questions.", weight: 1 },
  { id: "professionalism", name: "Professionalism", description: "Communication, paperwork and submittals, and how they work with the team.", weight: 1 },
  { id: "on-site", name: "On-site performance", description: "Schedule, manpower, quality, safety and clean-up on site.", weight: 1 },
];

export class RatingError extends Error {}
const fail = (message: string): never => { throw new RatingError(message); };
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
const slug = (name: string) => tidy(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "criterion";
const round1 = (n: number) => Math.round(n * 10) / 10;
/** Each name once, whatever its capitals, as first spelt. */
const once = (names: string[]) => names.filter((name, i) => names.findIndex(n => n.toLowerCase() === name.toLowerCase()) === i);

export const activeCriteria = (criteria: readonly RatingCriterion[]) => criteria.filter(c => !c.retired);

/** Adds a rating, or replaces this person's rating of the company for the same project and trade. */
export function rate(state: RatingsState, criteria: readonly RatingCriterion[], input: { companyId: string; company: string; projectId: string; projectName: string; trade: string; scores: Record<string, number | null | undefined>; note?: string }, by: string, at = new Date().toISOString(), id = crypto.randomUUID()): RatingsState {
  if (!input.companyId || !tidy(input.company)) fail("Choose the subcontractor.");
  const trade = tidy(input.trade) || fail("Say which trade it was for.");
  const projectName = tidy(input.projectName) || fail("Say which project it was for.");
  const who = tidy(by) || fail("Sign in to rate.");
  const scores: Record<string, number> = {};
  for (const c of activeCriteria(criteria)) {
    const score = input.scores[c.id];
    if (score === null || score === undefined) continue;
    if (!Number.isInteger(score) || score < 1 || score > SCALE) fail(`Score ${c.name} from 1 to ${SCALE}.`);
    scores[c.id] = score;
  }
  if (!Object.keys(scores).length) fail("Score at least one criterion.");
  const same = (r: Rating) => r.companyId === input.companyId && r.projectId === input.projectId && r.trade.toLowerCase() === trade.toLowerCase() && r.by === who;
  const earlier = state.ratings.find(same);
  const rating: Rating = { id: earlier?.id ?? id, companyId: input.companyId, company: tidy(input.company), projectId: input.projectId, projectName, trade: earlier?.trade ?? trade, scores, note: tidy(input.note ?? ""), by: who, at };
  return { ratings: earlier ? state.ratings.map(r => r.id === earlier.id ? rating : r) : [...state.ratings, rating] };
}

export function removeRating(state: RatingsState, id: string): RatingsState {
  return { ratings: state.ratings.filter(r => r.id !== id) };
}

/**
 * The criteria as edited: names unique, weights 1 to 3. One taken out that a rating scored is kept, retired; one brought
 * back by name is the same criterion again.
 */
export function saveCriteria(current: readonly RatingCriterion[], edited: { id?: string; name: string; description: string; weight: number }[], state: RatingsState): RatingCriterion[] {
  const clean = edited.map((c, i) => {
    const name = tidy(c.name) || fail(`Name criterion ${i + 1}.`);
    if (!Number.isInteger(c.weight) || c.weight < 1 || c.weight > 3) fail(`${name}: the weight is 1, 2 or 3.`);
    return { ...c, name, description: tidy(c.description) };
  });
  if (!clean.length) fail("Keep at least one criterion.");
  const names = new Set<string>();
  for (const c of clean) { const key = c.name.toLowerCase(); if (names.has(key)) fail(`${c.name} is listed twice.`); names.add(key); }
  const used = new Set(state.ratings.flatMap(r => Object.keys(r.scores)));
  const taken = new Set<string>();
  const next: RatingCriterion[] = clean.map(c => {
    const known = (c.id ? current.find(x => x.id === c.id) : undefined) ?? current.find(x => x.name.toLowerCase() === c.name.toLowerCase());
    let id = known?.id ?? slug(c.name);
    while (!known && (taken.has(id) || current.some(x => x.id === id))) id = `${id}-2`;
    taken.add(id);
    return { id, name: c.name, description: c.description, weight: c.weight };
  });
  const kept = new Set(next.map(c => c.id));
  const retired = current.filter(c => !kept.has(c.id) && used.has(c.id)).map(c => ({ ...c, retired: true }));
  return [...next, ...retired];
}

export type CriterionScore = { criterion: RatingCriterion; average: number | null; count: number };
export type Scorecard = {
  companyId: string; company: string;
  /** Weighted over the active criteria's averages, 1 to 5, one decimal; null until a rating scores one of them. */
  overall: number | null;
  criteria: CriterionScore[];
  ratings: Rating[];
  trades: string[]; projects: string[]; lastAt: string;
};

/** One company's scorecard, from its ratings (newest first). */
export function scorecard(ratings: readonly Rating[], criteria: readonly RatingCriterion[], companyId: string): Scorecard | null {
  const mine = ratings.filter(r => r.companyId === companyId).sort((a, b) => b.at.localeCompare(a.at));
  if (!mine.length) return null;
  const scores = criteria.map((criterion): CriterionScore => {
    const values = mine.map(r => r.scores[criterion.id]).filter((v): v is number => typeof v === "number");
    return { criterion, average: values.length ? round1(values.reduce((n, v) => n + v, 0) / values.length) : null, count: values.length };
  });
  const counted = scores.filter(s => !s.criterion.retired && s.average !== null);
  const weight = counted.reduce((n, s) => n + s.criterion.weight, 0);
  const overall = weight ? round1(counted.reduce((n, s) => n + (s.average ?? 0) * s.criterion.weight, 0) / weight) : null;
  return {
    companyId, company: mine[0].company, overall, criteria: scores, ratings: mine,
    trades: once(mine.map(r => r.trade)), projects: once(mine.map(r => r.projectName)), lastAt: mine[0].at,
  };
}

/** Every rated company's scorecard, best first; companies with no score yet last. */
export function scorecards(ratings: readonly Rating[], criteria: readonly RatingCriterion[]): Scorecard[] {
  const ids = [...new Set(ratings.map(r => r.companyId))];
  return ids.map(id => scorecard(ratings, criteria, id)!).sort((a, b) => (b.overall ?? 0) - (a.overall ?? 0) || b.ratings.length - a.ratings.length || a.company.localeCompare(b.company));
}

/** "4.3 of 5 from 3 ratings", for a company's line in the directory or on a bid. */
export function ratingSummary(card: Scorecard | null): string {
  if (!card || card.overall === null) return "Not rated yet";
  return `${card.overall} of ${SCALE} from ${card.ratings.length} rating${card.ratings.length === 1 ? "" : "s"}`;
}
