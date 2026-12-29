const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { SqliteStore } = require("../src/main/store");
const { createDemoData } = require("../src/main/demo-data");

test("demo data is clean, local, and created only once", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "filebuddy-demo-"));
  const dbPath = path.join(root, "DocHistory.db");
  const demoRoot = path.join(root, "Demo Documents");
  const store = await new SqliteStore(dbPath).open();

  try {
    const first = createDemoData({ store, root: demoRoot });
    const second = createDemoData({ store, root: demoRoot });

    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(first.library.documents.length, 4);
    assert.equal(second.library.documents.length, 4);
    assert.ok(first.library.documents.every((doc) => doc.sourceType === "demo"));
    assert.ok(first.library.documents.every((doc) => doc.physicalPath.startsWith(demoRoot)));
    assert.equal(first.library.categories.length, 4);
    assert.equal(first.library.groups.length, 1);
    assert.equal(first.library.groups[0].name, "智能家居方案");
    assert.equal(first.library.stickyNotes.length, 1);
    assert.ok(fs.existsSync(path.join(demoRoot, "product", "智能家居方案 V1.md")));
    assert.ok(fs.existsSync(path.join(demoRoot, "customer", "客户验收说明.md")));
  } finally {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
