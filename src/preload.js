const { contextBridge, ipcRenderer, webUtils } = require("electron");

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload);

contextBridge.exposeInMainWorld("docHistory", {
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || "";
    } catch {
      return "";
    }
  },
  loadLibrary: () => ipcRenderer.invoke("library:load"),
  exportLibrary: (payload) => invoke("library:export", payload),
  listBackups: () => ipcRenderer.invoke("library:list-backups"),
  restoreBackup: (payload) => invoke("library:restore-backup", payload),
  createDemoData: () => invoke("onboarding:create-demo"),
  setSettings: (changes) => invoke("settings:set", changes),
  createCategory: (category) => invoke("categories:create", category),
  updateCategory: ({ id, changes }) => invoke("categories:update", { id, changes }),
  deleteCategory: (id) => invoke("categories:delete", id),
  selectFile: () => ipcRenderer.invoke("documents:select-file"),
  selectFolder: () => ipcRenderer.invoke("documents:select-folder"),
  scanFolder: (payload) => invoke("documents:scan-folder", payload),
  importDocuments: (payload) => invoke("documents:import", payload),
  updateDocument: ({ id, changes }) => invoke("documents:update", { id, changes }),
  removeDocument: (id) => invoke("documents:remove", id),
  checkDocuments: (categoryIds) => ipcRenderer.invoke("documents:check", categoryIds),
  openDocument: (id) => ipcRenderer.invoke("documents:open", id),
  revealDocument: (id) => ipcRenderer.invoke("documents:reveal", id),
  copyDocumentPath: (id) => ipcRenderer.invoke("documents:copy-path", id),
  selectRebind: (id) => ipcRenderer.invoke("documents:select-rebind", id),
  suggestVersionGroups: () => ipcRenderer.invoke("version-groups:suggest"),
  createVersionGroup: (payload) => invoke("version-groups:create", payload),
  updateVersionGroup: ({ id, changes }) => invoke("version-groups:update", { id, changes }),
  deleteVersionGroup: (id) => invoke("version-groups:delete", id),
  createReminder: (reminder) => invoke("reminders:create", reminder),
  updateReminder: ({ id, changes }) => invoke("reminders:update", { id, changes }),
  completeReminder: (id) => invoke("reminders:complete", id),
  deleteReminder: (id) => invoke("reminders:delete", id),
  createStickyNote: (note) => invoke("sticky-notes:create", note),
  updateStickyNote: ({ id, changes }) => invoke("sticky-notes:update", { id, changes }),
  deleteStickyNote: (id) => invoke("sticky-notes:delete", id)
});
