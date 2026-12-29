const { app, BrowserWindow, clipboard, dialog, ipcMain, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const { SqliteStore } = require("./store");
const {
  checkStatus,
  scanFolder,
  statDocument
} = require("./file-service");
const { suggestVersionGroups } = require("./version-suggest");
const { createDemoData } = require("./demo-data");
const { exportContent } = require("./export-service");
const { listDatabaseBackups, restoreDatabaseBackup } = require("./backup-service");

app.setName("FileBuddy");
app.setPath("userData", path.join(app.getPath("appData"), "dochistory"));

const DOCUMENT_FILTERS = [
  {
    name: "支持的文档",
    extensions: ["doc", "docx", "xls", "xlsx", "ppt", "pptx", "pdf", "txt", "md", "csv"]
  },
  { name: "所有文件", extensions: ["*"] }
];

let mainWindow = null;
let store = null;

function databasePath() {
  const localAppData = process.env.LOCALAPPDATA || app.getPath("appData");
  return path.join(localAppData, "DocHistory", "DocHistory.db");
}

function requireStore() {
  if (!store) throw new Error("本地数据库尚未初始化");
  return store;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    title: "FileBuddy",
    backgroundColor: "#e8f0e9",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  await mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
}

function safeDialogOptions(options = {}) {
  return {
    ...options,
    properties: Array.isArray(options.properties) ? options.properties : []
  };
}

function registerIpcHandlers() {
  ipcMain.handle("library:load", () => requireStore().getLibrary());
  ipcMain.handle("library:export", async (_event, { format = "json" } = {}) => {
    const normalizedFormat = format === "csv" ? "csv" : "json";
    const library = requireStore().getLibrary();
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await dialog.showSaveDialog(mainWindow, safeDialogOptions({
      title: "导出文档索引",
      defaultPath: `FileBuddy-Index-${stamp}${normalizedFormat === "csv" ? ".csv" : ".json"}`,
      filters: [
        normalizedFormat === "csv"
          ? { name: "CSV 文件", extensions: ["csv"] }
          : { name: "JSON 文件", extensions: ["json"] }
      ]
    }));
    if (result.canceled || !result.filePath) return null;
    const { content } = exportContent(library, normalizedFormat);
    fs.writeFileSync(result.filePath, content, "utf8");
    return {
      path: result.filePath,
      format: normalizedFormat,
      counts: {
        documents: library.documents.length,
        categories: library.categories.length,
        versionGroups: library.groups.length,
        reminders: library.reminders.length,
        stickyNotes: library.stickyNotes.length
      }
    };
  });

  ipcMain.handle("library:list-backups", () => listDatabaseBackups(databasePath()));

  ipcMain.handle("library:restore-backup", async (_event, { backupPath } = {}) => {
    if (!backupPath) throw new Error("请选择要恢复的备份");
    const result = await restoreDatabaseBackup({
      dbPath: databasePath(),
      backupPath,
      currentStore: requireStore(),
      openStore: async () => {
        store = await new SqliteStore(databasePath()).open();
        return store;
      }
    });
    return result;
  });

  ipcMain.handle("onboarding:create-demo", () => {
    const localAppData = process.env.LOCALAPPDATA || app.getPath("appData");
    const demoRoot = path.join(localAppData, "DocHistory", "Demo Documents");
    return createDemoData({ store: requireStore(), root: demoRoot });
  });

  ipcMain.handle("settings:set", (_event, changes) => {
    const current = requireStore();
    for (const [key, value] of Object.entries(changes || {})) {
      current.setSetting(key, value);
    }
    return current.getSettings();
  });

  ipcMain.handle("categories:create", (_event, category) => {
    return requireStore().createCategory(category || {});
  });

  ipcMain.handle("categories:update", (_event, { id, changes }) => {
    requireStore().updateCategory(id, changes || {});
    return requireStore().getLibrary();
  });

  ipcMain.handle("categories:delete", (_event, id) => {
    requireStore().deleteCategory(id);
    return requireStore().getLibrary();
  });

  ipcMain.handle("documents:select-file", async () => {
    const result = await dialog.showOpenDialog(mainWindow, safeDialogOptions({
      title: "选择本地文档",
      filters: DOCUMENT_FILTERS,
      properties: ["openFile", "multiSelections"]
    }));
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle("documents:select-folder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, safeDialogOptions({
      title: "选择要导入的文件夹",
      properties: ["openDirectory"]
    }));
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle("documents:scan-folder", async (_event, { folder, maxFiles } = {}) => {
    const files = await scanFolder(folder, { maxFiles: Number(maxFiles) || 20000 });
    return { folder, files, count: files.length };
  });

  ipcMain.handle("documents:import", (_event, {
    paths = [],
    categoryIds = ["general"],
    tags = [],
    groupId = null,
    sourceType = "manual",
    displayName = "",
    versionLabel = "",
    note = ""
  } = {}) => {
    const imported = [];
    const skipped = [];
    for (const inputPath of paths) {
      try {
        const info = statDocument(inputPath, sourceType);
        const result = requireStore().importDocument({
          info,
          categoryIds,
          tags,
          groupId,
          versionLabel: versionLabel || info.versionLabel
        });
        if (result.created && (displayName || note)) {
          requireStore().updateDocument(result.id, {
            ...(displayName ? { displayName } : {}),
            ...(note ? { note } : {})
          });
        }
        imported.push({ ...result, path: info.path });
      } catch (error) {
        skipped.push({ path: inputPath, reason: error.message });
      }
    }
    return { imported, skipped, library: requireStore().getLibrary() };
  });

  ipcMain.handle("documents:update", (_event, { id, changes }) => {
    requireStore().updateDocument(id, changes || {});
    return requireStore().getLibrary();
  });

  ipcMain.handle("documents:remove", (_event, id) => {
    requireStore().removeDocument(id);
    return requireStore().getLibrary();
  });

  ipcMain.handle("documents:check", (_event, categoryIds = null) => {
    const current = requireStore();
    const library = current.getLibrary();
    let documents = library.documents;
    if (Array.isArray(categoryIds) && categoryIds.length > 0) {
      documents = documents.filter((doc) => doc.categoryIds.some((id) => categoryIds.includes(id)));
    }
    for (const doc of documents) {
      const result = checkStatus(doc.physicalPath);
      current.updateDocumentStatus(doc.id, result.status, result.modifiedAt, result.size);
    }
    return current.getLibrary();
  });

  ipcMain.handle("documents:open", async (_event, id) => {
    const library = requireStore().getLibrary();
    const doc = library.documents.find((item) => item.id === id);
    if (!doc) throw new Error("文档条目不存在");
    const status = checkStatus(doc.physicalPath);
    if (status.status !== "normal") {
      requireStore().updateDocumentStatus(id, status.status, status.modifiedAt, status.size);
      throw new Error("文件缺失，请先重新绑定路径");
    }
    const result = await shell.openPath(doc.physicalPath);
    if (result) throw new Error(result);
    requireStore().markDocumentOpened(id);
    return requireStore().getLibrary();
  });

  ipcMain.handle("documents:reveal", (_event, id) => {
    const library = requireStore().getLibrary();
    const doc = library.documents.find((item) => item.id === id);
    if (!doc) throw new Error("文档条目不存在");
    const revealed = shell.showItemInFolder(doc.physicalPath);
    if (!revealed) throw new Error("无法定位文件，请检查路径");
    return true;
  });

  ipcMain.handle("documents:copy-path", (_event, id) => {
    const library = requireStore().getLibrary();
    const doc = library.documents.find((item) => item.id === id);
    if (!doc) throw new Error("文档条目不存在");
    clipboard.writeText(doc.physicalPath);
    return doc.physicalPath;
  });

  ipcMain.handle("documents:select-rebind", async (_event, id) => {
    const library = requireStore().getLibrary();
    const doc = library.documents.find((item) => item.id === id);
    if (!doc) throw new Error("文档条目不存在");
    const result = await dialog.showOpenDialog(mainWindow, safeDialogOptions({
      title: `重新绑定：${doc.displayName}`,
      defaultPath: path.dirname(doc.physicalPath),
      filters: DOCUMENT_FILTERS,
      properties: ["openFile"]
    }));
    if (result.canceled) return null;
    const info = statDocument(result.filePaths[0], doc.sourceType);
    const existing = requireStore().get(
      "SELECT id FROM documents WHERE physical_path_key = ? AND is_deleted = 0",
      [info.pathKey]
    );
    if (existing && existing.id !== id) {
      throw new Error("目标路径已存在于索引中，请先移除旧条目");
    }
    requireStore().rebindDocument(id, info, doc.physicalPath);
    return requireStore().getLibrary();
  });

  ipcMain.handle("version-groups:suggest", () => {
    return suggestVersionGroups(requireStore().getLibrary().documents);
  });

  ipcMain.handle("version-groups:create", (_event, { name, documentIds, ruleSource }) => {
    const group = requireStore().createVersionGroup(name, documentIds, ruleSource || "manual");
    return { group, library: requireStore().getLibrary() };
  });

  ipcMain.handle("version-groups:update", (_event, { id, changes }) => {
    requireStore().updateVersionGroup(id, changes || {});
    return requireStore().getLibrary();
  });

  ipcMain.handle("version-groups:delete", (_event, id) => {
    requireStore().deleteVersionGroup(id);
    return requireStore().getLibrary();
  });

  ipcMain.handle("reminders:create", (_event, reminder) => {
    return requireStore().createReminder(reminder || {});
  });

  ipcMain.handle("reminders:update", (_event, { id, changes }) => {
    requireStore().updateReminder(id, changes || {});
    return requireStore().getLibrary();
  });

  ipcMain.handle("reminders:complete", (_event, id) => {
    return requireStore().completeReminder(id);
  });

  ipcMain.handle("reminders:delete", (_event, id) => {
    requireStore().deleteReminder(id);
    return requireStore().getLibrary();
  });

  ipcMain.handle("sticky-notes:create", (_event, note) => {
    const created = requireStore().createStickyNote(note || {});
    return { note: created, library: requireStore().getLibrary() };
  });

  ipcMain.handle("sticky-notes:update", (_event, { id, changes }) => {
    requireStore().updateStickyNote(id, changes || {});
    return requireStore().getLibrary();
  });

  ipcMain.handle("sticky-notes:delete", (_event, id) => {
    requireStore().deleteStickyNote(id);
    return requireStore().getLibrary();
  });
}

app.whenReady().then(async () => {
  store = await new SqliteStore(databasePath()).open();
  registerIpcHandlers();
  await createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  if (store) {
    store.save();
    store.close();
    store = null;
  }
});
