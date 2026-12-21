import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { buildSite } from "./build.mjs";

const hash = (bytes) =>
  createHash("sha256").update(bytes).digest("hex").slice(0, 12);
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "record-build-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = (name) => pathToFileURL(join(root, name) + "/");
  const options = {
    sourceDirectory: directory("src"),
    publicDirectory: directory("public"),
    outputDirectory: directory("dist"),
  };
  await Promise.all([
    mkdir(options.sourceDirectory),
    mkdir(options.publicDirectory),
  ]);
  const write = (folder, file, source) =>
    writeFile(new URL(file, options[folder + "Directory"]), source);
  const read = (file) => readFile(new URL(file, options.outputDirectory));
  const json = (file, value) => write("public", file, JSON.stringify(value));
  await seedArchive(options.publicDirectory, write, json);
  return { root, options, write, read, json };
}

async function seedArchive(directory, write, json) {
  const boxes = [
    "upper-left",
    "lower-left",
    "upper-middle",
    "lower-middle",
    "right",
  ];
  const records = [],
    photos = {},
    traces = {},
    issued = [];
  await mkdir(new URL("assets/boxes/", directory), { recursive: true });
  await write("public", "assets/room.jpg", "room");
  for (const box of boxes) {
    const id = box + "-01";
    const path = "assets/boxes/" + box + ".jpg";
    await write("public", path, box);
    const sha256 = createHash("sha256").update(box).digest("hex");
    photos[box] = { path, width: 40, height: 60 };
    issued.push({
      id: box,
      photo: path,
      photoSha256: sha256,
      width: 40,
      height: 60,
    });
    records.push({
      id,
      box,
      position: 1,
      confidence: "unknown",
      photo: "assets/room.jpg",
      cover: null,
      back: null,
      label: null,
    });
    traces[box] = {
      photo: { ...photos[box], sha256 },
      records: [
        {
          id,
          polygon: [
            [1, 1],
            [8, 1],
            [7, 20],
          ],
          anchor: [7, 20],
        },
      ],
    };
  }
  await json("catalog.json", { meta: { note: "Fixture" }, records });
  await json("spine-masks.json", {
    version: 1,
    coordinateSpace: "source-photo",
    boxes: traces,
  });
  await json("box-photos.json", { boxes: photos });
  await json("capture-manifest.json", { boxes: issued });
}

test("a clean build discovers nested imports, dynamic imports, fetches, styles and PDF links", async (t) => {
  const f = await fixture(t);
  await f.write(
    "source",
    "index.html",
    '<script type="module" src="app.js"></script><link href="styles.css"><a href="guide.pdf">Guide</a>',
  );
  await f.write(
    "source",
    "app.js",
    "import {value} from './model.js'; fetch('example.json'); import('./optional.js');",
  );
  await f.write("source", "model.js", "export {value} from './leaf.js';");
  await f.write("source", "leaf.js", "export const value = 1;");
  await f.write("source", "optional.js", "export const optional = true;");
  await f.write("source", "styles.css", "body {}");
  await f.write("public", "example.json", '{"records":[]}');
  await f.write("public", "guide.pdf", "pdf bytes");
  await buildSite(f.options);
  const originalSource = await readFile(
    new URL("app.js", f.options.sourceDirectory),
    "utf8",
  );
  assert(
    !originalSource.includes("?v="),
    "source stays free of generated fingerprints",
  );
  for (const parent of ["index.html", "app.js", "model.js"]) {
    const source = (await f.read(parent)).toString();
    for (const match of source.matchAll(
      /["'](?:\.\/)?([a-z-]+\.(?:js|css|json|pdf))\?v=([a-f0-9]+)["']/g,
    ))
      assert.equal(
        match[2],
        hash(await f.read(match[1])),
        `${parent} → ${match[1]}`,
      );
  }
  const before = await f.read("index.html");
  await f.write("source", "leaf.js", "export const value = 2;");
  await buildSite(f.options);
  assert.notDeepEqual(
    await f.read("index.html"),
    before,
    "nested edits invalidate the page in one build",
  );
  assert.equal(
    await readFile(new URL("app.js", f.options.sourceDirectory), "utf8"),
    originalSource,
  );
  const rebuilt = await f.read("index.html");
  await buildSite(f.options);
  assert.deepEqual(
    await f.read("index.html"),
    rebuilt,
    "identical inputs produce identical output",
  );
});

test("obsolete generated files disappear while public files and subdirectories are copied intact", async (t) => {
  const f = await fixture(t);
  await f.write("source", "index.html", "<h1>Room</h1>");

  await f.write("public", "assets/cover.jpg", "original photo bytes");
  await buildSite(f.options);
  await writeFile(new URL("stale.js", f.options.outputDirectory), "obsolete");
  await buildSite(f.options);
  await assert.rejects(f.read("stale.js"), { code: "ENOENT" });
  assert.equal(
    (await f.read("assets/cover.jpg")).toString(),
    "original photo bytes",
  );
});

test("missing dependencies, cycles and overlapping inputs fail before replacing output", async (t) => {
  for (const problem of ["missing", "cycle", "overlap"])
    await t.test(problem, async (t) => {
      const f = await fixture(t);
      await f.write("source", "index.html", "valid page");
      await buildSite(f.options);
      if (problem === "missing")
        await f.write("source", "app.js", "import './missing.js';");
      if (problem === "cycle") {
        await f.write("source", "app.js", "import './other.js';");
        await f.write("source", "other.js", "import './app.js';");
      }
      if (problem === "overlap")
        await f.write("public", "index.html", "ambiguous");
      await assert.rejects(
        buildSite(f.options),
        problem === "missing"
          ? /ENOENT/
          : problem === "cycle"
            ? /Circular browser dependency/
            : /overlap/,
      );
      assert.equal((await f.read("index.html")).toString(), "valid page");
    });
});

test("real source builds without modifying source, archive inputs or the frozen guide", async (t) => {
  const f = await fixture(t);
  await cp(new URL("../src/", import.meta.url), f.options.sourceDirectory, {
    recursive: true,
  });
  await cp(new URL("../public/", import.meta.url), f.options.publicDirectory, {
    recursive: true,
  });
  async function inputs() {
    const entries = [];
    for (const directory of [
      f.options.sourceDirectory,
      f.options.publicDirectory,
    ])
      for (const file of await readdir(directory))
        if (file !== "assets")
          entries.push([file, hash(await readFile(new URL(file, directory)))]);
    return entries;
  }
  const before = await inputs();
  await buildSite(f.options);
  assert.deepEqual(await inputs(), before);
  const frozen = await readFile(
    new URL("../research/capture-plans/7ac3efbb41aa.json", import.meta.url),
  );
  assert.deepEqual(await f.read("capture-manifest.json"), frozen);
  for (const file of (await readdir(f.options.sourceDirectory)).filter((file) =>
    /\.(js|html)$/.test(file),
  )) {
    for (const match of (await f.read(file))
      .toString()
      .matchAll(
        /["'](?:\.\/)?([a-z][a-z0-9-]*\.(?:js|css|json|pdf))\?v=([a-f0-9]+)["']/g,
      ))
      assert.equal(
        match[2],
        hash(await f.read(match[1])),
        `${file} → ${match[1]}`,
      );
  }
});

async function archiveFixture(t) {
  const f = await fixture(t);
  await f.write(
    "source",
    "app.js",
    "fetch('catalog.json'); fetch('spine-masks.json');",
  );
  const load = async (name) =>
    JSON.parse(
      await readFile(new URL(name + ".json", f.options.publicDirectory)),
    );
  const catalog = await load("catalog"),
    masks = await load("spine-masks"),
    photos = await load("box-photos");
  const save = async () => {
    await f.json("catalog.json", catalog);
    await f.json("spine-masks.json", masks);
    await f.json("box-photos.json", photos);
  };
  return { ...f, catalog, masks, photos, save };
}

test("a portable build orders both documents and counts physical sleeves without a refresh", async (t) => {
  const f = await archiveFixture(t);
  const first = f.catalog.records[0],
    box = f.masks.boxes[first.box];
  const edge = {
    ...first,
    id: "fold",
    position: 2,
    kind: "sleeve-edge",
    mergedInto: first.id,
  };
  f.catalog.records.unshift(edge);
  box.records.push({ ...structuredClone(box.records[0]), id: edge.id });
  f.catalog.records.reverse();
  box.records.reverse();
  await f.save();
  await buildSite(f.options);
  const app = await f.read("app.js");
  const data = JSON.parse(await f.read("catalog.json"));
  assert.equal(data.meta.recordCount, 5);
  assert.equal(data.meta.unknown, 5);
  assert.equal(data.meta.sourcePositionCount, 6);
  assert.equal(data.meta.mergedAliasCount, 1);
  assert.deepEqual(data.records.slice(0, 2), [first, edge]);
  assert.deepEqual(
    JSON.parse(await f.read("spine-masks.json")).boxes[first.box].records.map(
      (r) => r.id,
    ),
    [first.id, edge.id],
  );

  first.spineText = "A faint imprint";
  first.confidence = "probable";
  box.records[1].polygon[0][0] = 2;
  await f.save();
  await buildSite(f.options);
  const result = JSON.parse(await f.read("catalog.json"));
  assert.equal(result.meta.probable, 1);
  assert.equal(result.records[0].spineText, first.spineText);
  assert.equal(
    JSON.parse(await f.read("spine-masks.json")).boxes[first.box].records[0]
      .polygon[0][0],
    2,
  );
  assert.notDeepEqual(await f.read("app.js"), app);
  for (const file of ["catalog.json", "spine-masks.json"])
    assert(
      (await f.read("app.js")).includes(
        file + "?v=" + hash(await f.read(file)),
      ),
    );
});

test("an invalid edit leaves the last preview intact until correction", async (t) => {
  const f = await archiveFixture(t);
  await buildSite(f.options);
  const before = await f.read("app.js");
  const row = f.catalog.records[0],
    left = f.masks.boxes[row.box],
    lower = f.masks.boxes["lower-left"];
  row.spineText = "pending";
  const reject = async (pattern) => {
    await f.save();
    await assert.rejects(buildSite(f.options), pattern);
    assert.deepEqual(await f.read("app.js"), before);
  };
  const trace = left.records.pop();
  await reject(/Missing outline upper-left-01/);
  left.records.push(trace);
  row.label = "assets/covers/missing.jpg";
  await reject(/upper-left-01: label missing file/);
  row.label = null;
  row.backUrl = "https://example.org/old-scan.jpg";
  await reject(/upper-left-01: backUrl without a selected back/);
  row.back = "assets/covers/selected.jpg";
  row.backUrl = "assets/covers/stale.jpg";
  await reject(/upper-left-01: conflicting back paths/);
  row.back = row.backUrl = null;
  trace.researchMemo = "private";
  await reject(/unexpected field researchMemo/);
  delete trace.researchMemo;
  const swap = () => {
    [left.photo, lower.photo] = [lower.photo, left.photo];
    const photos = f.photos.boxes;
    [photos["upper-left"], photos["lower-left"]] = [
      photos["lower-left"],
      photos["upper-left"],
    ];
  };
  swap();
  await reject(/upper-left: photo differs/);
  swap();
  await f.write("public", left.photo.path, "replaced");
  await reject(/upper-left: photo differs/);
  await f.write("public", left.photo.path, row.box);
  await f.save();
  await buildSite(f.options);
  assert.equal(
    JSON.parse(await f.read("catalog.json")).records[0].spineText,
    "pending",
  );
});

test("intentional guide creation reads unbuilt edits and builds its own result", async (t) => {
  const f = await archiveFixture(t);
  const row = f.catalog.records[0];
  row.spineText = "Hand lettering";
  f.masks.boxes[row.box].records[0].polygon[0][0] = 3;
  f.catalog.records.reverse();
  await f.save();
  await mkdir(join(f.root, "scripts"));
  await mkdir(join(f.root, "research"));
  for (const file of ["archive.mjs", "build.mjs", "build-capture-plan.mjs"])
    await cp(new URL(file, import.meta.url), join(f.root, "scripts", file));
  const result = spawnSync(
    process.execPath,
    [join(f.root, "scripts/build-capture-plan.mjs")],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  const guide = JSON.parse(await f.read("capture-manifest.json"));
  assert.equal(guide.pairs[0].recordId, row.id);
  assert.equal(guide.pairs[0].spineText, row.spineText);
  assert.equal(guide.pairs[0].outlines[0].polygon[0][0], 3);
  assert.equal(guide.summary.unknown, 5);
});

test("output cannot replace either input directory", async (t) => {
  const fixtureFiles = await fixture(t);
  await fixtureFiles.write("source", "index.html", "source remains intact");
  for (const outputDirectory of [
    fixtureFiles.options.sourceDirectory,
    fixtureFiles.options.publicDirectory,
  ]) {
    await assert.rejects(
      buildSite({ ...fixtureFiles.options, outputDirectory }),
      /must not contain/,
    );
  }
  assert.equal(
    await readFile(
      new URL("index.html", fixtureFiles.options.sourceDirectory),
      "utf8",
    ),
    "source remains intact",
  );
});
