// The clean site for MCN's beta test (lib/screens CLEAN_DEMO). What an AI reading cost, which model read it and the AI
// test switches are ours, not the tester's (Arslan, 6 Dec: "all these $0.07 … when MCN tests them, all this should not
// show"). With CLEAN_DEMO off, every one of them shows again as before.
import { CLEAN_DEMO } from "./screens";

/** Whether AI costs, model names and AI test switches are shown. */
export const AI_DETAILS = !CLEAN_DEMO;
/** Text about what an AI reading cost (" · $0.07"), or "" on the clean site. */
export const costNote = (text: string): string => AI_DETAILS ? text : "";
/** Who read it: the model's name, or "Structor AI" on the clean site (or when the model isn't known). */
export const aiName = (model: string | null | undefined): string => AI_DETAILS && model ? model : "Structor AI";
