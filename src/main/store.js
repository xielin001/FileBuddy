const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const initSqlJs = require("sql.js");

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES categories(id),
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#4f8074',
  icon TEXT NOT NULL DEFAULT 'folder',
  sort_order INTEGER NOT NULL DEFAULT 1000,
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  physical_path TEXT NOT NULL,
  physical_path_key TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL DEFAULT 'manual',
  source_uri TEXT DEFAULT '',
  file_name TEXT NOT NULL,
  extension TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  file_modified_at TEXT,
  last_opened_at TEXT,
  version_label TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'normal',
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS document_categories (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, category_id)
);

CREATE TABLE IF NOT EXISTS document_tags (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (document_id, tag)
);

CREATE TABLE IF NOT EXISTS version_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rule_source TEXT NOT NULL DEFAULT 'manual',
  manual_confirmed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS version_group_items (
  group_id TEXT NOT NULL REFERENCES version_groups(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, document_id)
);

CREATE TABLE IF NOT EXISTS document_path_history (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  old_path TEXT NOT NULL,
  new_path TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'rebind'
);

CREATE TABLE IF NOT EXISTS import_runs (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  total_count INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  due_date TEXT DEFAULT '',
  repeat_days TEXT DEFAULT '',
  completed INTEGER NOT NULL DEFAULT 0,
  target_type TEXT,
  target_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sticky_notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  drawing_json TEXT NOT NULL DEFAULT '[]',
  color TEXT NOT NULL DEFAULT '#fff0a6',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

function nowIso() {
  return new Date().toISOString();
}

function reminderDueDate(value) {
  if (!value) return null;
  const raw = String(value);
  return new Date(raw.length === 10 ? `${raw}T00:00:00` : raw);
}

function parseDrawingJson(value) {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(String(value || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function backupPathFor(dbPath, index) {
  return `${dbPath}.bak.${String(index).padStart(2, "0")}`;
}

class SqliteStore {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
  }

  async open() {
    const SQL = await initSqlJs({
      locateFile: (file) => require.resolve(`sql.js/dist/${file}`)
    });

    if (fs.existsSync(this.dbPath)) {
      this.db = new SQL.Database(fs.readFileSync(this.dbPath));
    } else {
      this.db = new SQL.Database();
    }

    this.db.exec(SCHEMA);
    this.ensureReminderRepeatDaysColumn();
    this.seedDefaults();
    this.rotateBackups();
    this.save();
    return this;
  }

  close() {
    if (this.db) this.db.close();
    this.db = null;
  }

  exec(sql) {
    this.db.exec(sql);
  }

  all(sql, params = []) {
    const statement = this.db.prepare(sql);
    try {
      statement.bind(params);
      const rows = [];
      while (statement.step()) rows.push(statement.getAsObject());
      return rows;
    } finally {
      statement.free();
    }
  }

  get(sql, params = []) {
    return this.all(sql, params)[0] || null;
  }

  run(sql, params = []) {
    const statement = this.db.prepare(sql);
    try {
      statement.bind(params);
      statement.step();
      return this.db.getRowsModified();
    } finally {
      statement.free();
    }
  }

  transaction(work) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    const tempPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tempPath, Buffer.from(this.db.export()));
    fs.renameSync(tempPath, this.dbPath);
  }

  ensureReminderRepeatDaysColumn() {
    const columns = this.all("PRAGMA table_info(reminders)");
    if (!columns.some((column) => column.name === "repeat_days")) {
      this.run("ALTER TABLE reminders ADD COLUMN repeat_days TEXT NOT NULL DEFAULT ''");
    }
  }

  normalizeRepeatDays(days) {
    const values = Array.isArray(days) ? days : String(days || "").split(",");
    const unique = new Set();
    for (const value of values) {
      const text = String(value).trim();
      if (!text) continue;
      const day = Number(text);
      if (Number.isInteger(day) && day >= 0 && day <= 6) unique.add(day);
    }
    return [...unique].sort((left, right) => left - right);
  }

  seedDefaults() {
    const defaults = [
      ["general", "未分类", "#4f8074", "inbox", 900]
    ];
    for (const [id, name, color, icon, sortOrder] of defaults) {
      this.run(
        `INSERT OR IGNORE INTO categories
         (id, name, color, icon, sort_order, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '', ?, ?)`,
        [id, name, color, icon, sortOrder, nowIso(), nowIso()]
      );
    }

    const settingDefaults = {
      theme: "light",
      viewMode: "classic",
      fontSize: "medium",
      openWith: "system",
      autoGroupSuggestions: "true",
      startupStatusCheck: "true",
      lastCategoryId: "all"
    };
    for (const [key, value] of Object.entries(settingDefaults)) {
      this.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", [key, value]);
    }
  }

  rotateBackups() {
    if (!fs.existsSync(this.dbPath)) return;
    const stamp = new Date();
    stamp.setHours(0, 0, 0, 0);
    const mtime = fs.statSync(this.dbPath).mtime;
    if (mtime >= stamp) return;

    for (let index = 6; index >= 1; index -= 1) {
      const source = backupPathFor(this.dbPath, index);
      const target = backupPathFor(this.dbPath, index + 1);
      if (fs.existsSync(source)) fs.copyFileSync(source, target);
    }
    fs.copyFileSync(this.dbPath, backupPathFor(this.dbPath, 1));
  }

  getSettings() {
    return Object.fromEntries(this.all("SELECT key, value FROM settings").map((row) => [row.key, row.value]));
  }

  setSetting(key, value) {
    this.run(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [key, String(value)]
    );
    this.save();
  }

  getLibrary() {
    const categories = this.all(
      `SELECT id, parent_id AS parentId, name, color, icon, sort_order AS sortOrder, note
       FROM categories WHERE is_deleted = 0 ORDER BY sort_order, name`
    );
    const groups = this.all(
      `SELECT id, name, rule_source AS ruleSource, manual_confirmed AS manualConfirmed
       FROM version_groups ORDER BY name`
    );
    const documents = this.all(
      `SELECT id, display_name AS displayName, physical_path AS physicalPath,
              source_type AS sourceType, file_name AS fileName, extension,
              file_size AS fileSize, file_modified_at AS fileModifiedAt,
              last_opened_at AS lastOpenedAt, version_label AS versionLabel,
              status, note
       FROM documents WHERE is_deleted = 0 ORDER BY display_name`
    );

    const categoryRows = this.all(
      `SELECT document_id AS documentId, category_id AS categoryId
       FROM document_categories dc
       JOIN documents d ON d.id = dc.document_id
       WHERE d.is_deleted = 0`
    );
    const tagRows = this.all(
      `SELECT document_id AS documentId, tag
       FROM document_tags dt
       JOIN documents d ON d.id = dt.document_id
       WHERE d.is_deleted = 0 ORDER BY tag`
    );
    const groupRows = this.all(
      `SELECT document_id AS documentId, group_id AS groupId
       FROM version_group_items vi
       JOIN documents d ON d.id = vi.document_id
       WHERE d.is_deleted = 0`
    );

    const categoryMap = new Map();
    for (const row of categoryRows) {
      if (!categoryMap.has(row.documentId)) categoryMap.set(row.documentId, []);
      categoryMap.get(row.documentId).push(row.categoryId);
    }
    const tagMap = new Map();
    for (const row of tagRows) {
      if (!tagMap.has(row.documentId)) tagMap.set(row.documentId, []);
      tagMap.get(row.documentId).push(row.tag);
    }
    const groupMap = new Map(groupRows.map((row) => [row.documentId, row.groupId]));

    for (const doc of documents) {
      doc.categoryIds = categoryMap.get(doc.id) || [];
      doc.tags = tagMap.get(doc.id) || [];
      doc.groupId = groupMap.get(doc.id) || null;
    }

    const reminders = this.all(
      `SELECT id, text, due_date AS dueDate, repeat_days AS repeatDays, completed,
              target_type AS targetType, target_id AS targetId
       FROM reminders ORDER BY completed, due_date, created_at`
    );
    for (const reminder of reminders) {
      reminder.repeatDays = this.normalizeRepeatDays(reminder.repeatDays);
    }

    const stickyNotes = this.all(
      `SELECT id, title, content, drawing_json AS drawingJson, color, pinned,
              created_at AS createdAt, updated_at AS updatedAt
       FROM sticky_notes
       ORDER BY pinned DESC, updated_at DESC`
    );
    for (const note of stickyNotes) {
      note.drawingJson = parseDrawingJson(note.drawingJson);
      note.pinned = Number(note.pinned);
    }

    return {
      categories,
      documents,
      groups,
      reminders,
      stickyNotes,
      settings: this.getSettings()
    };
  }

  createCategory({ name, color = "#4f8074", icon = "folder", note = "", parentId = null }) {
    const id = `cat-${randomUUID()}`;
    const timestamp = nowIso();
    this.run(
      `INSERT INTO categories
       (id, parent_id, name, color, icon, sort_order, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1000, ?, ?, ?)`,
      [id, parentId, name, color, icon, note, timestamp, timestamp]
    );
    this.save();
    return this.get("SELECT id, parent_id AS parentId, name, color, icon, sort_order AS sortOrder, note FROM categories WHERE id = ?", [id]);
  }

  updateCategory(id, changes) {
    const current = this.get("SELECT * FROM categories WHERE id = ? AND is_deleted = 0", [id]);
    if (!current) throw new Error("分类不存在");
    const parentId = Object.hasOwn(changes, "parentId")
      ? (changes.parentId || null)
      : current.parent_id;

    if (parentId) {
      const parent = this.get("SELECT id FROM categories WHERE id = ? AND is_deleted = 0", [parentId]);
      if (!parent) throw new Error("上级分类不存在");
      if (parentId === id) throw new Error("不能将分类自身设为上级");

      const descendants = this.all(
        `WITH RECURSIVE category_descendants(id) AS (
           SELECT ?
           UNION ALL
           SELECT c.id
           FROM categories c
           JOIN category_descendants d ON c.parent_id = d.id
           WHERE c.is_deleted = 0
         )
         SELECT id FROM category_descendants`,
        [id]
      );
      if (descendants.some((item) => item.id === parentId)) {
        throw new Error("不能将后代分类设为上级");
      }
    }

    const next = { ...current, ...changes, updated_at: nowIso() };
    this.run(
      `UPDATE categories SET parent_id = ?, name = ?, color = ?, icon = ?, note = ?, updated_at = ?
       WHERE id = ?`,
      [parentId, next.name, next.color, next.icon, next.note, next.updated_at, id]
    );
    this.save();
  }

  deleteCategory(id) {
    if (id === "general") throw new Error("默认分类不能删除");
    this.transaction(() => {
      this.run("DELETE FROM document_categories WHERE category_id = ?", [id]);
      this.run("UPDATE categories SET is_deleted = 1, updated_at = ? WHERE id = ?", [nowIso(), id]);
    });
    this.save();
  }

  importDocument({ info, categoryIds = ["general"], tags = [], groupId = null, versionLabel = "" }) {
    const timestamp = nowIso();
    const result = this.transaction(() => {
      const existing = this.get(
        "SELECT id, display_name, note FROM documents WHERE physical_path_key = ? AND is_deleted = 0",
        [info.pathKey]
      );

      if (existing) {
        this.run(
          `UPDATE documents SET file_name = ?, extension = ?, file_size = ?, file_modified_at = ?,
            status = ?, updated_at = ? WHERE id = ?`,
          [info.fileName, info.extension, info.size, info.modifiedAt, info.status, timestamp, existing.id]
        );
        const documentId = existing.id;
        for (const categoryId of categoryIds) {
          this.run(
            "INSERT OR IGNORE INTO document_categories (document_id, category_id) VALUES (?, ?)",
            [documentId, categoryId]
          );
        }
        return { id: documentId, created: false };
      }

      const documentId = `doc-${randomUUID()}`;
      this.run(
        `INSERT INTO documents
         (id, display_name, physical_path, physical_path_key, source_type, file_name, extension,
          file_size, file_modified_at, version_label, status, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
        [documentId, info.displayName, info.path, info.pathKey, info.sourceType, info.fileName,
          info.extension, info.size, info.modifiedAt, versionLabel, info.status, timestamp, timestamp]
      );
      for (const categoryId of categoryIds) {
        this.run(
          "INSERT OR IGNORE INTO document_categories (document_id, category_id) VALUES (?, ?)",
          [documentId, categoryId]
        );
      }
      for (const tag of tags) {
        if (tag) this.run("INSERT OR IGNORE INTO document_tags (document_id, tag) VALUES (?, ?)", [documentId, tag]);
      }
      if (groupId) {
        this.run("INSERT OR IGNORE INTO version_group_items (group_id, document_id) VALUES (?, ?)", [groupId, documentId]);
      }
      return { id: documentId, created: true };
    });
    this.save();
    return result;
  }

  updateDocument(id, changes) {
    const current = this.get("SELECT id FROM documents WHERE id = ? AND is_deleted = 0", [id]);
    if (!current) throw new Error("文档不存在");
    const timestamp = nowIso();

    this.transaction(() => {
      if (changes.displayName !== undefined) {
        this.run("UPDATE documents SET display_name = ?, updated_at = ? WHERE id = ?", [changes.displayName, timestamp, id]);
      }
      if (changes.versionLabel !== undefined) {
        this.run("UPDATE documents SET version_label = ?, updated_at = ? WHERE id = ?", [changes.versionLabel, timestamp, id]);
      }
      if (changes.note !== undefined) {
        this.run("UPDATE documents SET note = ?, updated_at = ? WHERE id = ?", [changes.note, timestamp, id]);
      }
      if (Array.isArray(changes.categoryIds)) {
        this.run("DELETE FROM document_categories WHERE document_id = ?", [id]);
        for (const categoryId of changes.categoryIds) {
          this.run("INSERT OR IGNORE INTO document_categories (document_id, category_id) VALUES (?, ?)", [id, categoryId]);
        }
      }
      if (Array.isArray(changes.tags)) {
        this.run("DELETE FROM document_tags WHERE document_id = ?", [id]);
        for (const tag of changes.tags) {
          if (tag) this.run("INSERT OR IGNORE INTO document_tags (document_id, tag) VALUES (?, ?)", [id, tag]);
        }
      }
      if (changes.groupId !== undefined) {
        this.run("DELETE FROM version_group_items WHERE document_id = ?", [id]);
        if (changes.groupId) {
          this.run("INSERT OR IGNORE INTO version_group_items (group_id, document_id) VALUES (?, ?)", [changes.groupId, id]);
        }
      }
    });
    this.save();
  }

  removeDocument(id) {
    this.run("UPDATE documents SET is_deleted = 1, updated_at = ? WHERE id = ?", [nowIso(), id]);
    this.save();
  }

  updateDocumentStatus(id, status, modifiedAt = null, size = null) {
    const timestamp = nowIso();
    this.run(
      `UPDATE documents SET status = ?, file_modified_at = COALESCE(?, file_modified_at),
       file_size = COALESCE(?, file_size), updated_at = ? WHERE id = ?`,
      [status, modifiedAt, size, timestamp, id]
    );
    this.save();
  }

  markDocumentOpened(id) {
    this.run("UPDATE documents SET last_opened_at = ?, updated_at = ? WHERE id = ?", [nowIso(), nowIso(), id]);
    this.save();
  }

  rebindDocument(id, newInfo, oldPath) {
    this.transaction(() => {
      this.run(
        `UPDATE documents SET physical_path = ?, physical_path_key = ?, file_name = ?, extension = ?,
         file_size = ?, file_modified_at = ?, status = ?, updated_at = ? WHERE id = ?`,
        [newInfo.path, newInfo.pathKey, newInfo.fileName, newInfo.extension, newInfo.size,
          newInfo.modifiedAt, newInfo.status, nowIso(), id]
      );
      this.run(
        `INSERT INTO document_path_history (id, document_id, old_path, new_path, changed_at, reason)
         VALUES (?, ?, ?, ?, ?, 'rebind')`,
        [`hist-${randomUUID()}`, id, oldPath, newInfo.path, nowIso()]
      );
    });
    this.save();
  }

  createVersionGroup(name, documentIds = [], ruleSource = "manual") {
    const id = `grp-${randomUUID()}`;
    const timestamp = nowIso();
    this.transaction(() => {
      this.run(
        `INSERT INTO version_groups (id, name, rule_source, manual_confirmed, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)`,
        [id, name, ruleSource, timestamp, timestamp]
      );
      documentIds.forEach((documentId, index) => {
        this.run("INSERT OR IGNORE INTO version_group_items (group_id, document_id, sort_order) VALUES (?, ?, ?)", [id, documentId, index]);
      });
    });
    this.save();
    return this.get("SELECT id, name, rule_source AS ruleSource, manual_confirmed AS manualConfirmed FROM version_groups WHERE id = ?", [id]);
  }

  updateVersionGroup(id, changes) {
    const current = this.get("SELECT * FROM version_groups WHERE id = ?", [id]);
    if (!current) throw new Error("版本组不存在");
    if (changes.name !== undefined) {
      this.run("UPDATE version_groups SET name = ?, updated_at = ? WHERE id = ?", [changes.name, nowIso(), id]);
    }
    if (Array.isArray(changes.documentIds)) {
      this.run("DELETE FROM version_group_items WHERE group_id = ?", [id]);
      changes.documentIds.forEach((documentId, index) => {
        this.run("INSERT OR IGNORE INTO version_group_items (group_id, document_id, sort_order) VALUES (?, ?, ?)", [id, documentId, index]);
      });
    }
    this.save();
  }

  deleteVersionGroup(id) {
    this.transaction(() => {
      this.run("DELETE FROM version_group_items WHERE group_id = ?", [id]);
      this.run("DELETE FROM version_groups WHERE id = ?", [id]);
    });
    this.save();
  }

  createReminder({ text, dueDate = "", repeatDays = [], completed = false, targetType = null, targetId = null }) {
    const id = `rem-${randomUUID()}`;
    const timestamp = nowIso();
    const normalizedRepeatDays = this.normalizeRepeatDays(repeatDays);
    this.run(
      `INSERT INTO reminders (id, text, due_date, repeat_days, completed, target_type, target_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, text, dueDate, normalizedRepeatDays.join(","), completed ? 1 : 0, targetType, targetId, timestamp, timestamp]
    );
    this.save();
    return this.get("SELECT id, text, due_date AS dueDate, repeat_days AS repeatDays, completed, target_type AS targetType, target_id AS targetId FROM reminders WHERE id = ?", [id]);
  }

  updateReminder(id, changes) {
    const fields = [];
    const params = [];
    if (changes.text !== undefined) {
      fields.push("text = ?");
      params.push(changes.text);
    }
    if (changes.dueDate !== undefined) {
      fields.push("due_date = ?");
      params.push(changes.dueDate);
    }
    if (changes.repeatDays !== undefined) {
      fields.push("repeat_days = ?");
      params.push(this.normalizeRepeatDays(changes.repeatDays).join(","));
    }
    if (changes.completed !== undefined) {
      fields.push("completed = ?");
      params.push(changes.completed ? 1 : 0);
    }
    if (changes.targetType !== undefined) {
      fields.push("target_type = ?");
      params.push(changes.targetType);
    }
    if (changes.targetId !== undefined) {
      fields.push("target_id = ?");
      params.push(changes.targetId);
    }
    if (fields.length === 0) return;
    fields.push("updated_at = ?");
    params.push(nowIso(), id);
    this.run(`UPDATE reminders SET ${fields.join(", ")} WHERE id = ?`, params);
    this.save();
  }

  nextRepeatDate(dueDate, repeatDays) {
    const days = this.normalizeRepeatDays(repeatDays);
    if (days.length === 0) return String(dueDate || "");

    const raw = String(dueDate || "");
    const timePart = raw.split("T")[1] || "";
    const time = /^\d{2}:\d{2}/.test(timePart) ? timePart.slice(0, 5) : "09:00";
    const current = reminderDueDate(raw) || new Date();
    const next = new Date(current.getTime());
    const dueTime = current.getTime();
    const isOverdue = dueTime <= Date.now();

    do {
      next.setDate(next.getDate() + 1);
    } while (!days.includes(next.getDay()) || (isOverdue && next.getTime() <= Date.now()));

    const pad = (value) => String(value).padStart(2, "0");
    return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${time}`;
  }

  completeReminder(id) {
    const reminder = this.get("SELECT * FROM reminders WHERE id = ?", [id]);
    if (!reminder) throw new Error("待办提醒不存在");

    const repeatDays = this.normalizeRepeatDays(reminder.repeat_days);
    if (repeatDays.length === 0) {
      this.updateReminder(id, { completed: true });
    } else {
      this.updateReminder(id, {
        completed: false,
        dueDate: this.nextRepeatDate(reminder.due_date, repeatDays)
      });
    }
    this.save();
    return this.getLibrary();
  }

  deleteReminder(id) {
    this.run("DELETE FROM reminders WHERE id = ?", [id]);
    this.save();
  }

  createStickyNote({
    title = "",
    content = "",
    drawingJson = [],
    color = "#fff0a6",
    pinned = false
  } = {}) {
    const id = `note-${randomUUID()}`;
    const timestamp = nowIso();
    const drawing = parseDrawingJson(drawingJson);
    this.run(
      `INSERT INTO sticky_notes
       (id, title, content, drawing_json, color, pinned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, title, content, JSON.stringify(drawing), color, pinned ? 1 : 0, timestamp, timestamp]
    );
    this.save();
    const note = this.get(
      `SELECT id, title, content, drawing_json AS drawingJson, color, pinned,
              created_at AS createdAt, updated_at AS updatedAt
       FROM sticky_notes WHERE id = ?`,
      [id]
    );
    note.drawingJson = parseDrawingJson(note.drawingJson);
    note.pinned = Number(note.pinned);
    return note;
  }

  updateStickyNote(id, changes = {}) {
    const current = this.get("SELECT id FROM sticky_notes WHERE id = ?", [id]);
    if (!current) throw new Error("便签不存在");

    const fields = [];
    const params = [];
    if (changes.title !== undefined) {
      fields.push("title = ?");
      params.push(String(changes.title));
    }
    if (changes.content !== undefined) {
      fields.push("content = ?");
      params.push(String(changes.content));
    }
    if (changes.drawingJson !== undefined) {
      fields.push("drawing_json = ?");
      params.push(JSON.stringify(parseDrawingJson(changes.drawingJson)));
    }
    if (changes.color !== undefined) {
      fields.push("color = ?");
      params.push(String(changes.color));
    }
    if (changes.pinned !== undefined) {
      fields.push("pinned = ?");
      params.push(changes.pinned ? 1 : 0);
    }
    if (fields.length === 0) return;

    fields.push("updated_at = ?");
    params.push(nowIso(), id);
    this.run(`UPDATE sticky_notes SET ${fields.join(", ")} WHERE id = ?`, params);
    this.save();
  }

  deleteStickyNote(id) {
    this.run("DELETE FROM sticky_notes WHERE id = ?", [id]);
    this.save();
  }
}

module.exports = { SqliteStore, nowIso };
