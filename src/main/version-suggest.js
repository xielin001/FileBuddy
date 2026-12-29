
const path = require("path");

function normalizeStem(fileName) {
  return path.basename(fileName, path.extname(fileName))
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\-_.()（）[\]【】]/g, "")
    .replace(/\b(?:v|ver|version)\s*\d+(?:\.\d+)?\b/gi, "")
    .replace(/第\s*\d+\s*版/g, "")
    .replace(/(?:终版|最终版|定稿|修改版|修订版|初稿|草稿|final|draft)/gi, "")
    .replace(/\d+/g, "");
}

function bigrams(value) {
  const text = value || "";
  if (text.length < 2) return new Set([text]);
  return new Set(Array.from({ length: text.length - 1 }, (_, index) => text.slice(index, index + 2)));
}

function diceSimilarity(left, right) {
  const a = bigrams(left);
  const b = bigrams(right);
  if (a.size === 0 || b.size === 0) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap += 1;
  return (2 * overlap) / (a.size + b.size);
}

function suggestVersionGroups(documents) {
  const candidates = documents.filter((doc) => !doc.groupId);
  const byStem = new Map();
  const ungrouped = [];

  for (const doc of candidates) {
    const stem = normalizeStem(doc.fileName);
    if (!stem) {
      ungrouped.push(doc);
      continue;
    }
    if (!byStem.has(stem)) byStem.set(stem, []);
    byStem.get(stem).push(doc);
  }

  const suggestions = [];
  const grouped = new Set();
  for (const [stem, docs] of byStem) {
    if (docs.length < 2) continue;
    suggestions.push({
      name: docs[0].displayName.replace(/\s*(?:v\s*\d+|终版|最终版|定稿|修改版|修订版|初稿|草稿)\s*$/i, "").trim() || docs[0].displayName,
      documentIds: docs.map((doc) => doc.id),
      reason: "文件主干名去掉版本词后相同"
    });
    docs.forEach((doc) => grouped.add(doc.id));
  }

  const remaining = candidates.filter((doc) => !grouped.has(doc.id));
  const directoryMap = new Map();
  for (const doc of remaining) {
    const directory = normalizeStem(doc.physicalPath.split(/[\\/]/).slice(0, -1).join("/"));
    if (!directoryMap.has(directory)) directoryMap.set(directory, []);
    directoryMap.get(directory).push(doc);
  }

  for (const docs of directoryMap.values()) {
    const used = new Set();
    for (let i = 0; i < docs.length; i += 1) {
      if (used.has(docs[i].id)) continue;
      const currentStem = normalizeStem(docs[i].fileName);
      const related = [docs[i]];
      for (let j = i + 1; j < docs.length; j += 1) {
        if (used.has(docs[j].id)) continue;
        if (diceSimilarity(currentStem, normalizeStem(docs[j].fileName)) >= 0.84) {
          related.push(docs[j]);
          used.add(docs[j].id);
        }
      }
      if (related.length >= 2) {
        used.add(docs[i].id);
        suggestions.push({
          name: related[0].displayName,
          documentIds: related.map((doc) => doc.id),
          reason: "同目录且文件名高度相似"
        });
      }
    }
  }

  return suggestions;
}

module.exports = { diceSimilarity, normalizeStem, suggestVersionGroups };
