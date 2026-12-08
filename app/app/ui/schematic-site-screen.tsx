"use client";

// Site render (Marcel, 4 Dec 2026, item 4: "places the building on Google Maps"): the model the app built from the drawings
// on Google's photorealistic 3D map of the site, moved and turned into place by hand (schematic-site-render), with the
// site's address beside it (site-context). It was a switch on the drawing model; the Exterior model now shows the building
// alone, with its facade.

import { useMemo, useRef } from "react";
import { floorSurfaces } from "../../lib/schematic-floor-details";
import { levelSpaces } from "../../lib/schematic-model";
import { useSchematicModel } from "../../lib/schematic-model-client";
import { reviewSchematicPlacement } from "../../lib/schematic-plan-review";
import type { Project } from "../../lib/projects";
import { SchematicSiteRender } from "./schematic-site-render";
import { SiteContext, type SiteLocationDraft } from "./site-context";
import { Button, Empty, PageHeader, Panel, type ViewProps } from "./shared";
import "./schematic-model.css";

export function SiteRenderStudio({ project, navigate, site }: { project: Project; site: SiteLocationDraft } & Pick<ViewProps, "navigate">) {
  const { model } = useSchematicModel();
  const current = useMemo(() => {
    if (!model) return model;
    const levels = reviewSchematicPlacement(model.levels);
    return levels === model.levels ? model : { ...model, levels };
  }, [model]);
  const floorsByLevel = useMemo(() => new Map(current?.levels.map(level => [level.id, floorSurfaces(level, levelSpaces(level))])), [current]);
  const buildSiteModel = useMemo(() => current?.levels.length ? async () => {
    const { schematicSiteGlb } = await import("./schematic-site-model");
    return schematicSiteGlb(current, floorsByLevel);
  } : undefined, [current, floorsByLevel]);
  const sitePanel = useRef<HTMLDivElement>(null);
  return <div className="sm-studio">
    <PageHeader eyebrow={`${project.name} / Model studio`} title="Site render" description="The building from the drawings on Google's 3D map of its site. Drag it into place and turn it to match the site plan."/>
    {buildSiteModel ? <SchematicSiteRender site={site[0]} projectAddress={project.location} buildModel={buildSiteModel} onSiteAddress={() => {
      sitePanel.current?.scrollIntoView({ block: "start" });
      sitePanel.current?.focus({ preventScroll: true });
    }}/> : <Panel><Empty title="No model from the drawings yet" description="Site render places the model the app builds from the floor plans. Build it on Interior finishes and choose Use this schematic model to save it: a preview that isn't saved isn't shown here." action={<Button variant="primary" onClick={() => navigate("model")}>Open Interior finishes</Button>}/></Panel>}
    <div ref={sitePanel} className="sm-site-panel" tabIndex={-1}><SiteContext project={project} draft={site}/></div>
  </div>;
}
