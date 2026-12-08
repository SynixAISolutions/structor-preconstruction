import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const { holdPage, pageHeldBy, pageHold } = await import("../lib/stay-on-page.ts");

// Marcel, 7 Dec: AI work that stops when its page is left holds the page while it runs, so leaving asks first.
assert.equal(pageHeldBy(), null, "Nothing running: any page can be left");
const build = holdPage("the 3D model build");
assert.equal(pageHeldBy(), "the 3D model build");
const search = holdPage("the search of the drawings");
assert.equal(pageHeldBy(), "the 3D model build", "The earliest work still running is named");
build();
assert.equal(pageHeldBy(), "the search of the drawings", "Once the build is done, the search still holds the page");
build();
assert.equal(pageHeldBy(), "the search of the drawings", "Letting go twice changes nothing");
search();
assert.equal(pageHeldBy(), null, "All done: the page can be left again");
const blank = holdPage("  ");
assert.equal(pageHeldBy(), "the AI reading", "Work with no name still holds the page, under a general one");
blank();
assert.equal(pageHeldBy(), null);
// Marcel, 7 Dec: a 3D model built but not saved is lost on leaving, so leaving asks too, in its own words.
const unsaved = holdPage("the 3D model you built", true);
assert.deepEqual(pageHold(), { what: "the 3D model you built", unsaved: true });
assert.equal(pageHeldBy(), "the 3D model you built");
unsaved();
assert.equal(pageHold(), null);
console.log("Stay on this page checked: held while AI work runs on the page, named, and let go once it ends.");
