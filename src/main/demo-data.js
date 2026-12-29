const fs = require("fs");
const path = require("path");
const { statDocument } = require("./file-service");

const DEMO_DOCUMENTS = [
  {
    folder: "product",
    fileName: "智能家居方案 V1.md",
    tags: ["方案", "演示"]
  },
  {
    folder: "product",
    fileName: "智能家居方案 V2.md",
    tags: ["方案", "演示"]
  },
  {
    folder: "product",
    fileName: "智能家居方案 终版.md",
    tags: ["方案", "定稿", "演示"]
  },
  {
    folder: "customer",
    fileName: "客户验收说明.md",
    tags: ["验收", "演示"]
  }
];

function writeDemoDocument(root, item) {
  const directory = path.join(root, item.folder);
  fs.mkdirSync(directory, { recursive: true });
  const filePath = path.join(directory, item.fileName);
  const stem = path.basename(item.fileName, path.extname(item.fileName));
  fs.writeFileSync(
    filePath,
    `# ${stem}\n\n这是 FileBuddy 的演示文档，用于体验分类、搜索和版本组。\n`,
    "utf8"
  );
  return statDocument(filePath, "demo");
}

function createDemoData({ store, root }) {
  const library = store.getLibrary();
  if (library.documents.some((doc) => doc.sourceType === "demo")) {
    return { created: false, library };
  }

  const demoCategory = store.createCategory({
    name: "演示资料",
    color: "#4f8074",
    icon: "folder",
    note: "FileBuddy 的入门示例，可按需修改或移除。"
  });
  const planCategory = store.createCategory({
    name: "项目方案",
    color: "#5f7d9c",
    icon: "folder",
    parentId: demoCategory.id,
    note: "同一个主题的多个版本文件。"
  });
  const customerCategory = store.createCategory({
    name: "客户沟通",
    color: "#a26b4c",
    icon: "folder",
    parentId: demoCategory.id,
    note: "验收、沟通和确认材料。"
  });

  const imported = DEMO_DOCUMENTS.map((item) => {
    const info = writeDemoDocument(root, item);
    const categoryIds = item.folder === "customer"
      ? [demoCategory.id, customerCategory.id]
      : [demoCategory.id, planCategory.id];
    return store.importDocument({ info, categoryIds, tags: item.tags });
  });

  store.createVersionGroup(
    "智能家居方案",
    imported.slice(0, 3).map((item) => item.id),
    "manual"
  );
  store.createStickyNote({
    title: "第一次使用",
    content: "试试搜索“方案”，再点击版本组查看多个版本文件。",
    color: "#dcefdc",
    pinned: true,
    drawingJson: [
      {
        color: "#5b4636",
        size: 3,
        points: [
          { x: 0.12, y: 0.3 },
          { x: 0.38, y: 0.55 },
          { x: 0.62, y: 0.28 }
        ]
      }
    ]
  });

  return { created: true, library: store.getLibrary() };
}

module.exports = { createDemoData };
