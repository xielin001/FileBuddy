const fs = require("fs");
const path = require("path");
const { SqliteStore } = require("../src/main/store");
const { statDocument } = require("../src/main/file-service");

function optionValue(name, fallback = "") {
  const prefix = `--${name}=`;
  const argument = process.argv.find((item) => item.startsWith(prefix));
  return argument ? argument.slice(prefix.length) : fallback;
}

async function main() {
  const root = path.resolve(optionValue("root", path.join("runtime-output", "demo-data")));
  const dbPath = path.resolve(optionValue("db", path.join(root, "DocHistory", "DocHistory.db")));
  const filesRoot = path.join(root, "files");

  fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  fs.rmSync(filesRoot, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.mkdirSync(path.join(filesRoot, "product"), { recursive: true });
  fs.mkdirSync(path.join(filesRoot, "customer"), { recursive: true });

  const store = await new SqliteStore(dbPath).open();
  try {
    const product = store.createCategory({
      name: "产品资料",
      color: "#4f8074",
      icon: "folder",
      note: "产品方案、需求和交付资料"
    });
    const plans = store.createCategory({
      name: "项目方案",
      color: "#5f7d9c",
      icon: "folder",
      parentId: product.id,
      note: "同一主题的多个版本文件"
    });
    const customer = store.createCategory({
      name: "客户沟通",
      color: "#a26b4c",
      icon: "users",
      note: "外部沟通和确认材料"
    });

    const demoFiles = [
      ["product", "智能家居方案 V1.docx", [product.id, plans.id], ["方案"]],
      ["product", "智能家居方案 V2.docx", [product.id, plans.id], ["方案"]],
      ["product", "智能家居方案 终版.docx", [product.id, plans.id], ["方案", "定稿"]],
      ["product", "产品需求清单.xlsx", [product.id], ["需求"]],
      ["customer", "客户验收说明.pdf", [customer.id], ["验收"]],
      ["customer", "现场沟通记录.md", [customer.id], ["沟通"]]
    ].map(([folder, fileName, categoryIds, tags]) => {
      const filePath = path.join(filesRoot, folder, fileName);
      fs.writeFileSync(filePath, `FileBuddy demo document: ${fileName}\n`);
      return store.importDocument({
        info: statDocument(filePath, "manual"),
        categoryIds,
        tags
      });
    });

    store.createVersionGroup("智能家居方案", demoFiles.slice(0, 3).map((item) => item.id), "manual");
    store.createReminder({
      text: "确认终版方案是否已归档",
      dueDate: new Date(Date.now() + 86400000).toISOString(),
      targetType: "group",
      targetId: store.getLibrary().groups[0].id
    });
    store.createReminder({
      text: "整理客户验收材料",
      dueDate: new Date(Date.now() + 172800000).toISOString(),
      repeatDays: [1, 2]
    });
    store.createStickyNote({
      title: "灵感便签",
      content: "把客户提到的问题先记下来，回头和终版方案一起核对。",
      color: "#dcefdc",
      pinned: true,
      drawingJson: [
        {
          color: "#5b4636",
          size: 3,
          points: [
            { x: 0.12, y: 0.25 },
            { x: 0.34, y: 0.55 },
            { x: 0.48, y: 0.3 },
            { x: 0.72, y: 0.62 }
          ]
        },
        {
          color: "#5b4636",
          size: 3,
          points: [
            { x: 0.24, y: 0.72 },
            { x: 0.68, y: 0.68 }
          ]
        }
      ]
    });

    store.setSetting("viewMode", "classic");
    store.setSetting("theme", "light");
    store.setSetting("lastCategoryId", "all");
    store.setSetting("detailsCollapsed", "true");

    console.log(JSON.stringify({
      database: dbPath,
      files: filesRoot,
      documents: store.getLibrary().documents.length,
      categories: store.getLibrary().categories.length,
      versionGroups: store.getLibrary().groups.length,
      reminders: store.getLibrary().reminders.length,
      stickyNotes: store.getLibrary().stickyNotes.length
    }, null, 2));
  } finally {
    store.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
