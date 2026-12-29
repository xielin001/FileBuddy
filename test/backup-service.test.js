const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { SqliteStore } = require("../src/main/store");
const { backupPathFor, restoreDatabaseBackup } = require("../src/main/backup-service");

test("restore rolls the database back to a managed backup", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "filebuddy-backup-"));
  const dbPath = path.join(root, "DocHistory.db");
  let store = await new SqliteStore(dbPath).open();

  try {
    const imported = store.importDocument({
      info: {
        path: "E:\\documents\\restore.md",
        pathKey: "e:/documents/restore.md",
        fileName: "restore.md",
        displayName: "restore",
        extension: "md",
        size: 10,
        modifiedAt: "2026-12-29T00:00:00.000Z",
        status: "normal",
        sourceType: "manual",
        versionLabel: ""
      },
      categoryIds: ["general"],
      tags: []
    });
    fs.copyFileSync(dbPath, backupPathFor(dbPath, 1));

    store.removeDocument(imported.id);
    assert.equal(store.getLibrary().documents.length, 0);

    const result = await restoreDatabaseBackup({
      dbPath,
      backupPath: backupPathFor(dbPath, 1),
      currentStore: store,
      openStore: async () => {
        store = await new SqliteStore(dbPath).open();
        return store;
      }
    });

    assert.equal(result.library.documents.length, 1);
    assert.equal(result.library.documents[0].id, imported.id);
    assert.equal(store.getLibrary().documents.length, 1);
    assert.ok(fs.existsSync(result.safetyPath));
  } finally {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
