const test = require("node:test");
const assert = require("node:assert/strict");
const { createSearchContext, filterDocuments, sortDocuments } = require("../src/renderer/search-service");

const library = {
  categories: [
    { id: "parent", parentId: null, name: "项目" },
    { id: "child", parentId: "parent", name: "方案" }
  ],
  groups: [{ id: "group-1", name: "智能家居方案" }],
  documents: [
    {
      displayName: "智能家居方案 V1",
      fileName: "智能家居方案 V1.md",
      physicalPath: "E:\\docs\\智能家居方案 V1.md",
      extension: "md",
      versionLabel: "V1",
      status: "normal",
      note: "",
      categoryIds: ["child"],
      tags: ["演示"],
      groupId: "group-1",
      lastOpenedAt: "2026-12-29T00:00:00.000Z",
      fileModifiedAt: "2026-12-28T00:00:00.000Z",
      fileSize: 10
    },
    {
      displayName: "验收说明",
      fileName: "验收说明.docx",
      physicalPath: "E:\\docs\\验收说明.docx",
      extension: "docx",
      versionLabel: "",
      status: "missing",
      note: "",
      categoryIds: ["parent"],
      tags: [],
      groupId: null,
      lastOpenedAt: null,
      fileModifiedAt: "2026-12-29T00:00:00.000Z",
      fileSize: 20
    }
  ]
};

test("search filters keyword, status, and category descendants", () => {
  const context = createSearchContext(library);
  assert.equal(filterDocuments(context, { keyword: "智能家居" }).length, 1);
  assert.equal(filterDocuments(context, { status: "missing" })[0].displayName, "验收说明");
  assert.equal(filterDocuments(context, { categoryId: "parent" }).length, 2);
  assert.equal(filterDocuments(context, { categoryId: "recent" }).length, 1);
  assert.equal(filterDocuments(context, { categoryId: "ungrouped" })[0].displayName, "验收说明");
});

test("search sorting keeps all supported orders deterministic", () => {
  const context = createSearchContext(library);
  const docs = filterDocuments(context, {});
  assert.equal(sortDocuments(docs, "modifiedDesc")[0].displayName, "验收说明");
  assert.equal(sortDocuments(docs, "modifiedAsc")[0].displayName, "智能家居方案 V1");
  assert.equal(sortDocuments(docs, "nameAsc")[0].displayName, "验收说明");
  assert.equal(sortDocuments(docs, "sizeAsc")[0].displayName, "智能家居方案 V1");
});
