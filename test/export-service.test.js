const test = require("node:test");
const assert = require("node:assert/strict");
const { buildLibraryExport, exportContent, libraryToCsv } = require("../src/main/export-service");

const library = {
  categories: [{ id: "cat-1", name: "演示资料" }],
  documents: [{
    id: "doc-1",
    displayName: "方案 \"V1\"",
    physicalPath: "E:\\documents\\方案 V1.md",
    fileName: "方案 V1.md",
    extension: "md",
    fileSize: 128,
    fileModifiedAt: "2026-12-29T03:00:00.000Z",
    status: "normal",
    versionLabel: "V1",
    categoryIds: ["cat-1"],
    tags: ["演示"],
    groupId: "group-1",
    note: "包含,逗号"
  }],
  groups: [{ id: "group-1", name: "方案" }],
  reminders: [],
  stickyNotes: [],
  settings: {}
};

test("library export builds a versioned JSON snapshot", () => {
  const result = buildLibraryExport(library);
  assert.equal(result.format, "filebuddy-index");
  assert.equal(result.version, 1);
  assert.equal(result.counts.documents, 1);
  assert.equal(result.library.documents[0].displayName, "方案 \"V1\"");
});

test("CSV export escapes quotes, commas, and includes a BOM", () => {
  const csv = exportContent(library, "csv").content;
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"方案 ""V1"""'));
  assert.ok(csv.includes('"包含,逗号"'));
  assert.equal(libraryToCsv(library).split("\r\n").length, 2);
});
