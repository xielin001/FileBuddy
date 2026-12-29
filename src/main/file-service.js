const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const DEFAULT_EXTENSIONS = [
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "pdf", "txt", "md", "csv"
];

function isLocalDiskPath(filePath) {
  return /^[a-zA-Z]:[\\/]/.test(filePath);
}

function normalizeKey(filePath) {
  return path.resolve(filePath).toLowerCase().replace(/\\/g, "/");
}

function parseVersionLabel(fileName) {
  const stem = path.basename(fileName, path.extname(fileName));
  const patterns = [
    /(?:^|[\s_-])(?:v|ver|version)\s*(\d+(?:\.\d+)?)/i,
    /第\s*(\d+)\s*版/,
    /(\d{4}[-_.]?\d{1,2}[-_.]?\d{1,2})/,
    /(终版|最终版|定稿|修改版|修订版|初稿|草稿)/
  ];
  for (const pattern of patterns) {
    const match = stem.match(pattern);
    if (match) return match[1] || match[0];
  }
  return "";
}

function resolveShortcut(filePath) {
  const script = `$ErrorActionPreference = 'Stop'; $shell = New-Object -ComObject WScript.Shell; $shortcut = $shell.CreateLink(${JSON.stringify(filePath)}); [Console]::Out::Write($shortcut.TargetPath)`;
  const result = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8", windowsHide: true, timeout: 5000 }
  );
  return result.trim();
}

function resolvePathInput(filePath) {
  let resolved = path.resolve(filePath);
  if (path.extname(resolved).toLowerCase() === ".lnk") {
    const target = resolveShortcut(resolved);
    if (target && target !== resolved) resolved = path.resolve(target);
  }
  return resolved;
}

function statDocument(filePath, sourceType = "manual") {
  const resolved = resolvePathInput(filePath);
  if (!isLocalDiskPath(resolved)) {
    const error = new Error("V1 只支持本地磁盘文件");
    error.code = "NON_LOCAL_PATH";
    throw error;
  }

  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    const error = new Error("目标不是普通文件");
    error.code = "NOT_FILE";
    throw error;
  }

  const extension = path.extname(resolved).slice(1).toLowerCase();
  const fileName = path.basename(resolved);
  return {
    path: resolved,
    pathKey: normalizeKey(resolved),
    fileName,
    displayName: path.basename(fileName, path.extname(fileName)),
    extension,
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    status: "normal",
    sourceType,
    versionLabel: parseVersionLabel(fileName)
  };
}

function checkStatus(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return { status: stat.isFile() ? "normal" : "missing", modifiedAt: stat.mtime.toISOString(), size: stat.size };
  } catch {
    return { status: "missing", modifiedAt: null, size: null };
  }
}

function isAllowedExtension(extension, whitelist = DEFAULT_EXTENSIONS) {
  return whitelist.map((item) => item.toLowerCase()).includes(extension.toLowerCase());
}

async function scanFolder(folder, { whitelist = DEFAULT_EXTENSIONS, maxFiles = 20000 } = {}) {
  const results = [];
  const queue = [path.resolve(folder)];
  while (queue.length > 0 && results.length < maxFiles) {
    const current = queue.shift();
    let entries = [];
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const entryPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(entryPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).slice(1).toLowerCase();
      if (!isAllowedExtension(extension, whitelist)) continue;
      try {
        results.push(statDocument(entryPath, "folder"));
      } catch {
        // Skip unreadable files rather than stopping the whole scan.
      }
      if (results.length >= maxFiles) break;
    }
  }
  return results;
}

module.exports = {
  DEFAULT_EXTENSIONS,
  checkStatus,
  isAllowedExtension,
  isLocalDiskPath,
  normalizeKey,
  parseVersionLabel,
  resolvePathInput,
  scanFolder,
  statDocument
};
