"use client";

// Features & roadmap (Danial, 9 Dec 2026, for Marcel's investor presentation): what Structor does today, the measured
// scope accuracy, where other tools stop, what this presentation leaves out, and what ships next. The words are in
// lib/product-features; whether a feature is in the demo comes from the site's own page switches.

import { useState } from "react";
import { ArrowRight, CalendarClock, Check, EyeOff, FlaskConical, Hammer } from "lucide-react";
import { PageHeader } from "./shared";
import { ScreenLink } from "./screen-link";
import {
  ACCURACY_LOOP, ACCURACY_TESTS, EDGES, FEATURE_GROUPS, HELD_BACK_NOTE, PITCH, ROADMAP, STAGE_LABEL, STATUS_LABEL, WRITTEN_LINES,
  featureStatus, roadmapByStage, statusCounts, type Feature, type FeatureStatus, type RoadmapStage,
} from "../../lib/product-features";
import { screenLabel, type Screen } from "../../lib/screens";
import "./features-roadmap.css";

type Filter = "all" | FeatureStatus;

const percent = (found: number, total: number) => Math.round((found / total) * 100);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

const STATUS_ICON: Record<FeatureStatus, typeof Check> = { demo: Check, held: EyeOff, live: Check };
const STAGE_ICON: Record<RoadmapStage, typeof Check> = { testing: FlaskConical, next: Hammer, planned: CalendarClock };
const STAGE_NOTE: Record<RoadmapStage, string> = {
  testing: "Built, and being measured on live jobs.",
  next: "Being built next.",
  planned: "On the roadmap after that.",
};

export function FeaturesRoadmap({ navigate }: { navigate: (screen: Screen) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const counts = statusCounts();
  const total = counts.demo + counts.held + counts.live;
  const filters = ([["all", "All", total], ["demo", STATUS_LABEL.demo, counts.demo], ["held", STATUS_LABEL.held, counts.held], ["live", STATUS_LABEL.live, counts.live]] as const)
    .filter(([id, , count]) => id === "all" || count > 0);
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const show = (feature: Feature) => filter === "all" || featureStatus(feature) === filter;

  return <div className="fr-page">
    <PageHeader eyebrow="STRUCTOR" title="Features & roadmap" description={PITCH}/>

    <nav className="fr-jump" aria-label="On this page">
      <button type="button" onClick={() => jump("fr-accuracy")}>Accuracy, measured</button>
      <button type="button" onClick={() => jump("fr-why")}>Where other tools stop</button>
      <button type="button" onClick={() => jump("fr-today")}>Everything Structor does <span>{total}</span></button>
      <button type="button" onClick={() => jump("fr-next")}>What ships next <span>{ROADMAP.length}</span></button>
    </nav>

    <section className="fr-section" id="fr-accuracy" aria-labelledby="fr-accuracy-title">
      <header className="fr-section-head">
        <h2 id="fr-accuracy-title">Scope accuracy, measured on a real bid</h2>
        <p>Counted by hand, line by line, against the general contractor's own bid forms.</p>
      </header>
      <div className="fr-proof">
        {ACCURACY_TESTS.map(test => <article className="fr-test" key={test.id} aria-labelledby={`fr-test-${test.id}`}>
          <h3 id={`fr-test-${test.id}`}>{test.title}</h3>
          <p className="fr-basis">{test.basis}</p>
          <ul className="fr-bars">
            {test.bars.map(bar => <li key={bar.label} className={bar.ours ? "is-ours" : "is-other"}>
              <div className="fr-bar-label"><span>{bar.label}</span><strong>{percent(bar.found, bar.total)}%</strong></div>
              <div className="fr-bar" aria-hidden="true"><i style={{ width: `${percent(bar.found, bar.total)}%` }}/></div>
              <small>{bar.found} of {bar.total} lines{bar.note ? `; ${bar.note}` : ""}</small>
            </li>)}
          </ul>
          {test.id === "whittier" && <p className="fr-written">For the same three trades the other tool wrote {sum(WRITTEN_LINES.other)} headline items and Structor wrote {sum(WRITTEN_LINES.structor)} scope lines ({WRITTEN_LINES.trades.map((trade, i) => `${trade} ${WRITTEN_LINES.structor[i]} to ${WRITTEN_LINES.other[i]}`).join(", ")}).</p>}
        </article>)}
      </div>
      <div className="fr-loop-wrap">
        <h3 className="fr-sub">How the scopes get more accurate</h3>
        <ol className="fr-loop">
          {ACCURACY_LOOP.map(step => <li key={step.step}><h4>{step.step}</h4><p>{step.detail}</p></li>)}
        </ol>
      </div>
    </section>

    <section className="fr-section" id="fr-why" aria-labelledby="fr-why-title">
      <header className="fr-section-head">
        <h2 id="fr-why-title">Where other tools stop</h2>
        <p>Takeoff tools, bid platforms and AI scope writers each cover a part of preconstruction. Structor covers it end to end.</p>
      </header>
      <div className="fr-edges-wrap">
        <table className="fr-edges">
          <thead><tr><th scope="col">What matters</th><th scope="col">Other tools</th><th scope="col">Structor</th></tr></thead>
          <tbody>{EDGES.map(edge => <tr key={edge.capability}>
            <th scope="row">{edge.capability}</th>
            <td data-label="Other tools">{edge.others}</td>
            <td data-label="Structor" className="fr-ours">{edge.structor}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>

    <section className="fr-section" id="fr-today" aria-labelledby="fr-today-title">
      <header className="fr-section-head fr-today-head">
        <div className="fr-today-text">
          <h2 id="fr-today-title">Everything Structor does today</h2>
          {counts.held > 0 && <p>{HELD_BACK_NOTE}</p>}
        </div>
        {filters.length > 2 && <div className="fr-filter" role="group" aria-label="Show features">
          {filters.map(([id, label, count]) => <button type="button" key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} <span>{count}</span></button>)}
        </div>}
      </header>
      <div className="fr-groups" key={filter}>
        {FEATURE_GROUPS.map(group => ({ group, shown: group.features.filter(show) })).filter(g => g.shown.length).map(({ group, shown }) =>
          <section className="fr-group" key={group.id} aria-labelledby={`fr-group-${group.id}`}>
            <header><h3 id={`fr-group-${group.id}`}>{group.title}</h3>{group.summary && <p>{group.summary}</p>}</header>
            <ul>{shown.map((feature, i) => <FeatureRow key={feature.name} feature={feature} navigate={navigate}
              link={!shown.slice(0, i).some(earlier => earlier.screen === feature.screen)}/>)}</ul>
          </section>)}
      </div>
    </section>

    <section className="fr-section" id="fr-next" aria-labelledby="fr-next-title">
      <header className="fr-section-head">
        <h2 id="fr-next-title">What ships next</h2>
        <p>Drawn from the feature list of the general contractor Structor is built with, and from what its estimators asked for on live bids.</p>
      </header>
      <div className="fr-board">
        {roadmapByStage().map(({ stage, items }) => {
          const Icon = STAGE_ICON[stage];
          return <section className={`fr-stage is-${stage}`} key={stage} aria-labelledby={`fr-stage-${stage}`}>
            <header><h3 id={`fr-stage-${stage}`}><Icon size={15} aria-hidden="true"/>{STAGE_LABEL[stage]} <span>{items.length}</span></h3><p>{STAGE_NOTE[stage]}</p></header>
            <ul>{items.map(item => <li key={item.name}><span className="fr-theme">{item.theme}</span><h4>{item.name}</h4><p>{item.detail}</p></li>)}</ul>
          </section>;
        })}
      </div>
    </section>
  </div>;
}

/** A feature with its status; `link`: it carries the Open link to its page (the group's first feature on that page). */
function FeatureRow({ feature, navigate, link }: { feature: Feature; navigate: (screen: Screen) => void; link: boolean }) {
  const status = featureStatus(feature), Icon = STATUS_ICON[status];
  const open = link && status !== "held" ? feature.screen : undefined;
  return <li className="fr-feature">
    <div className="fr-feature-text"><h4>{feature.name}</h4><p>{feature.detail}</p></div>
    <div className="fr-feature-meta">
      <span className={`fr-status is-${status}`}><Icon size={13} aria-hidden="true"/>{STATUS_LABEL[status]}</span>
      {open && <ScreenLink screen={open} className="fr-open" onOpen={() => navigate(open)}>Open {screenLabel(open)}<ArrowRight size={13} aria-hidden="true"/></ScreenLink>}
    </div>
  </li>;
}
