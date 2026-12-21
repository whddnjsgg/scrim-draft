(function (root, createPatchVersionUtils) {
  const utilities = createPatchVersionUtils();
  if (typeof module === "object" && module.exports) {
    module.exports = utilities;
  } else {
    root.PatchVersionUtils = utilities;
  }
})(globalThis, function () {
  function parsePatchVersion(value) {
    if (typeof value !== "string") return null;
    const version = value.trim();
    if (!/^\d+(?:\.\d+)*$/.test(version)) return null;
    const segments = version.split(".").map(Number);
    return segments.every(Number.isSafeInteger) ? segments : null;
  }

  function normalizePatchVersion(value) {
    return parsePatchVersion(value) ? value.trim() : "";
  }

  function comparePatchDesc(left, right) {
    const leftSegments = parsePatchVersion(left);
    const rightSegments = parsePatchVersion(right);
    if (!leftSegments || !rightSegments) return 0;
    const segmentCount = Math.max(leftSegments.length, rightSegments.length);
    for (let index = 0; index < segmentCount; index += 1) {
      const difference = (rightSegments[index] || 0) - (leftSegments[index] || 0);
      if (difference) return difference;
    }
    return 0;
  }

  function getPatches(records) {
    const patches = new Set();
    (Array.isArray(records) ? records : []).forEach((record) => {
      const value = typeof record === "string" ? record : record?.patchVersion ?? record?.patch;
      const version = normalizePatchVersion(value);
      if (version) patches.add(version);
    });
    return [...patches].sort(comparePatchDesc);
  }

  function getLatestPatches(records, count = 5) {
    return getPatches(records).slice(0, Math.max(0, Math.floor(count)));
  }

  function syncPatchSelection(records, selectedPatches, isCustomSelection, lastKnownLatestPatch, count = 5) {
    const patches = getPatches(records);
    const latestPatch = patches[0];
    if (!latestPatch) {
      return {
        selectedPatches: new Set(selectedPatches),
        isCustomSelection,
        lastKnownLatestPatch,
      };
    }
    if (latestPatch !== lastKnownLatestPatch) {
      return {
        selectedPatches: new Set(getLatestPatches(patches, count)),
        isCustomSelection: false,
        lastKnownLatestPatch: latestPatch,
      };
    }
    const currentPatches = new Set(patches.filter((patch) => selectedPatches.has(patch)));
    return {
      selectedPatches: isCustomSelection ? currentPatches : new Set(getLatestPatches(patches, count)),
      isCustomSelection,
      lastKnownLatestPatch,
    };
  }

  return {
    parsePatchVersion,
    normalizePatchVersion,
    comparePatchDesc,
    getPatches,
    getLatestPatches,
    syncPatchSelection,
  };
});
