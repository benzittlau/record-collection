import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

// Exact inputs to the last two merges, including unpublished tracing notes.
const snapshot = {
  "left.json":
    "d3d0d0c7b34a5219a193ba717c87f5167f6ffd1959607a1646060623e20db568",
  "middle.json":
    "93ac389f1e1b183a0c8712dbd4b4fa9422acf847336c488b54ce819452659e1b",
  "right.json":
    "4a3a3036b845987487c9b9386c9585d30296f84c3170b97095d55cc5db98f930",
  "spine-masks-left.json":
    "a7a5c926243c158951c125709f6096376ef138ec81e0dce5f82e30977a490613",
  "spine-masks-middle.json":
    "fa72f5086d33913ab033cf90e390d75dd878864e7b108a18004e9eaf0709f556",
  "spine-masks-right.json":
    "f6be5d139aad6e9bed1ed6933ba06739c8aac81948a93f720cc04e774b489d1d",
};

test("the pre-migration shards remain historical evidence only", async () => {
  const research = new URL("../research/", import.meta.url);
  const entries = await readdir(research);
  for (const [name, digest] of Object.entries(snapshot)) {
    assert(
      !entries.includes(name),
      `Obsolete research/${name} reappeared. Edit the public catalog or masks instead.`,
    );
    const bytes = await readFile(
      new URL("2026-10-14-shards/" + name, research),
    );
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      digest,
      `Archived ${name} changed`,
    );
  }
});
