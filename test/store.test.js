const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { SqliteStore } = require("../src/main/store");

function temporaryDatabasePath() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dochistory-test-")), "DocHistory.db");
}

function documentInfo(name, modifiedAt = "2026-12-01T10:00:00.000Z") {
  return {
    path: `E:\\documents\\${name}`,
    pathKey: `e:/documents/${name.toLowerCase()}`,
    fileName: name,
    displayName: name.replace(/\.[^.]+$/, ""),
    extension: "docx",
    size: 1024,
    modifiedAt,
    status: "normal",
    sourceType: "manual",
    versionLabel: "V1"
  };
}

test("store initializes schema, defaults, and settings", async () => {
  const dbPath = temporaryDatabasePath();
  const store = await new SqliteStore(dbPath).open();
  try {
    const library = store.getLibrary();
    assert.equal(library.categories.length, 1);
    assert.equal(library.categories[0].id, "general");
    assert.equal(library.settings.theme, "light");
    assert.equal(library.settings.viewMode, "classic");
  } finally {
    store.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test("store imports the same physical path only once", async () => {
  const dbPath = temporaryDatabasePath();
  const store = await new SqliteStore(dbPath).open();
  try {
    const info = documentInfo("方案 V1.docx");
    const first = store.importDocument({ info, categoryIds: ["general"], tags: ["方案"] });
    const second = store.importDocument({
      info: { ...info, size: 2048, modifiedAt: "2026-12-02T10:00:00.000Z" },
      categoryIds: ["general"]
    });

    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(first.id, second.id);
    assert.equal(store.getLibrary().documents.length, 1);
    assert.equal(store.getLibrary().documents[0].fileSize, 2048);
    assert.deepEqual(store.getLibrary().documents[0].tags, ["方案"]);
  } finally {
    store.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test("store creates and updates version groups without duplicating documents", async () => {
  const dbPath = temporaryDatabasePath();
  const store = await new SqliteStore(dbPath).open();
  try {
    const first = store.importDocument({ info: documentInfo("合同 V1.docx") });
    const second = store.importDocument({ info: documentInfo("合同 V2.docx", "2026-12-03T10:00:00.000Z") });
    const group = store.createVersionGroup("合同", [first.id, second.id]);

    store.updateVersionGroup(group.id, { documentIds: [second.id] });
    let library = store.getLibrary();
    assert.equal(library.groups.length, 1);
    assert.equal(library.documents.find((doc) => doc.id === second.id).groupId, group.id);
    assert.equal(library.documents.find((doc) => doc.id === first.id).groupId, null);

    store.deleteVersionGroup(group.id);
    library = store.getLibrary();
    assert.equal(library.groups.length, 0);
    assert.equal(library.documents.length, 2);
  } finally {
    store.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test("store persists document metadata and reminders", async () => {
  const dbPath = temporaryDatabasePath();
  const store = await new SqliteStore(dbPath).open();
  try {
    const category = store.createCategory({ name: "合同", color: "#a26b4c" });
    const imported = store.importDocument({
      info: documentInfo("合同 V3.docx"),
      categoryIds: [category.id],
      versionLabel: "V3"
    });
    store.updateDocument(imported.id, {
      displayName: "项目合同",
      versionLabel: "终版",
      note: "归档前确认",
      tags: ["合同", "终版"]
    });
    const reminder = store.createReminder({
      text: "确认合同终版",
      dueDate: "2026-12-20T09:30",
      targetType: "doc",
      targetId: imported.id
    });
    store.updateReminder(reminder.id, {
      text: "确认合同终版归档",
      dueDate: "2026-12-21T10:15",
      completed: true
    });

    const library = store.getLibrary();
    const doc = library.documents.find((item) => item.id === imported.id);
    assert.equal(doc.displayName, "项目合同");
    assert.equal(doc.versionLabel, "终版");
    assert.equal(doc.note, "归档前确认");
    assert.deepEqual(doc.tags, ["合同", "终版"]);
    assert.equal(library.reminders[0].text, "确认合同终版归档");
    assert.equal(Number(library.reminders[0].completed), 1);
    assert.equal(library.reminders[0].dueDate, "2026-12-21T10:15");
  } finally {
    store.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test("store keeps hierarchical category relationships", async () => {
  const dbPath = temporaryDatabasePath();
  const store = await new SqliteStore(dbPath).open();
  try {
    const parent = store.createCategory({ name: "Contracts" });
    const child = store.createCategory({ name: "2026" });
    store.updateCategory(child.id, { parentId: parent.id });
    const imported = store.importDocument({
      info: documentInfo("Contract V1.docx"),
      categoryIds: [child.id]
    });

    const library = store.getLibrary();
    const childCategory = library.categories.find((category) => category.id === child.id);
    const document = library.documents.find((item) => item.id === imported.id);
    assert.equal(childCategory.parentId, parent.id);
    assert.deepEqual(document.categoryIds, [child.id]);

    assert.throws(
      () => store.updateCategory(parent.id, { parentId: child.id }),
      /不能将后代分类设为上级/
    );

    store.updateCategory(child.id, { parentId: null });
    assert.equal(store.getLibrary().categories.find((item) => item.id === child.id).parentId, null);
  } finally {
    store.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test("store advances weekday reminders instead of closing them", async () => {
  const dbPath = temporaryDatabasePath();
  const store = await new SqliteStore(dbPath).open();
  try {
    const future = new Date();
    future.setDate(future.getDate() + 1);
    const pad = (value) => String(value).padStart(2, "0");
    const dueDate = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T18:20`;
    const reminder = store.createReminder({
      text: "下班打卡",
      dueDate,
      repeatDays: [1, 3, 5]
    });
    const created = store.getLibrary().reminders.find((item) => item.id === reminder.id);
    assert.deepEqual(created.repeatDays, [1, 3, 5]);

    const library = store.completeReminder(reminder.id);
    const next = library.reminders.find((item) => item.id === reminder.id);
    assert.equal(Number(next.completed), 0);
    assert.ok(new Date(next.dueDate).getTime() > new Date(dueDate).getTime());
    assert.ok([1, 3, 5].includes(new Date(next.dueDate).getDay()));

    const overdue = store.createReminder({
      text: "逾期重复提醒",
      dueDate: "2020-12-14T18:20",
      repeatDays: [1, 3, 5]
    });
    const advanced = store.completeReminder(overdue.id);
    const advancedReminder = advanced.reminders.find((item) => item.id === overdue.id);
    assert.equal(Number(advancedReminder.completed), 0);
    assert.ok(new Date(advancedReminder.dueDate).getTime() > Date.now());
    assert.ok([1, 3, 5].includes(new Date(advancedReminder.dueDate).getDay()));
  } finally {
    store.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test("store persists editable sticky notes and drawing strokes", async () => {
  const dbPath = temporaryDatabasePath();
  let store = await new SqliteStore(dbPath).open();
  try {
    const strokes = [{
      color: "#5b4636",
      size: 3,
      points: [{ x: 0.2, y: 0.3 }, { x: 0.5, y: 0.6 }]
    }];
    const created = store.createStickyNote({
      title: "Ideas",
      content: "A question to revisit",
      drawingJson: strokes,
      color: "#dcefdc",
      pinned: true
    });

    store.updateStickyNote(created.id, {
      title: "Ideas and notes",
      content: "Updated content",
      drawingJson: [...strokes, {
        color: "#5b4636",
        size: 3,
        points: [{ x: 0.7, y: 0.2 }, { x: 0.8, y: 0.4 }]
      }],
      color: "#d9e9f6"
    });

    store.close();
    store = await new SqliteStore(dbPath).open();
    const note = store.getLibrary().stickyNotes.find((item) => item.id === created.id);
    assert.equal(note.title, "Ideas and notes");
    assert.equal(note.content, "Updated content");
    assert.equal(note.color, "#d9e9f6");
    assert.equal(note.pinned, 1);
    assert.equal(note.drawingJson.length, 2);
    assert.deepEqual(note.drawingJson[1].points[1], { x: 0.8, y: 0.4 });

    store.deleteStickyNote(created.id);
    assert.equal(store.getLibrary().stickyNotes.length, 0);
  } finally {
    if (store) store.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});
