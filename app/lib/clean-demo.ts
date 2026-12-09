// What an AI reading cost, which model read it and the AI test switches are ours, not the people using Structor's
// (Marcel, 6 Dec: "all these $0.07 … when MCN tests them, all this should not show"). It began with the clean site for
// MCN's beta test (lib/screens CLEAN_DEMO); since 9 Dec it is off for the whole site, whatever CLEAN_DEMO says (Danial,
// before Marcel's investor presentation: "make sure the whole website doesn't contain any information like 'this costs
// this much to run with AI'"). Set it to true only on a copy of the site used for testing, never on the live one.

/** Whether AI costs, model names and AI test switches are shown. */
export const AI_DETAILS: boolean = false;
/** Text about what an AI reading cost (" · $0.07"), or "" on the clean site. */
export const costNote = (text: string): string => AI_DETAILS ? text : "";
/** Who read it: the model's name, or "Structor AI" on the clean site (or when the model isn't known). */
export const aiName = (model: string | null | undefined): string => AI_DETAILS && model ? model : "Structor AI";
