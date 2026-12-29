const EXPORT_FORMAT = "filebuddy-index";
const EXPORT_VERSION = 1;

function nowIso() {
  return new Date().toISOString();
}

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function libraryToCsv(library) {
  const categoryNames = new Map(
    (library.categories || []).map((category) => [category.id, category.name])
  );
  const groupNames = new Map(
    (library.groups || []).map((group) => [group.id, group.name])
  );
  const header = [
    "展示名称",
    "真实路径",
    "文件名",
    "扩展名",
    "大小",
    "修改时间",
    "状态",
    "版本标识",
    "分类",
    "标签",
    "版本组",
    "备注"
  ];

  const rows = (library.documents || []).map((doc) => [
    doc.displayName,
    doc.physicalPath,
    doc.fileName,
    doc.extension,
    doc.fileSize,
    doc.fileModifiedAt || "",
    doc.status,
    doc.versionLabel || "",
    (doc.categoryIds || []).map((id) => categoryNames.get(id) || id).join(" / "),
    (doc.tags || []).join(", "),
    groupNames.get(doc.groupId) || "",
    doc.note || ""
  ]);

  return [
    header,
    ...rows
  ].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function buildLibraryExport(library) {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: nowIso(),
    counts: {
      documents: (library.documents || []).length,
      categories: (library.categories || []).length,
      versionGroups: (library.groups || []).length,
      reminders: (library.reminders || []).length,
      stickyNotes: (library.stickyNotes || []).length
    },
    library: {
      categories: library.categories || [],
      documents: library.documents || [],
      groups: library.groups || [],
      reminders: library.reminders || [],
      stickyNotes: library.stickyNotes || [],
      settings: library.settings || {}
    }
  };
}

function exportContent(library, format) {
  if (format === "csv") {
    return {
      content: `\uFEFF${libraryToCsv(library)}\r\n`,
      extension: ".csv",
      mediaType: "text/csv"
    };
  }
  return {
    content: `${JSON.stringify(buildLibraryExport(library), null, 2)}\n`,
    extension: ".json",
    mediaType: "application/json"
  };
}

module.exports = { buildLibraryExport, exportContent, libraryToCsv };
