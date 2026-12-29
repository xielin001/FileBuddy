const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeStem, suggestVersionGroups } = require("../src/main/version-suggest");

function doc(id, fileName) {
  return {
    id,
    displayName: fileName.replace(/\.[^.]+$/, ""),
    fileName,
    physicalPath: `E:\\documents\\${fileName}`
  };
}

test("version words are removed from normalized stems", () => {
  assert.equal(normalizeStem("智慧园区 合同 V1.docx"), normalizeStem("智慧园区合同终版.docx"));
  assert.notEqual(normalizeStem("智慧园区合同.docx"), normalizeStem("智慧园区报价.docx"));
});

test("same-stem files are suggested as one version group", () => {
  const suggestions = suggestVersionGroups([
    doc("a", "智慧园区建设合同 V1.docx"),
    doc("b", "智慧园区建设合同 V2.docx"),
    doc("c", "智慧园区建设合同 终版.docx")
  ]);

  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].documentIds.length, 3);
  assert.deepEqual(suggestions[0].documentIds, ["a", "b", "c"]);
});

test("different subjects are not merged", () => {
  const suggestions = suggestVersionGroups([
    doc("a", "建设方案 V1.docx"),
    doc("b", "验收方案 V1.docx")
  ]);
  assert.equal(suggestions.length, 0);
});

test("already grouped documents are not suggested again", () => {
  const suggestions = suggestVersionGroups([
    { ...doc("a", "建设方案 V1.docx"), groupId: "grp-existing" },
    doc("b", "建设方案 V2.docx")
  ]);
  assert.equal(suggestions.length, 0);
});
