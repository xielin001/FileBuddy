const fs = require("fs");
const path = require("path");
const { SqliteStore } = require("./store");

const BACKUP_COUNT = 7;

function backupPathFor(dbPath, index) {
  return `${dbPath}.bak.${String(index).padStart(2, "0")}`;
}

function listDatabaseBackups(dbPath) {
  const backups = [];
  for (let index = 1; index <= BACKUP_COUNT; index += 1) {
    const filePath = backupPathFor(dbPath, index);
    if (!fs.existsSync(filePath)) continue;
    const stat = fs.statSync(filePath);
    backups.push({
      index,
      path: filePath,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString()
    });
  }
  return backups;
}

function assertManagedBackup(dbPath, backupPath) {
  const expected = new Set(
    Array.from({ length: BACKUP_COUNT }, (_, index) =>
      path.resolve(backupPathFor(dbPath, index + 1))
    )
  );
  if (!expected.has(path.resolve(backupPath))) {
    throw new Error("只能恢复 FileBuddy 自动创建的备份文件");
  }
}

async function restoreDatabaseBackup({ dbPath, backupPath, currentStore, openStore }) {
  assertManagedBackup(dbPath, backupPath);
  const candidatePath = `${dbPath}.restore-check.tmp`;
  const safetyPath = `${dbPath}.pre-restore`;
  fs.rmSync(candidatePath, { force: true });
  fs.copyFileSync(backupPath, candidatePath);

  const candidate = await new SqliteStore(candidatePath).open();
  try {
    candidate.getLibrary();
  } finally {
    candidate.close();
  }

  fs.rmSync(safetyPath, { force: true });
  currentStore.close();
  fs.renameSync(dbPath, safetyPath);

  try {
    fs.renameSync(candidatePath, dbPath);
    const restored = await openStore();
    return { library: restored.getLibrary(), safetyPath };
  } catch (error) {
    fs.rmSync(dbPath, { force: true });
    fs.renameSync(safetyPath, dbPath);
    await openStore();
    throw error;
  }
}

module.exports = {
  backupPathFor,
  listDatabaseBackups,
  restoreDatabaseBackup
};
