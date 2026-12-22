// The build and the guide read the same editable documents. Neither needs a
// previous build, research checkout or a command to refresh the other file.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";

const order = [
  "upper-left",
  "lower-left",
  "upper-middle",
  "lower-middle",
  "right",
];

// These fields go straight to the browser. Adding a research annotation must
// be an explicit publication decision. Nested evidence stays with its author.
function fields(names) {
  const allowed = new Set(names.trim().split(/\s+/));
  return (object, label) => {
    for (const key of Object.keys(object))
      assert(allowed.has(key), `${label}: unexpected field ${key}`);
  };
}
const catalogFields = fields("meta records");
const metaFields = fields("note");
const recordFields = fields(`
  id box position positionLabel insertAfter insertBefore mergedInto
  compartment compartmentPosition compartmentCount title artist year kind
  confidence spineText photo notes sources familyCapture musicbrainzGroup
  cover coverUrl coverPath coverThumbnail coverNotes back backUrl backPath
  backSourceUrl backNotes label labelUrl labelNotes artworkEdition
  artworkEditions artworkProvenance frontEdition backEdition backArtworkEdition
  labelEdition digitalReleaseDate digitalCopyright spotifyId spotifyEdition
  spotifyAvailabilityNote spotifyProvenance spotifyNotes
`);
const maskFields = fields("version coordinateSpace boxes");
const boxFields = fields(`
  records notes photo sourceSize sourceOrientation sampleYs
  sourcePhoto width height sourcePhotoSha256
`);
const outlineFields = fields(
  "id polygon anchor notes traceConfidence endpointNotes captureReview",
);

function counts(records) {
  const physical = records.filter((row) => !row.mergedInto);
  const count = (predicate) => physical.filter(predicate).length;
  return {
    recordCount: physical.length,
    sourcePositionCount: records.length,
    mergedAliasCount: records.length - physical.length,
    confirmed: count((row) => row.confidence === "confirmed"),
    probable: count((row) => row.confidence === "probable"),
    unknown: count((row) => row.confidence === "unknown"),
    artwork: count((row) => row.cover),
    spotify: count((row) => row.spotifyId),
  };
}

async function checkImages(root, row) {
  // The browser falls back to backUrl when back is null. The guide would
  // count that same sleeve as missing a back.
  if (row.backUrl)
    assert(row.back, `${row.id}: backUrl without a selected back`);
  // Old path spellings survive as evidence, never as alternative selections.
  for (const [key, path] of [
    ["cover", row.coverPath],
    ["back", row.backPath],
    ["back", /^\/?assets\//.test(row.backUrl) && row.backUrl],
  ]) {
    if (path)
      assert.equal(
        row[key],
        path.replace(/^\//, ""),
        `${row.id}: conflicting ${key} paths`,
      );
  }
  for (const key of ["photo", "cover", "back", "label", "coverThumbnail"]) {
    const path = row[key];
    if (key === "coverThumbnail" && path === undefined) continue;
    if (key !== "photo" && path === null) continue;
    const where = `${row.id}: ${key}`;
    assert(
      typeof path === "string" &&
        /^assets\/[\w./-]+$/.test(path) &&
        !path.includes(".."),
      `${where} needs a local file`,
    );
    if (key !== "photo") assert(path.startsWith("assets/covers/"), where);
    const file = await stat(new URL(path, root)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    assert(file?.isFile(), `${where} missing file ${path}`);
  }
}

async function orderedRecords(root, catalog) {
  catalogFields(catalog, "catalog");
  metaFields(catalog.meta, "catalog metadata");
  assert.equal(typeof catalog.meta.note, "string");
  const rows = catalog.records;
  const byId = new Map();
  const positions = new Map(order.map((id) => [id, new Set()]));
  for (const row of rows) {
    const { id, box, position } = row;
    recordFields(row, id);
    assert(
      typeof id === "string" && id && !byId.has(id),
      `Invalid or duplicate ID ${id}`,
    );
    assert(positions.has(box), `${id}: unknown box ${box}`);
    const used = positions.get(box);
    assert(
      Number.isFinite(position) && position > 0 && !used.has(position),
      `${id}: invalid or duplicate position ${position}`,
    );
    assert(
      ["confirmed", "probable", "unknown"].includes(row.confidence),
      `${id}: unknown confidence`,
    );
    used.add(position);
    byId.set(id, row);
    await checkImages(root, row);
  }
  for (const [id, used] of positions) assert(used.size, `Empty box ${id}`);
  for (const row of rows) {
    if (row.mergedInto) {
      const parent = byId.get(row.mergedInto);
      assert(
        parent && !parent.mergedInto && parent.box === row.box,
        `${row.id}: invalid folded edge`,
      );
    }
    if (!Number.isInteger(row.position)) {
      const left = byId.get(row.insertAfter),
        right = byId.get(row.insertBefore);
      assert(
        left?.box === row.box &&
          right?.box === row.box &&
          left.position < row.position &&
          row.position < right.position,
        `${row.id}: invalid insertion`,
      );
    }
  }
  return rows.sort(
    (a, b) =>
      order.indexOf(a.box) - order.indexOf(b.box) || a.position - b.position,
  );
}

const point = (value) =>
  Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
function orderOutlines(box, records, id) {
  const traces = new Map();
  for (const trace of box.records) {
    outlineFields(trace, trace.id);
    assert(!traces.has(trace.id), `Duplicate outline ${trace.id}`);
    assert(
      point(trace.anchor) &&
        Array.isArray(trace.polygon) &&
        trace.polygon.length >= 3 &&
        trace.polygon.every(point),
      `Invalid outline ${trace.id}`,
    );
    traces.set(trace.id, trace);
  }
  box.records = records
    .filter((row) => row.box === id)
    .map((row) => {
      assert(traces.has(row.id), `Missing outline ${row.id}`);
      return traces.get(row.id);
    });
  assert.equal(box.records.length, traces.size, `Unexpected outline in ${id}`);
}

// Both views still use the issued photographs. Check each association, not
// just the set of files. Never renew a signature from the photo on disk.
async function checkPhoto(root, box, calibration, issued) {
  const { id, photo: path, width, height, photoSha256: sha256 } = issued;
  const message = `${id}: photo differs from the issued guide`;
  assert.deepEqual(box.photo, { path, width, height, sha256 }, message);
  assert.equal(calibration.path, path, message);
  assert.equal(calibration.width, width, message);
  assert.equal(calibration.height, height, message);
  if (box.sourceSize)
    assert.deepEqual(box.sourceSize, [width, height], message);
  if (box.sourcePhoto) {
    assert.equal(box.sourcePhoto, path, message);
    assert.equal(box.width, width, message);
    assert.equal(box.height, height, message);
    assert.equal(box.sourcePhotoSha256, sha256, message);
  }
  assert.match(path, /^assets\/boxes\/[\w-]+\.jpg$/);
  const bytes = await readFile(new URL(path, root));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    sha256,
    message,
  );
}

export async function readArchive(publicDirectory) {
  const read = async (name) =>
    JSON.parse(await readFile(new URL(name, publicDirectory), "utf8"));
  const [catalog, masks, photos, guide] = await Promise.all(
    [
      "catalog.json",
      "spine-masks.json",
      "box-photos.json",
      "capture-manifest.json",
    ].map(read),
  );
  const records = await orderedRecords(publicDirectory, catalog);
  maskFields(masks, "spine masks");
  assert.equal(masks.version, 1);
  assert.equal(masks.coordinateSpace, "source-photo");
  const expected = [...order].sort();
  assert.deepEqual(Object.keys(masks.boxes).sort(), expected, "Mask boxes");
  assert.deepEqual(
    Object.keys(photos.boxes).sort(),
    expected,
    "Calibrated boxes",
  );
  assert.deepEqual(
    guide.boxes.map((box) => box.id).sort(),
    expected,
    "Issued boxes",
  );
  // Keep the historical JSON key order of the boxes. Only the rows within
  // each box follow the catalog, including both folded positions.
  for (const issued of guide.boxes) {
    const { id } = issued,
      box = masks.boxes[id];
    boxFields(box, id);
    await checkPhoto(publicDirectory, box, photos.boxes[id], issued);
    orderOutlines(box, records, id);
  }
  return {
    catalog: { meta: { ...counts(records), note: catalog.meta.note }, records },
    masks,
    photos,
  };
}
