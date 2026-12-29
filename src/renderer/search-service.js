(function (global) {
  const systemCategoryNames = {
    all: "所有文档",
    recent: "最近打开",
    ungrouped: "未分组",
    missing: "缺失文件"
  };

  function buildCategoryDescendants(categories) {
    const byParent = new Map();
    for (const category of categories) {
      const parentId = category.parentId || "";
      if (!byParent.has(parentId)) byParent.set(parentId, []);
      byParent.get(parentId).push(category.id);
    }

    const descendants = new Map();
    const resolve = (categoryId) => {
      if (descendants.has(categoryId)) return descendants.get(categoryId);
      const ids = new Set([categoryId]);
      descendants.set(categoryId, ids);
      for (const childId of byParent.get(categoryId) || []) {
        for (const id of resolve(childId)) ids.add(id);
      }
      return ids;
    };
    for (const category of categories) resolve(category.id);
    return descendants;
  }

  function createSearchContext(library) {
    const categoryNames = new Map(
      (library.categories || []).map((category) => [category.id, category.name])
    );
    const categoryDescendants = buildCategoryDescendants(library.categories || []);
    const groupNames = new Map(
      (library.groups || []).map((group) => [group.id, group.name])
    );

    const entries = (library.documents || []).map((doc) => {
      const categoryText = (doc.categoryIds || [])
        .map((id) => categoryNames.get(id) || "")
        .filter(Boolean)
        .join(" ");
      const searchText = [
        doc.displayName,
        doc.fileName,
        doc.physicalPath,
        doc.extension,
        doc.versionLabel,
        doc.note,
        groupNames.get(doc.groupId) || "",
        categoryText,
        (doc.tags || []).join(" ")
      ].join(" ").toLowerCase();

      return {
        doc,
        searchText,
        categoryIds: new Set(doc.categoryIds || []),
        hasOpened: Boolean(doc.lastOpenedAt),
        groupId: doc.groupId || null
      };
    });

    return { entries, categoryDescendants };
  }

  function matchesCategory(entry, categoryId, context) {
    if (categoryId === "all") return true;
    if (categoryId === "recent") return entry.hasOpened;
    if (categoryId === "ungrouped") return !entry.groupId;
    if (categoryId === "missing") return entry.doc.status === "missing";
    const ids = context.categoryDescendants.get(categoryId);
    if (!ids) return false;
    for (const id of entry.categoryIds) {
      if (ids.has(id)) return true;
    }
    return false;
  }

  function filterDocuments(context, { categoryId = "all", status = "all", keyword = "" } = {}) {
    const query = String(keyword || "").trim().toLowerCase();
    return context.entries
      .filter((entry) => matchesCategory(entry, categoryId, context))
      .filter((entry) => status === "all" || entry.doc.status === status)
      .filter((entry) => !query || entry.searchText.includes(query))
      .map((entry) => entry.doc);
  }

  function docTime(doc, field) {
    if (!doc[field]) return 0;
    const time = new Date(doc[field]).getTime();
    return Number.isNaN(time) ? 0 : time;
  }

  function sortDocuments(documents, sort = "modifiedDesc") {
    const sorted = [...documents];
    sorted.sort((left, right) => {
      switch (sort) {
        case "modifiedAsc":
          return docTime(left, "fileModifiedAt") - docTime(right, "fileModifiedAt");
        case "nameAsc":
          return left.displayName.localeCompare(right.displayName, "zh-Hans-CN");
        case "nameDesc":
          return right.displayName.localeCompare(left.displayName, "zh-Hans-CN");
        case "sizeDesc":
          return Number(right.fileSize || 0) - Number(left.fileSize || 0);
        case "sizeAsc":
          return Number(left.fileSize || 0) - Number(right.fileSize || 0);
        default:
          return docTime(right, "fileModifiedAt") - docTime(left, "fileModifiedAt");
      }
    });
    return sorted;
  }

  const FileBuddySearch = {
    createSearchContext,
    filterDocuments,
    sortDocuments
  };

  global.FileBuddySearch = FileBuddySearch;
  if (typeof module !== "undefined" && module.exports) module.exports = FileBuddySearch;
})(typeof window !== "undefined" ? window : globalThis);
