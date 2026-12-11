"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, ArrowRight, BrainCircuit, Rocket, BadgeCheck, ArrowUpRight, Bell, BookOpen, BookOpenText, Box, Building2, CalendarDays, Check, CheckCheck, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, ClipboardList, Clock3, Command, FileCheck2, FileStack, FileText, FolderOpen, Gauge, GitCompareArrows, HardHat, Layers3, LayoutDashboard, Lightbulb, ListChecks, LogOut, MapPin, MessageSquare, Plus, Ruler, Search, Settings2, ShieldCheck, Sparkles, Star, TrendingUp, Upload, UserCheck, Users, Wallet, X, Trash2 } from "lucide-react";
import BidLevelingPage from "./leveling-workspace";
import { IntelligenceView } from "./ui/intelligence";
import { ActivityInbox } from "./ui/activity-inbox";
import { AiRunCard } from "./ui/ai-run-card";
import { UploadBanner } from "./ui/upload-banner";
import { CommercialView } from "./ui/commercial";
import { BuyoutView } from "./ui/buyout-ui";
import { ComplianceView } from "./ui/compliance-ui";
import { AssumptionsView } from "./ui/assumptions-ui";
import { WorkloadView } from "./ui/workload-ui";
import { MemoryView } from "./ui/memory-ui";
import { RatingsView } from "./ui/ratings-ui";
import { IfcModelView } from "./ui/ifc-model";
import { UnitCostsView } from "./ui/unit-costs";
import { ContractCompareView } from "./ui/contract-compare";
import { ContractsTabs } from "./ui/award-ui";
import { UserManual } from "./ui/user-manual";
import { ProjectForm, ProjectInformation } from "./ui/project-record";
import { TurnoverView } from "./ui/todo-ui";
import { RfpRequirementsView, RfpAutoReader } from "./ui/rfp-requirements";
import { SheetTitleReader } from "./ui/sheet-title-reader";
import { SidebarNavigation } from "./ui/sidebar-navigation";
import { SidebarToggle } from "./ui/sidebar-controls";
import { WorkspacePage } from "./ui/workspace-page";
import { Badge, Button, Empty, Modal, PageHeader, Panel, SearchBox, Tabs, usd, type Screen } from "./ui/shared";
import { DEFAULT_SCREEN, resolveScreen, screenGroup, screenLabel, searchScreens, shownScreen } from "../lib/screens";
import { PROJECT_TABS, demoProject, filterProjects, loadProjects, sampleProjectRecords, saveProjects, squareFeetLabel, type Project } from "../lib/projects";
import { SAMPLE_PROJECT_ID, selectProject, useActiveProject } from "../lib/project-scope";
import { useSampleRefresh } from "../lib/use-sample-refresh";
import { noteProjectsSaved, onSharedProjects, useSharedSync } from "../lib/shared-sync";
import { canDeleteProject } from "../lib/project-delete";
import { DeleteProjectModal } from "./ui/delete-project";
import { pageHold, type PageHold } from "../lib/stay-on-page";
import { SharedStatus } from "./ui/shared-status";
import { CompanyForms } from "./ui/company-forms";
import { SampleDataSettings, SampleRefreshBanner } from "./ui/sample-data-settings";
import { ArchitectView } from "./ui/architect-view";
import { PageVoiceFeedback } from "./ui/voice-feedback";
import { modelViewForScreen } from "../lib/model";
import { DEFAULT_QUANTITY_FILTERS, type ModelInspection, type ModelQuantityFilters } from "./ui/model-quantity-rows";
import "./ui/product.css";
import { OrbGreeting } from "./ui/orb-greeting";
import { QuickFindAskResult } from "./ui/ask-entry-points";
import { ThemeToggle } from "./ui/theme-toggle";
import "./ui/new-look.css";
import "./ui/structor-dark.css";
import { GroupNav, MainHome, ProjectHome } from "./ui/main-ui";
import { FeaturesRoadmap } from "./ui/features-roadmap";
import { ScreenLink } from "./ui/screen-link";
import dynamic from "next/dynamic";
import { CURRENT_USER, loadMe, REFUSED, useMe } from "../lib/current-user";
import { canDeleteProject as roleDeletes, initials } from "../lib/roles";
import { TeamAccounts } from "./ui/team-accounts";
const ModelStudio = dynamic(() => import("./ui/model-studio"), { ssr: false, loading: () => <div className="ui-empty">Opening model studio…</div> });

// Nav structure and project data now live in lib/. This map is the UI half: icon name -> component.
const ICONS: Record<string, typeof Box> = { Rocket, BrainCircuit, BadgeCheck, LayoutDashboard, Box, FolderOpen, Building2, FileStack, ListChecks, Ruler, Layers3, ShieldCheck, FileText, BookOpenText, GitCompareArrows, Users, Gauge, Wallet, ClipboardList, FileCheck2, CalendarDays, MessageSquare, ClipboardCheck, HardHat, Settings2, Lightbulb, Star, UserCheck };
function NavIcon({name,size,id}:{name:string;size:number;id?:Screen}){const iconName=id==="specifications"?"BookOpenText":id==="value-engineering"?"Lightbulb":id==="ratings"?"Star":id==="prequalification"?"UserCheck":id==="model"?"Layers3":id==="model-mep"?"Ruler":id==="model-structural"?"Building2":id==="model-exterior"?"Box":name;const Icon=ICONS[iconName]??Box;return <Icon size={size}/>;}

function BuildingModel({small=false}:{small?:boolean}) { return <div className={`model-stage ${small?"small":""}`} aria-label="Illustrative 3D building model" role="img"><div className="model-orbit"><div className="model-ground"><div className="model-grid"/><div className="model-walkway"/><div className="model-building main"><i className="roof"/><i className="front"/><i className="side"/><i className="window-line"/></div><div className="model-building wing"><i className="roof"/><i className="front"/><i className="side"/></div><div className="model-building tower"><i className="roof"/><i className="front"/><i className="side"/></div><div className="model-tree t1"/><div className="model-tree t2"/><div className="model-tree t3"/><div className="model-tree t4"/><div className="model-outline"/></div></div><span className="model-caption"><span/>CONCEPT MODEL <span className="model-coordinate">38.917° N / 77.068° W</span></span></div>; }

export default function StructorApp(){
 const [requested,setScreen]=useState<Screen>(DEFAULT_SCREEN); const [menuOpen,setMenuOpen]=useState(false); const [searchOpen,setSearchOpen]=useState(false); const [search,setSearch]=useState(""); const [helpOpen,setHelpOpen]=useState(false); const [notifications,setNotifications]=useState(false); const [toast,setToast]=useState(""); const [projects,setProjects]=useState<Project[]>(sampleProjectRecords); const activeId=useActiveProject(); const sample=activeId===SAMPLE_PROJECT_ID; const screen=shownScreen(requested,sample); const sampleRefresh=useSampleRefresh(); const [newProject,setNewProject]=useState(false); const [ready,setReady]=useState(false); const [reduced,setReduced]=useState(false); const scrollRef=useRef<HTMLDivElement>(null);
 const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
 // The workspace rail shows each tool's name on wide screens; a person can fold it to icons, remembered in this browser (portal review, Fix 5).
 const [railFolded, setRailFolded] = useState(false);
 useEffect(()=>{try{setRailFolded(localStorage.getItem("structor-rail-folded")==="1");}catch{/* storage unavailable: names shown */}},[]);
 const foldRail = useCallback((folded:boolean)=>{setRailFolded(folded);try{localStorage.setItem("structor-rail-folded",folded?"1":"0");}catch{/* not remembered */}},[]);
 const [modelInspection,setModelInspection]=useState<ModelInspection|null>(null);
 const [quantityFilters,setQuantityFilters]=useState<ModelQuantityFilters>(DEFAULT_QUANTITY_FILTERS);
 useEffect(()=>{setModelInspection(null);setQuantityFilters(DEFAULT_QUANTITY_FILTERS);},[activeId]);
 const project=projects.find(p=>p.id===activeId)||projects[0];
 const modelView=modelViewForScreen(screen);
 const projectOpen=["project","subcontractor","architect"].includes(screenGroup(screen)?.scope??"global");
 const notify=useCallback((message:string)=>setToast(message),[]);
 // Who is signed in (lib/roles): their name on every change, their initials in the top bar, and why a change their role
 // can't make wasn't made (lib/current-user).
 const me=useMe();
 useEffect(()=>{void loadMe();},[]);
 useEffect(()=>{const refused=(event:Event)=>notify((event as CustomEvent<string>).detail);window.addEventListener(REFUSED,refused);return()=>window.removeEventListener(REFUSED,refused);},[notify]);
 // AI work running on this page stops if it is left (lib/stay-on-page, Marcel 7 Dec): moving away asks first.
 const shownRef=useRef(screen); shownRef.current=screen;
 const [leaving,setLeaving]=useState<{to:Screen;hold:PageHold}|null>(null);
 const leaveTo=useRef<string|null>(null);
 const navigate = useCallback((next: Screen, leave = false) => {
   const hold = leave ? null : pageHold();
   if (hold && next !== shownRef.current) { setLeaving({ to: next, hold }); return; }
   leaveTo.current = leave ? next : null;
   const fromSidebar = document.getElementById("workspace-navigation")?.contains(document.activeElement);
   setScreen(next);
   setModelInspection(null);
   setMenuOpen(false);
   setSidebarCollapsed(true);
   setSearchOpen(false);
   window.location.hash = next;
   scrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
   if (fromSidebar) scrollRef.current?.focus({ preventScroll: true });
 }, []);
 useEffect(()=>{const sync=()=>{const value=location.hash.slice(1);const next=resolveScreen(value);const hold=leaveTo.current===value?(leaveTo.current=null):pageHold();if(next&&hold&&next!==shownRef.current){history.replaceState(null,"",`#${shownRef.current}`);setLeaving({to:next,hold});return;}if(next){setScreen(next);if(value!==next)history.replaceState(null,"",`#${next}`);}};sync();window.addEventListener("hashchange",sync);const saved=loadProjects();if(saved)setProjects(saved);setReady(true);return()=>window.removeEventListener("hashchange",sync);},[]);
 // A screen this project doesn't offer (Ratings until it's built; the traced MEP, structural and exterior models off Project 1) opens its fallback, link and hash included.
 useEffect(()=>{if(requested!==screen){setScreen(screen);history.replaceState(null,"",`#${screen}`);}},[requested,screen]);
 useEffect(()=>{if(ready){saveProjects(projects);noteProjectsSaved(projects);}},[projects,ready]);
 useSharedSync(activeId);
 useEffect(()=>onSharedProjects(()=>{const saved=loadProjects();if(saved)setProjects(saved);}),[]);
 useEffect(()=>{if(!toast)return;const id=setTimeout(()=>setToast(""),4500);return()=>clearTimeout(id);},[toast]);
 useEffect(()=>{const handler=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();setSearchOpen(v=>!v);}};window.addEventListener("keydown",handler);return()=>window.removeEventListener("keydown",handler);},[]);
 const [newProjectBusy,setNewProjectBusy]=useState(false);
 // Deleting a project (19 Nov): asked first, the word "delete" typed (app/ui/delete-project, lib/project-delete).
 const [deleting,setDeleting]=useState<Project|null>(null);
 function projectDeleted(p:Project){setDeleting(null);setProjects(v=>v.filter(i=>i.id!==p.id));if(activeId===p.id){const next=projects.find(i=>i.id!==p.id);if(next)selectProject(next.id);}navigate("projects");notify(`${p.name} was deleted for everyone on the team.`);}
 const props={navigate,notify,projectName:project.name};
 function inspectModel(target:ModelInspection){navigate("model");setModelInspection(target);}
 function createProject(p:Project,uploading=0){setProjects(v=>[...v,p]);selectProject(p.id);setNewProject(false);navigate("turnover");notify(uploading?`Project created. ${uploading===1?"Your file is":`${uploading} files are`} uploading in the background; keep working and we'll tell you when it's done.`:"Project created. Start with your drawings or project manual.");}
 return <div className={`product-app new-look nav-v2 ${projectOpen?"on-project":"on-global"} ${reduced?"motion-off":""}${sidebarCollapsed?" sidebar-collapsed":""}${railFolded?" rail-folded":""}${screen==="projects"?" on-projects":""}`}>
  {!projectOpen&&<div className="mu-rail-slot"><GroupNav variant="rail" screen={screen} navigate={navigate} icon={NavIcon} projectName={project.name} sample={sample} railFolded={railFolded} onRailFold={foldRail}/></div>}
  <button type="button" className={`mobile-scrim${menuOpen?" is-open":""}`} inert={!menuOpen} aria-label="Close navigation" onClick={()=>setMenuOpen(false)}/>
  <aside id="workspace-navigation" className={`product-sidebar ${menuOpen?"is-open":""}`}>
   <button className="product-brand" onClick={()=>navigate(projectOpen?"turnover":"projects")} aria-label={projectOpen?"Preconstruction to-do":"All projects"}><span className="product-logomark"><i/><i/><i/></span><span>structor<span className="brand-dot">.</span></span><Badge>AI</Badge></button>
   <div className="workspace-picker"><span className="workspace-icon">S</span><div><strong>Synix workspace</strong><small>Preconstruction team</small></div><ChevronDown size={14}/></div>
   <SidebarNavigation screen={screen} projectOpen={projectOpen} sample={sample} navigate={navigate} icon={NavIcon}/>
   <div className="sidebar-footer"><button onClick={()=>navigate("settings")} className={screen==="settings"?"active":""}><Settings2 size={17}/>Settings</button><button onClick={()=>setHelpOpen(true)}><CircleHelp size={17}/>Help & glossary<ArrowUpRight size={14}/></button><div className="sidebar-user"><span className="user-avatar">{initials(me?.kind==="account"?me.name:CURRENT_USER)}</span><div><strong>{me?.kind==="account"?me.name:CURRENT_USER}</strong><small>{me?.kind==="account"?me.roleName:"Team password"}</small></div><span className="online-dot"/><button className="sidebar-signout" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={15}/></button></div></div>
  </aside>
  <div className="product-main">
    <header className="product-topbar"><div className="topbar-left"><SidebarToggle expanded={!sidebarCollapsed} onToggle={() => setSidebarCollapsed(value => !value)}/><SidebarToggle mobile expanded={menuOpen} onToggle={() => setMenuOpen(value => !value)}/><button className="mu-topbar-brand" onClick={()=>navigate("projects")} aria-label="All projects"><span className="product-logomark"><i/><i/><i/></span><span>structor<span className="brand-dot">.</span></span></button>{projectOpen?<GroupNav variant="pills" screen={screen} navigate={navigate} icon={NavIcon} projectName={project.name} sample={sample}/>:<><span className="breadcrumb-home">{screenGroup(screen)?.label??"WORKSPACE"}</span><ChevronRight size={14}/><strong>{screenLabel(screen)}</strong></>}</div><div className="topbar-right"><ScreenLink screen="features" className="mu-pill sm mu-features-btn" aria-current={screen==="features"?"page":undefined} onOpen={()=>navigate("features")}><Rocket size={14} aria-hidden="true"/><span>Features & roadmap</span></ScreenLink><SharedStatus/><button className="top-search" aria-label="Search workspace" onClick={()=>setSearchOpen(true)}><Search size={16}/><span>Quick find</span><kbd>⌘ K</kbd></button><ThemeToggle reduced={reduced}/><button className="ui-icon-btn notification-btn top-tip" aria-label="Open notifications" data-tip="Notifications" onClick={()=>setNotifications(v=>!v)}><Bell size={18}/><i/></button><button className="top-avatar top-tip" onClick={()=>navigate("settings")} aria-label="Open profile" data-tip={me?.kind==="account"?`${me.name} · ${me.roleName}`:"Your profile and settings"}>{initials(me?.kind==="account"?me.name:CURRENT_USER)}</button><span className="mu-launcher-slot" aria-hidden="true"/></div></header>
   {notifications&&<ActivityInbox project={project} onOpen={s=>{setNotifications(false);navigate(s);}}/>}
   <div className="product-content" ref={scrollRef} role="main" tabIndex={-1}>
    <WorkspacePage key={screen} screen={screen}>
      {activeId===SAMPLE_PROJECT_ID&&<SampleRefreshBanner refresh={sampleRefresh}/>}
     {screen==="turnover"&&<><ProjectHome key={`home-${project.id}`} project={project} navigate={navigate} notify={notify}/><TurnoverView key={project.id} {...props} project={project} onSave={p=>{setProjects(v=>v.map(i=>i.id===p.id?p:i));notify("Reviewed project information saved.");}}/></>}
     {modelView&&<ModelStudio project={project} view={modelView} projectId={project.id} projectName={project.name} navigate={navigate} notify={notify} inspection={modelView==="interior"?modelInspection:null}/>}
     {/* Main page = design A (design/main-ui/projects). Opening a project lands on its home (design B2, the to-do screen). */}
     {screen==="projects"&&<MainHome projects={projects} active={projects.find(p=>p.id===activeId)??null} navigate={navigate} canDelete={canDeleteProject} onNew={()=>setNewProject(true)} onDemo={()=>{const p=demoProject();setProjects(v=>[...v,p]);selectProject(p.id);navigate("documents");notify(`${p.name} created with made-up details. Upload a drawing set and a project manual under Bid documents.`);}} onOpen={p=>{selectProject(p.id);navigate("turnover");}} onDelete={p=>{if(roleDeletes(me?.role??"team"))setDeleting(p);else notify("A project is deleted by a project manager or a division leader.");}}/>}
     {screen==="architect"&&<ArchitectView {...props}/>}
     {screen==="contract-compare"&&<><ContractsTabs screen={screen} navigate={navigate}/><ContractCompareView key={project.id} {...props} project={project}/></>}
     {screen==="information"&&<ProjectInformation project={project} cover={<BuildingModel/>} onSave={p=>{setProjects(v=>v.map(i=>i.id===p.id?p:i));notify("Project information saved.");}} onDelete={canDeleteProject(project)&&roleDeletes(me?.role??"team")?()=>setDeleting(project):undefined} navigate={navigate}/>}
      {['documents','scopes','drawing-flip','takeoffs','specs','checks','drawings','specifications','revisions'].includes(screen)&&<IntelligenceView key={project.id} {...props} project={project} screen={screen} quantityFilters={quantityFilters} onQuantityFilters={setQuantityFilters} onInspectModel={inspectModel}/>}
     {['packages','bidders','prequalification','portal','budget','allowances','value-engineering','contracts','exhibits','schedule'].includes(screen)&&<CommercialView {...props} screen={screen} project={project}/>}
     {screen==="ratings"&&<RatingsView {...props} projects={projects}/>}
     {screen==="ifc-model"&&<IfcModelView key={project.id} {...props} project={project}/>}
     {screen==="buyout"&&<BuyoutView key={project.id} {...props}/>}
     {screen==="compliance"&&<ComplianceView key={project.id} {...props} project={project}/>}
     {screen==="assumptions"&&<AssumptionsView key={project.id} {...props} project={project}/>}
     {screen==="workload"&&<WorkloadView {...props} projects={projects}/>}
     {screen==="memory"&&<MemoryView {...props} projects={projects}/>}
     {screen==="rfp-requirements"&&<RfpRequirementsView key={project.id} {...props} project={project}/>}
     {screen==="leveling"&&<><PageHeader eyebrow="BID & AWARD" title="Bid leveling" description="A complete scope. A comparable price. A confident decision." actions={<Button onClick={()=>navigate("budget")}><Wallet size={16}/>Budget summary<ArrowRight size={16}/></Button>}/><BidLevelingPage key={project.id} projectName={project.name} squareFeet={project.squareFeet}/></>}
     {screen==="unit-costs"&&<UnitCostsView key={project.id} {...props} project={project}/>}
     {screen==="features"&&<FeaturesRoadmap navigate={navigate}/>}
     {screen==="settings"&&<WorkspaceSettings notify={notify} reduced={reduced} setReduced={setReduced} navigate={navigate} sampleRefresh={sampleRefresh}/>}
    </WorkspacePage>
    <footer className="product-footer"><span><span className="footer-dot"/>STRUCTOR WORKSPACE</span><span>From first drawing to final award.</span><button onClick={()=>setHelpOpen(true)}>Learn the terminology <ArrowUpRight size={12}/></button></footer>
   </div>
  </div>
  {toast&&<div className="product-toast" role="status"><CheckCheck size={18}/><span>{toast}</span><button onClick={()=>setToast("")} aria-label="Dismiss notification"><X size={16}/></button></div>}
   {searchOpen&&<Modal title="Find your next step" subtitle="Find a screen or ask about this project." onClose={()=>setSearchOpen(false)}><SearchBox value={search} onChange={setSearch} placeholder="Search or ask Structor…"/><div className="command-list"><QuickFindAskResult query={search} onChoose={()=>setSearchOpen(false)}/>{searchScreens(search,sample).map(s=><button key={s.id} onClick={()=>navigate(s.id)}><NavIcon id={s.id} name={s.icon} size={19}/>{s.label}<ArrowRight size={15}/></button>)}</div></Modal>}
  {leaving&&<Modal title={leaving.hold.unsaved?"Leave without saving?":"Stay on this page?"} subtitle={leaving.hold.unsaved?`${leaving.hold.what[0].toUpperCase()}${leaving.hold.what.slice(1)} isn't saved yet.`:`Structor AI is still working here: ${leaving.hold.what}.`} onClose={()=>setLeaving(null)}><p className="stay-on-page-ask">{leaving.hold.unsaved?`Moving to another page now loses ${leaving.hold.what}. Save it first to keep it.`:`Moving to another page now stops ${leaving.hold.what}. You can start it again when you come back.`}</p><div className="proc-form-actions"><Button onClick={()=>{const to=leaving.to;setLeaving(null);navigate(to,true);}}>{leaving.hold.unsaved?"Leave without saving":"Leave and stop it"}</Button><Button variant="primary" onClick={()=>setLeaving(null)}>Stay on this page</Button></div></Modal>}
  {deleting&&<DeleteProjectModal project={deleting} by={CURRENT_USER} onClose={()=>setDeleting(null)} onDeleted={projectDeleted}/>}<div className="work-status"><UploadBanner onOpenFiles={id => { if (id && id !== activeId) selectProject(id); navigate("documents"); }}/><AiRunCard projectId={activeId}/><RfpAutoReader projectId={activeId}/><SheetTitleReader projectId={activeId}/></div><OrbGreeting screen={screen} reduced={reduced}/>
  <UserManual open={helpOpen} onOpen={()=>setHelpOpen(true)} onClose={()=>setHelpOpen(false)} currentScreen={screen} onNavigate={id=>{const next=resolveScreen(id);if(next&&next!==screen)navigate(next);}}/>
  <PageVoiceFeedback page={{screen,projectId:projectOpen?project.id:null,projectName:projectOpen?project.name:null}} notify={notify} onOpenPage={message=>{if(message.projectId){if(!projects.some(p=>p.id===message.projectId)){notify(`The message is for ${message.projectName}. That project is not saved in this browser.`);return false;}selectProject(message.projectId);}navigate(message.screen);return true;}}/>
   {newProject&&<Modal title="A new project starts here" subtitle="Set up the workspace, then add your RFP and project documents." wide onClose={()=>{if(!newProjectBusy)setNewProject(false);}}><ProjectForm onBusyChange={setNewProjectBusy} onCancel={()=>setNewProject(false)} onSave={createProject}/></Modal>}
 </div>;
}

// The All projects screen is MainHome in ./ui/main-ui (design A).

/** Ends this browser's sign-in (lib/demo-password) and shows the sign-in page. */
async function signOut() {
  await fetch("/api/login", { method: "DELETE" }).catch(() => {});
  window.location.replace("/login");
}

function WorkspaceSettings({notify,reduced,setReduced,navigate,sampleRefresh}:{notify:(m:string)=>void;reduced:boolean;setReduced:(v:boolean)=>void;navigate:(s:Screen)=>void;sampleRefresh:ReturnType<typeof useSampleRefresh>}){const[tab,setTab]=useState("Company forms");const[connection,setConnection]=useState("");return <><PageHeader eyebrow="YOUR WORKSPACE" title="Make room for great work." description="Company forms, connections, and display settings in one place."/><Tabs tabs={["Company forms","People & roles","Connections","Appearance","Sample data"]} value={tab} onChange={setTab}/>{tab==="Company forms"&&<CompanyForms notify={notify}/>} {tab==="People & roles"&&<TeamAccounts notify={notify}/>}{tab==="Connections"&&<div className="connection-grid">{[["G","Gmail","Read-only proposal inbox and attachments.","Available with setup"],["M","Microsoft Outlook","Proposal correspondence and attachments.","Planned"],["BC","BuildingConnected","Trade partner and proposal connection.","Planned"],["D","Google Drive / OneDrive","Shared project documents and revisions.","Planned"]].map(([icon,title,desc,state])=><Panel key={title}><div className="connection-card"><span className="connection-logo">{icon}</span><Badge tone={state==="Planned"?"neutral":"green"}>{state}</Badge><h3>{title}</h3><p>{desc}</p><Button onClick={()=>setConnection(title)}>View connection<ArrowUpRight size={15}/></Button></div></Panel>)}</div>}{tab==="Appearance"&&<Panel title="Designed for focus" subtitle="Architectural depth with readable working surfaces"><div className="appearance-body"><div className="theme-preview"><div/><div><span/><span/><span/></div></div><div><Badge tone="orange">STRUCTOR LIGHT</Badge><h3>Clarity, with a little dimension.</h3><p>A deep navy navigation, warm canvas, and purposeful orange highlights.</p><label className="motion-toggle"><input type="checkbox" checked={reduced} onChange={e=>setReduced(e.target.checked)}/>Reduce animation</label><small>Lasts until you reload the page. Your system’s reduced-motion preference is always respected.</small></div></div></Panel>}{tab==="Sample data"&&<SampleDataSettings refresh={sampleRefresh}/>} {connection&&<Modal title={connection} onClose={()=>setConnection("")}><div className="connection-detail"><span className="connection-logo">{connection[0]}</span><h3>{connection==="Gmail"?"Your proposal inbox, connected":"A connected workflow"}</h3><p>{connection==="Gmail"?"The existing Gmail connector can list proposal emails and download attachments after account setup. Open Bid leveling and choose Proposal inbox to use it.":"This connection is represented in the interface. Service setup is part of a future implementation."}</p><Button variant="primary" onClick={()=>{setConnection("");navigate(connection==="Gmail"?"leveling":"documents");}}>{connection==="Gmail"?"Open bid workspace":"Open documents"}<ArrowRight size={16}/></Button></div></Modal>}</>;}
