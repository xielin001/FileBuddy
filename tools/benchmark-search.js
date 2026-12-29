const { createSearchContext, filterDocuments, sortDocuments } = require("../src/renderer/search-service");

const TARGET_DOCUMENT_COUNT = 10000;
const MAX_RESPONSE_MS = 300;

function pad(value, length = 5) {
  return String(value).padStart(length, "0");
}

function buildLibrary() {
  const categories = [];
  for (let index = 0; index < 40; index += 1) {
    categories.push({ id: `cat-${index}`, parentId: index === 0 ? null : `cat-${Math.floor(index / 4)}`, name: `分类${index}` });
  }

  const documents = [];
  for (let index = 0; index < TARGET_DOCUMENT_COUNT; index += 1) {
    const categoryIndex = index % 40;
    documents.push({
      id: `doc-${index}`,
      displayName: `项目文档 ${pad(index)}`,
      fileName: `项目文档-${pad(index)}.docx`,
      physicalPath: `E:\\documents\\category-${categoryIndex}\\项目文档-${pad(index)}.docx`,
      extension: "docx",
      versionLabel: index % 5 === 0 ? "V2" : "",
      status: index % 17 === 0 ? "missing" : "normal",
      note: index % 11 === 0 ? "待确认归档" : "",
      categoryIds: [`cat-${categoryIndex}`],
      tags: index % 3 === 0 ? ["项目", "周报"] : ["项目"],
      groupId: index % 8 === 0 ? `group-${Math.floor(index / 8)}` : null,
      lastOpenedAt: index % 2 === 0 ? "2026-12-28T08:00:00.000Z" : null,
      fileModifiedAt: `2026-12-${String(index % 28 + 1).padStart(2, "0")}T10:00:00.000Z`,
      fileSize: (index % 100) * 1024
    });
  }

  return { categories, documents, groups: [] };
}

function percentile(values, percent) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(percent * sorted.length) - 1)];
}

function runScenario(context, name, options) {
  for (let warmup = 0; warmup < 3; warmup += 1) {
    filterDocuments(context, options);
    sortDocuments(filterDocuments(context, options), "modifiedDesc");
  }
  const samples = [];
  for (let run = 0; run < 12; run += 1) {
    const start = performance.now();
    const filtered = filterDocuments(context, options);
    sortDocuments(filtered, "modifiedDesc");
    samples.push(performance.now() - start);
  }
  return { name, p95: percentile(samples, 0.95), median: percentile(samples, 0.5) };
}

const library = buildLibrary();
const context = createSearchContext(library);
const scenarios = [
  runScenario(context, "全部文档", {}),
  runScenario(context, "关键词：项目", { keyword: "项目" }),
  runScenario(context, "关键词：12345", { keyword: "12345" }),
  runScenario(context, "关键词：待确认归档", { keyword: "待确认归档" }),
  runScenario(context, "分类 + 缺失状态", { categoryId: "cat-1", status: "missing" })
];

console.log(`documents: ${TARGET_DOCUMENT_COUNT}`);
console.log(`target: p95 <= ${MAX_RESPONSE_MS}ms`);
for (const scenario of scenarios) {
  console.log(`${scenario.name}: median ${scenario.median.toFixed(2)}ms, p95 ${scenario.p95.toFixed(2)}ms`);
}

const failed = scenarios.filter((scenario) => scenario.p95 > MAX_RESPONSE_MS);
if (failed.length > 0) {
  console.error(`performance target failed: ${failed.map((scenario) => scenario.name).join(", ")}`);
  process.exitCode = 1;
}
