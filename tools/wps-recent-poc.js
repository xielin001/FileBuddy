const fs = require("fs");
const path = require("path");
const { isLocalDiskPath, resolveShortcut } = require("../src/main/file-service");

const SUPPORTED_EXTENSIONS = new Set(["doc", "docx", "xls", "xlsx", "ppt", "pptx", "pdf", "txt", "md", "csv"]);
const TEXT_EXTENSIONS = new Set([".json", ".ini", ".xml", ".cfg", ".conf", ".txt", ".log", ".properties"]);
const MAX_TEXT_FILE_SIZE = 2 * 1024 * 1024;
const MAX_CONFIG_FILES = 500;
const MAX_SHORTCUTS = 100;

function isSupportedDocument(filePath) {
  return SUPPORTED_EXTENSIONS.has(path.extname(filePath).slice(1).toLowerCase());
}

function shouldExclude(filePath) {
  const normalized = filePath.toLowerCase().replaceAll("/", "\\");
  return [
    "\\wpscloud",
    "\\wps cloud",
    "\\cache",
    "\\temp",
    "\\tmp",
    "\\ksolaunch",
    "\\appdata\\local\\temp",
    "\\kingsoft\\office6\\backup"
  ].some((fragment) => normalized.includes(fragment))
    || /(?:^|\\)[~$]/.test(normalized)
    || path.extname(normalized) === ".tmp";
}

function normalizeCandidate(value) {
  const text = String(value || "").trim().replace(/^file:\/\//i, "");
  const withoutExtraSlashes = text.replaceAll("\\\\", "\\");
  try {
    return path.resolve(withoutExtraSlashes);
  } catch {
    return withoutExtraSlashes;
  }
}

function extractPaths(content) {
  const values = new Set();
  const patterns = [
    /[A-Za-z]:\\(?:[^"<>|?\r\n])+/g,
    /file:\/\/\/[A-Za-z]:\/(?:[^"<>|?\r\n])+/gi
  ];
  for (const pattern of patterns) {
    for (const match of content.match(pattern) || []) values.add(normalizeCandidate(match));
  }
  return [...values];
}

function collectTextFiles(root) {
  const files = [];
  const queue = [{ directory: root, depth: 0 }];
  while (queue.length > 0 && files.length < MAX_CONFIG_FILES) {
    const { directory, depth } = queue.shift();
    if (depth > 4) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.toLowerCase() === "cache" || entry.name.toLowerCase() === "temp") continue;
        queue.push({ directory: entryPath, depth: depth + 1 });
      } else if (entry.isFile() && TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        const stat = fs.statSync(entryPath);
        if (stat.size <= MAX_TEXT_FILE_SIZE) files.push(entryPath);
      }
      if (files.length >= MAX_CONFIG_FILES) break;
    }
  }
  return files;
}

function scanTextFiles(roots) {
  const report = {
    filesScanned: 0,
    localCandidates: new Set(),
    excluded: 0
  };
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const filePath of collectTextFiles(root)) {
      let content = "";
      try {
        content = fs.readFileSync(filePath, "utf8");
      } catch {
        continue;
      }
      report.filesScanned += 1;
      for (const candidate of extractPaths(content)) {
        if (!isLocalDiskPath(candidate) || !isSupportedDocument(candidate) || !fs.existsSync(candidate)) {
          report.excluded += 1;
          continue;
        }
        if (shouldExclude(candidate)) {
          report.excluded += 1;
          continue;
        }
        report.localCandidates.add(candidate);
      }
    }
  }
  return report;
}

function scanWindowsRecent(appData) {
  const directory = path.join(appData, "Microsoft", "Windows", "Recent");
  const report = {
    shortcutsResolved: 0,
    localCandidates: new Set(),
    excluded: 0
  };
  if (!fs.existsSync(directory)) return report;

  const shortcuts = fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === ".lnk")
    .map((entry) => path.join(directory, entry.name))
    .map((filePath) => ({ filePath, mtime: fs.statSync(filePath).mtimeMs }))
    .sort((left, right) => right.mtime - left.mtime)
    .slice(0, MAX_SHORTCUTS);

  for (const shortcut of shortcuts) {
    let target = "";
    try {
      target = resolveShortcut(shortcut.filePath);
    } catch {
      report.excluded += 1;
      continue;
    }
    if (!target) {
      report.excluded += 1;
      continue;
    }
    report.shortcutsResolved += 1;
    if (!isLocalDiskPath(target) || !isSupportedDocument(target) || !fs.existsSync(target) || shouldExclude(target)) {
      report.excluded += 1;
      continue;
    }
    report.localCandidates.add(target);
  }
  return report;
}

function main() {
  const showSample = process.argv.includes("--sample");
  const appData = process.env.APPDATA || "";
  const localAppData = process.env.LOCALAPPDATA || "";
  const roots = [
    appData ? path.join(appData, "kingsoft") : "",
    localAppData ? path.join(localAppData, "kingsoft") : "",
    appData ? path.join(appData, "Kingsoft") : "",
    localAppData ? path.join(localAppData, "Kingsoft") : ""
  ].filter(Boolean);

  const config = scanTextFiles(roots);
  const recent = scanWindowsRecent(appData);
  const candidates = [...new Set([...config.localCandidates, ...recent.localCandidates])]
    .sort((left, right) => left.localeCompare(right, "zh-Hans-CN"));

  const result = {
    generatedAt: new Date().toISOString(),
    mode: "read-only POC",
    rootsSearched: roots,
    configFilesScanned: config.filesScanned,
    windowsShortcutsResolved: recent.shortcutsResolved,
    uniqueLocalCandidates: candidates.length,
    excludedCount: config.excluded + recent.excluded,
    conclusion: candidates.length > 0
      ? "本机可解析出候选本地文档，但需要用户确认后再导入。"
      : "本机未解析出可确认的 WPS 最近本地文档，V1 应继续以手工导入为主。",
    candidates: showSample ? candidates.slice(0, 5) : undefined
  };
  console.log(JSON.stringify(result, null, 2));
}

main();
