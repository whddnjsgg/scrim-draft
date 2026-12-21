const assert = require("node:assert/strict");
const test = require("node:test");
const {
  comparePatchDesc,
  getLatestPatches,
  getPatches,
  parsePatchVersion,
  syncPatchSelection,
} = require("../patch-utils.js");

test("sorts patch versions by numeric segments, including multi-part versions", () => {
  assert.deepEqual(
    ["26.9", "26.24", "27.1", "26.10", "26.24.1"].sort(comparePatchDesc),
    ["27.1", "26.24.1", "26.24", "26.10", "26.9"],
  );
  assert.deepEqual(parsePatchVersion("26.24.1"), [26, 24, 1]);
});

test("excludes invalid patches, trims and deduplicates valid versions", () => {
  assert.deepEqual(getPatches([
    { patchVersion: "26.10" },
    { patch: " 26.10 " },
    { patchVersion: "" },
    { patch: null },
    { patchVersion: "-" },
    { patch: "patch 26.11" },
    { patch: "26..11" },
  ]), ["26.10"]);
});

test("returns all available valid patches when fewer than the requested count exist", () => {
  assert.deepEqual(getLatestPatches(["26.9", "26.10", "26.9", "-", null]), ["26.10", "26.9"]);
});

test("reselects the latest five when a newer patch arrives but preserves manual choices otherwise", () => {
  const initial = syncPatchSelection(
    ["26.24", "26.23", "26.22", "26.21", "26.20", "26.19"],
    new Set(),
    false,
    "",
  );
  assert.deepEqual([...initial.selectedPatches], ["26.24", "26.23", "26.22", "26.21", "26.20"]);

  const manual = syncPatchSelection(
    ["26.24", "26.23", "26.22", "26.21", "26.20", "26.19"],
    new Set(["26.24", "26.19"]),
    true,
    "26.24",
  );
  assert.deepEqual([...manual.selectedPatches], ["26.24", "26.19"]);
  assert.equal(manual.isCustomSelection, true);

  const updated = syncPatchSelection(
    ["26.25", "26.24", "26.23", "26.22", "26.21", "26.20", "26.19"],
    manual.selectedPatches,
    manual.isCustomSelection,
    manual.lastKnownLatestPatch,
  );
  assert.deepEqual([...updated.selectedPatches], ["26.25", "26.24", "26.23", "26.22", "26.21"]);
  assert.equal(updated.isCustomSelection, false);
});

test("does not initialize the latest patch before any valid patch is available", () => {
  const pending = syncPatchSelection([], new Set(["26.24"]), false, "");
  assert.deepEqual([...pending.selectedPatches], ["26.24"]);
  assert.equal(pending.lastKnownLatestPatch, "");
});
