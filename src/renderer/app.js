const api = window.docHistory;

const systemCategories = [
  { id: "all", name: "所有文档", icon: "files" },
  { id: "recent", name: "最近打开", icon: "clock" },
  { id: "ungrouped", name: "未分组", icon: "git-branch" },
  { id: "missing", name: "缺失文件", icon: "file-x" }
];

let library = {
  categories: [],
  documents: [],
  groups: [],
  reminders: [],
  stickyNotes: [],
  settings: {}
};
let searchContext = window.FileBuddySearch.createSearchContext(library);

const state = {
  theme: "light",
  viewMode: "classic",
  bookshelfPage: "home",
  activeCategoryId: "all",
  statusFilter: "all",
  sort: "modifiedDesc",
  search: "",
  selectedDocId: null,
  compareIds: [],
  detailsCollapsed: true,
  listDensity: "compact",
  expandedGroups: new Set(),
  expandedFileRows: new Set(),
  collapsedCategoryIds: new Set(),
  contextDocId: null,
  contextCategoryId: null,
  busy: false
};

const categoryNav = document.getElementById("categoryNav");
const fileList = document.getElementById("fileList");
const detailsPane = document.getElementById("detailsPane");
const searchInput = document.getElementById("searchInput");
const statusFilter = document.getElementById("statusFilter");
const sortSelect = document.getElementById("sortSelect");
const modalLayer = document.getElementById("modalLayer");
const toastLayer = document.getElementById("toastLayer");
const contextMenu = document.getElementById("contextMenu");
const bookshelfHome = document.getElementById("bookshelfHome");
const bookshelfDetailHeader = document.getElementById("bookshelfDetailHeader");
const bookshelfFileList = document.getElementById("bookshelfFileList");
const bookshelfDetailsPane = document.getElementById("bookshelfDetailsPane");
const bookshelfSearchInput = document.getElementById("bookshelfSearchInput");
const bookshelfStatusFilter = document.getElementById("bookshelfStatusFilter");
const assistantCompanion = document.getElementById("assistantCompanion");
const assistantBubble = document.getElementById("assistantBubble");
const assistantRobot = document.getElementById("assistantRobot");
const assistantStorageKey = "DocHistory.assistantReminderStates";
const stickyNoteColors = [
  "#fff0a6",
  "#ffd9d0",
  "#dcefdc",
  "#d9e9f6",
  "#eadff4",
  "#f2e2c9"
];

let assistantActiveReminderId = null;
let assistantDragState = null;
let assistantDragMoved = false;
const reminderWeekdays = [
  { value: 1, label: "一" },
  { value: 2, label: "二" },
  { value: 3, label: "三" },
  { value: 4, label: "四" },
  { value: 5, label: "五" },
  { value: 6, label: "六" },
  { value: 0, label: "日" }
];

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

function getDoc(id) {
  return library.documents.find((doc) => doc.id === id) || null;
}

function getCategory(id) {
  return library.categories.find((category) => category.id === id) || null;
}

function getGroup(id) {
  return library.groups.find((group) => group.id === id) || null;
}

function getGroupDocuments(groupId) {
  return library.documents.filter((doc) => doc.groupId === groupId);
}

function getActiveReminders() {
  return library.reminders.filter((reminder) => !Number(reminder.completed));
}

function getStickyNotes() {
  return [...(library.stickyNotes || [])].sort((left, right) => {
    const pinnedDifference = Number(right.pinned) - Number(left.pinned);
    if (pinnedDifference !== 0) return pinnedDifference;
    return (new Date(right.updatedAt).getTime() || 0) - (new Date(left.updatedAt).getTime() || 0);
  });
}

function getStickyNote(id) {
  return (library.stickyNotes || []).find((note) => note.id === id) || null;
}

function normalizeStickyNoteColor(color) {
  return stickyNoteColors.includes(color) ? color : stickyNoteColors[0];
}

function stickyNotePreview(note) {
  const text = String(note?.content || "").replace(/\s+/g, " ").trim();
  return text || (note?.drawingJson?.length ? "这是一张涂鸦便签" : "暂未填写内容");
}

function getDocDate(doc, field) {
  if (!doc[field]) return null;
  const date = new Date(doc[field]);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatSize(bytes) {
  const value = Number(bytes || 0);
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(2)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

function formatDateTime(value) {
  if (!value) return "未记录";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "未记录";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

function formatDate(value) {
  if (!value) return "无截止日期";
  const raw = String(value);
  const date = reminderDueDate(value);
  if (Number.isNaN(date.getTime())) return value;
  if (raw.includes("T")) {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(date);
  }
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    weekday: "short"
  }).format(date);
}

function isOverdue(reminder) {
  if (!reminder.dueDate || Number(reminder.completed)) return false;
  const dueAt = reminderDueDate(reminder.dueDate)?.getTime() || 0;
  const hasTime = String(reminder.dueDate).includes("T");
  return (hasTime ? dueAt : dueAt + 86_399_999) < Date.now();
}

function reminderDueDate(value) {
  if (!value) return null;
  const raw = String(value);
  return new Date(raw.length === 10 ? `${raw}T00:00:00` : raw);
}

function repeatDaysLabel(days) {
  const values = (Array.isArray(days) ? days : String(days || "").split(","))
    .map((day) => String(day).trim())
    .filter(Boolean)
    .map((day) => Number(day))
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((left, right) => left - right);
  if (values.length === 0) return "";
  if (values.join(",") === "1,2,3,4,5") return "工作日";
  if (values.join(",") === "0,6") return "周末";
  if (values.length === 7) return "每天";
  return values.map((day) => `周${reminderWeekdays.find((item) => item.value === day)?.label || ""}`).join("、");
}

function renderReminderRepeatChecks(selectedDays = []) {
  const selected = new Set((Array.isArray(selectedDays) ? selectedDays : String(selectedDays || "").split(","))
    .map((day) => String(day).trim())
    .filter(Boolean)
    .map(Number));
  return reminderWeekdays.map((day) => `
    <label class="repeat-day ${selected.has(day.value) ? "active" : ""}">
      <input type="checkbox" value="${day.value}" ${selected.has(day.value) ? "checked" : ""}>
      <span>${day.label}</span>
    </label>
  `).join("");
}

function readReminderRepeatDays() {
  return [...document.querySelectorAll("#reminderRepeatDays input:checked")]
    .map((input) => Number(input.value))
    .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6)
    .sort((left, right) => left - right);
}

function nextReminderOccurrence(repeatDays, time) {
  const days = new Set(repeatDays);
  const [hour = "00", minute = "00"] = String(time || "00:00").split(":");
  const now = new Date();
  for (let offset = 0; offset < 8; offset += 1) {
    const candidate = new Date(now);
    candidate.setDate(candidate.getDate() + offset);
    if (!days.has(candidate.getDay())) continue;
    if (offset === 0 && `${hour}:${minute}` <= `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`) continue;
    return `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, "0")}-${String(candidate.getDate()).padStart(2, "0")}T${hour}:${minute}`;
  }
  return "";
}

function getCategoryName(id) {
  if (id === "all") return "所有文档";
  if (id === "recent") return "最近打开";
  if (id === "ungrouped") return "未分组";
  if (id === "missing") return "缺失文件";
  return getCategory(id)?.name || "未知分类";
}

function matchesCategory(doc, categoryId) {
  if (categoryId === "all") return true;
  if (categoryId === "recent") return Boolean(doc.lastOpenedAt);
  if (categoryId === "ungrouped") return !doc.groupId;
  if (categoryId === "missing") return doc.status === "missing";
  const categoryIds = getCategoryDescendantIds(categoryId);
  return doc.categoryIds.some((id) => categoryIds.has(id));
}

function getCategoryDescendantIds(categoryId) {
  const ids = new Set([categoryId]);
  const queue = [categoryId];
  while (queue.length > 0) {
    const currentId = queue.shift();
    for (const category of library.categories) {
      if (category.parentId === currentId && !ids.has(category.id)) {
        ids.add(category.id);
        queue.push(category.id);
      }
    }
  }
  return ids;
}

function countDocuments(categoryId) {
  return library.documents.filter((doc) => matchesCategory(doc, categoryId)).length;
}

function countGroups(categoryId) {
  const docs = library.documents.filter((doc) => matchesCategory(doc, categoryId));
  const ids = new Set(docs.filter((doc) => doc.groupId).map((doc) => doc.groupId));
  return ids.size;
}

function countMissing(categoryId) {
  return library.documents.filter((doc) => matchesCategory(doc, categoryId) && doc.status === "missing").length;
}

function countRemindersForCategory(categoryId) {
  return getActiveReminders().filter((reminder) => {
    const target = getReminderTargetMeta(reminder);
    return Boolean(target?.docs.some((doc) => matchesCategory(doc, categoryId)));
  }).length;
}

function latestDocument(docs) {
  return [...docs].sort((left, right) => {
    const leftMissing = left.status === "missing" ? 1 : 0;
    const rightMissing = right.status === "missing" ? 1 : 0;
    const leftTime = getDocDate(left, "fileModifiedAt")?.getTime() || 0;
    const rightTime = getDocDate(right, "fileModifiedAt")?.getTime() || 0;
    return leftMissing - rightMissing || rightTime - leftTime;
  })[0] || null;
}

function filteredDocuments() {
  const documents = window.FileBuddySearch.filterDocuments(searchContext, {
    categoryId: state.activeCategoryId,
    status: state.statusFilter,
    keyword: state.search
  });
  return documents;
}

function sortDocuments(docs) {
  const sorted = [...docs];
  sorted.sort((left, right) => {
    const leftDate = getDocDate(left, "fileModifiedAt")?.getTime() || 0;
    const rightDate = getDocDate(right, "fileModifiedAt")?.getTime() || 0;
    switch (state.sort) {
      case "modifiedAsc":
        return leftDate - rightDate;
      case "nameAsc":
        return left.displayName.localeCompare(right.displayName, "zh-Hans-CN");
      case "nameDesc":
        return right.displayName.localeCompare(left.displayName, "zh-Hans-CN");
      case "sizeDesc":
        return Number(right.fileSize || 0) - Number(left.fileSize || 0);
      case "sizeAsc":
        return Number(left.fileSize || 0) - Number(right.fileSize || 0);
      default:
        return rightDate - leftDate;
    }
  });
  return sorted;
}

function buildVersionCards(docs) {
  const groups = new Map();
  for (const doc of docs) {
    if (doc.groupId) {
      if (!groups.has(doc.groupId)) groups.set(doc.groupId, []);
      groups.get(doc.groupId).push(doc);
    } else {
      groups.set(`solo:${doc.id}`, [doc]);
    }
  }

  return [...groups.values()].sort((left, right) => {
    const leftLatest = getDocDate(latestDocument(left), "fileModifiedAt")?.getTime() || 0;
    const rightLatest = getDocDate(latestDocument(right), "fileModifiedAt")?.getTime() || 0;
    return rightLatest - leftLatest;
  });
}

function render() {
  document.documentElement.dataset.theme = state.theme;
  document.body.dataset.view = state.viewMode;
  document.body.dataset.bookshelfPage = state.bookshelfPage;
  document.body.dataset.detailsCollapsed = state.detailsCollapsed ? "true" : "false";
  document.body.dataset.listDensity = state.listDensity;
  const detailsToggle = document.getElementById("detailsToggleBtn");
  const densityToggle = document.getElementById("densityToggleBtn");
  if (detailsToggle) {
    detailsToggle.title = state.detailsCollapsed ? "显示文件详情" : "收起文件详情";
    detailsToggle.setAttribute("aria-label", detailsToggle.title);
    detailsToggle.innerHTML = `<i data-lucide="${state.detailsCollapsed ? "panel-right-open" : "panel-right-close"}"></i>`;
  }
  if (densityToggle) {
    densityToggle.title = state.listDensity === "compact" ? "切换为详细列表" : "切换为紧凑列表";
    densityToggle.setAttribute("aria-label", densityToggle.title);
    densityToggle.innerHTML = `<i data-lucide="${state.listDensity === "compact" ? "table-2" : "list"}"></i>`;
  }
  renderCategoryNav();
  renderFileList(fileList);
  renderDetails(detailsPane);
  renderBookshelfHome();
  renderBookshelfDetailHeader();
  renderFileList(bookshelfFileList);
  renderDetails(bookshelfDetailsPane);
  renderAssistant();
  refreshIcons();
}

function renderCategoryNav() {
  const userCategories = [...library.categories].sort((left, right) =>
    Number(left.sortOrder || 0) - Number(right.sortOrder || 0) || left.name.localeCompare(right.name, "zh-Hans-CN")
  );
  const categoryRows = flattenCategoryTree(userCategories, state.collapsedCategoryIds);
  const renderButton = (category, isSystem, level = 0, hasChildren = false) => {
    const collapsed = hasChildren && state.collapsedCategoryIds.has(category.id);
    const defaultIcon = hasChildren ? (collapsed ? "folder" : "folder-open") : "folder";
    const icon = isSystem
      ? category.icon
      : category.icon && category.icon !== "folder"
        ? category.icon
        : defaultIcon;
    const disclosure = !isSystem && hasChildren
      ? `
          <button class="category-disclosure"
                  data-category-toggle="${escapeHtml(category.id)}"
                  type="button"
                  title="${collapsed ? "展开子分类" : "收起子分类"}"
                  aria-label="${collapsed ? "展开子分类" : "收起子分类"}"
                  aria-expanded="${collapsed ? "false" : "true"}">
            <i data-lucide="${collapsed ? "chevron-right" : "chevron-down"}"></i>
          </button>
        `
      : "";
    const guide = isSystem
      ? '<span class="category-guide" aria-hidden="true"></span>'
      : `<span class="category-guide">${disclosure}</span>`;
    return `
      <div class="category-tree-row ${isSystem ? "is-system" : "is-custom"} ${level > 0 ? "is-child" : "is-root"} ${hasChildren ? "has-children" : "is-leaf"}"
           style="--category-level:${level}; --category-color:${escapeHtml(category.color || "#4f8074")}">
        ${guide}
        <button class="category-button ${state.activeCategoryId === category.id ? "active" : ""} ${level > 0 ? "is-child" : "is-root"} ${hasChildren ? "is-parent" : ""}"
                data-category-id="${escapeHtml(category.id)}"
                data-category-level="${level}"
                data-has-children="${hasChildren}"
                type="button"
                aria-current="${state.activeCategoryId === category.id ? "page" : "false"}"
                ${isSystem ? "" : 'data-category-menu="1"'}>
          <i data-lucide="${escapeHtml(icon)}"></i>
          <span class="category-label">${escapeHtml(category.name)}</span>
          <span class="category-count">${isSystem ? countDocuments(category.id) : `${countDocuments(category.id)}${countRemindersForCategory(category.id) ? ` / ${countRemindersForCategory(category.id)}` : ""}`}</span>
        </button>
      </div>
    `;
  };

  categoryNav.innerHTML = `
    <div class="category-group-title">视图</div>
    ${systemCategories.map((category) => renderButton(category, true)).join("")}
    <div class="category-group-title">自定义分类</div>
    ${categoryRows.length ? categoryRows.map(({ category, level, hasChildren }) => renderButton(category, false, level, hasChildren)).join("") : '<div class="category-empty">暂无自定义分类</div>'}
  `;
}

function flattenCategoryTree(categories, collapsedCategoryIds = new Set()) {
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const childrenByParent = new Map();
  for (const category of categories) {
    const parentKey = category.parentId && categoryById.has(category.parentId) ? category.parentId : null;
    if (!childrenByParent.has(parentKey)) childrenByParent.set(parentKey, []);
    childrenByParent.get(parentKey).push(category);
  }

  const sortCategories = (left, right) =>
    Number(left.sortOrder || 0) - Number(right.sortOrder || 0) ||
    left.name.localeCompare(right.name, "zh-Hans-CN");

  const rows = [];
  const visited = new Set();
  const visit = (parentId, level) => {
    const children = [...(childrenByParent.get(parentId) || [])].sort(sortCategories);
    for (const category of children) {
      if (visited.has(category.id)) continue;
      visited.add(category.id);
      const hasChildren = (childrenByParent.get(category.id) || []).length > 0;
      rows.push({ category, level, hasChildren });
      if (!collapsedCategoryIds.has(category.id)) visit(category.id, level + 1);
    }
  };

  visit(null, 0);
  const isHiddenByCollapsedAncestor = (category) => {
    const seen = new Set([category.id]);
    let parentId = category.parentId;
    while (parentId && categoryById.has(parentId) && !seen.has(parentId)) {
      if (collapsedCategoryIds.has(parentId)) return true;
      seen.add(parentId);
      parentId = categoryById.get(parentId).parentId;
    }
    return false;
  };
  for (const category of categories) {
    if (!visited.has(category.id) && !isHiddenByCollapsedAncestor(category)) {
      visited.add(category.id);
      rows.push({ category, level: 0, hasChildren: (childrenByParent.get(category.id) || []).length > 0 });
    }
  }
  return rows;
}

function revealCategoryAncestors(categoryId) {
  let current = getCategory(categoryId);
  const seen = new Set();
  while (current?.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    state.collapsedCategoryIds.delete(current.parentId);
    current = getCategory(current.parentId);
  }
}

function getRootCategories() {
  return flattenCategoryTree(library.categories)
    .filter(({ level }) => level === 0)
    .map(({ category }) => category);
}

function getCategoryPath(categoryId) {
  const path = [];
  const seen = new Set();
  let current = getCategory(categoryId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? getCategory(current.parentId) : null;
  }
  return path;
}

function getChildCategories(categoryId) {
  return library.categories
    .filter((category) => category.parentId === categoryId)
    .sort((left, right) =>
      Number(left.sortOrder || 0) - Number(right.sortOrder || 0) ||
      left.name.localeCompare(right.name, "zh-Hans-CN")
    );
}

function renderFileList(container) {
  const docs = sortDocuments(filteredDocuments());
  if (docs.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i data-lucide="folder-open"></i>
        <h2>当前视图没有文档</h2>
        <p>添加文件、导入文件夹，或先创建一组演示数据体验 FileBuddy。</p>
        <div class="empty-actions">
          <button class="primary-button" type="button" data-empty-action="add">
            <i data-lucide="file-plus"></i><span>添加文件</span>
          </button>
          <button class="secondary-button" type="button" data-empty-action="folder">
            <i data-lucide="folder-search"></i><span>导入文件夹</span>
          </button>
          <button class="secondary-button" type="button" data-empty-action="demo">
            <i data-lucide="sparkles"></i><span>创建演示数据</span>
          </button>
        </div>
        <p class="empty-note">演示文件保存在 FileBuddy 用户数据目录，不会写入你的文档文件夹。</p>
      </div>
    `;
    return;
  }

  container.innerHTML = buildVersionCards(docs).map((docsInGroup) => {
    const group = getGroup(docsInGroup[0].groupId);
    const cardKey = group?.id || `solo:${docsInGroup[0].id}`;
    const collapsed = !state.expandedGroups.has(cardKey);
    const latest = latestDocument(docsInGroup);
    const missingCount = docsInGroup.filter((doc) => doc.status === "missing").length;
    return `
      <article class="version-group" data-group-id="${escapeHtml(group?.id || "")}">
        <header class="version-group-header">
          <button data-toggle-group="${escapeHtml(cardKey)}" type="button" title="${collapsed ? "展开文件列表" : "折叠文件列表"}">
            <i data-lucide="${collapsed ? "chevron-right" : "chevron-down"}"></i>
          </button>
          <h2>${escapeHtml(group ? group.name : docsInGroup[0].displayName)}</h2>
          <span class="version-group-meta">${docsInGroup.length} 个版本 · 最新 ${escapeHtml(formatDateTime(latest?.fileModifiedAt))}${missingCount ? ` · 缺失 ${missingCount}` : ""}</span>
          ${group ? `
            <button data-group-action="edit" data-group-id="${escapeHtml(group.id)}" type="button">
              <i data-lucide="settings-2"></i><span>版本组</span>
            </button>
          ` : ""}
        </header>
        ${collapsed ? "" : `<div class="file-rows">${docsInGroup.map(renderFileRow).join("")}</div>`}
      </article>
    `;
  }).join("");
}

function renderFileRow(doc) {
  const selected = state.selectedDocId === doc.id;
  const checked = state.compareIds.includes(doc.id);
  const expanded = state.expandedFileRows.has(doc.id);
  return `
    <div class="file-row ${selected ? "selected" : ""} ${expanded ? "expanded" : ""}" data-doc-id="${escapeHtml(doc.id)}" title="${escapeHtml(doc.physicalPath)}">
      <input type="checkbox" data-compare-id="${escapeHtml(doc.id)}" ${checked ? "checked" : ""} aria-label="加入对比 ${escapeHtml(doc.displayName)}">
      <span class="version-label">${escapeHtml(doc.versionLabel || "未标识")}</span>
      <div class="file-main">
        <span class="file-name">${escapeHtml(doc.displayName)}</span>
        <span class="file-detail-inline">
          <span class="status-cell">
            <span class="status-dot ${doc.status === "missing" ? "missing" : ""}"></span>
            ${doc.status === "missing" ? "缺失" : "正常"}
          </span>
          <span>${escapeHtml(formatDateTime(doc.fileModifiedAt))}</span>
          <span>${escapeHtml(formatSize(doc.fileSize))}</span>
          <span>${escapeHtml(doc.physicalPath)}</span>
        </span>
      </div>
      <div class="file-meta">
        <span class="file-modified">${escapeHtml(formatDateTime(doc.fileModifiedAt))}</span>
        <span class="file-size">${escapeHtml(formatSize(doc.fileSize))}</span>
        <span class="file-path">${escapeHtml(doc.physicalPath)}</span>
        <span class="status-cell">
          <span class="status-dot ${doc.status === "missing" ? "missing" : ""}"></span>
          ${doc.status === "missing" ? "缺失" : "正常"}
        </span>
      </div>
      <span class="row-actions">
        <button data-action="open" data-doc-id="${escapeHtml(doc.id)}" type="button" title="打开" aria-label="打开"><i data-lucide="external-link"></i></button>
        <button data-action="reveal" data-doc-id="${escapeHtml(doc.id)}" type="button" title="显示位置" aria-label="显示位置"><i data-lucide="folder-open"></i></button>
        <button data-action="copy" data-doc-id="${escapeHtml(doc.id)}" type="button" title="复制路径" aria-label="复制路径"><i data-lucide="copy"></i></button>
        <button data-action="details" data-doc-id="${escapeHtml(doc.id)}" type="button" title="详情" aria-label="详情"><i data-lucide="info"></i></button>
      </span>
      <button class="row-expand" data-toggle-file="${escapeHtml(doc.id)}" type="button" title="${expanded ? "收起详情" : "展开详情"}" aria-label="${expanded ? "收起详情" : "展开详情"}">
        <i data-lucide="${expanded ? "chevron-up" : "chevron-down"}"></i>
      </button>
    </div>
  `;
}

function renderDetails(container) {
  const doc = getDoc(state.selectedDocId);
  if (!doc) {
    container.innerHTML = `
      <div class="empty-details">
        <i data-lucide="file-search"></i>
        <h2>未选择文档</h2>
        <p>点击列表中的文件查看真实路径和版本信息。</p>
      </div>
    `;
    return;
  }

  const group = getGroup(doc.groupId);
  const groupDocs = getGroupDocuments(doc.groupId);
  const categoryChips = doc.categoryIds.map((id) => `<span class="chip">${escapeHtml(getCategoryName(id))}</span>`).join("");
  const tagChips = doc.tags.map((tag) => `<span class="chip">${escapeHtml(tag)}</span>`).join("");

  container.innerHTML = `
    <header class="details-header">
      <div class="details-title">
        <h2>${escapeHtml(doc.displayName)}</h2>
        <div class="details-subtitle">
          <span>${escapeHtml(doc.extension.toUpperCase() || "未知类型")}</span>
          <span>${escapeHtml(doc.sourceType === "folder" ? "文件夹导入" : doc.sourceType === "demo" ? "演示数据" : "手工添加")}</span>
          <span>${doc.status === "missing" ? "缺失" : "正常"}</span>
        </div>
      </div>
      <div class="details-header-actions">
        <button class="icon-button" data-action="open" data-doc-id="${escapeHtml(doc.id)}" title="打开" aria-label="打开"><i data-lucide="external-link"></i></button>
        <button class="icon-button" data-action="reveal" data-doc-id="${escapeHtml(doc.id)}" title="显示位置" aria-label="显示位置"><i data-lucide="folder-open"></i></button>
        <button class="icon-button" data-action="copy" data-doc-id="${escapeHtml(doc.id)}" title="复制路径" aria-label="复制路径"><i data-lucide="copy"></i></button>
      </div>
    </header>
    <div class="details-body">
      <section class="details-section">
        <h3>基础信息</h3>
        <dl class="detail-grid">
          <dt>文件名</dt><dd>${escapeHtml(doc.fileName)}</dd>
          <dt>版本</dt><dd>${escapeHtml(doc.versionLabel || "未标识")}</dd>
          <dt>修改时间</dt><dd>${escapeHtml(formatDateTime(doc.fileModifiedAt))}</dd>
          <dt>大小</dt><dd>${escapeHtml(formatSize(doc.fileSize))}</dd>
          <dt>最近打开</dt><dd>${escapeHtml(formatDateTime(doc.lastOpenedAt))}</dd>
        </dl>
      </section>
      <section class="details-section">
        <h3>真实路径</h3>
        <div class="path-box">${escapeHtml(doc.physicalPath)}</div>
        ${doc.status === "missing" ? '<button class="secondary-button full-width" data-action="rebind" data-doc-id="' + escapeHtml(doc.id) + '" type="button"><i data-lucide="link"></i><span>重新绑定路径</span></button>' : ""}
      </section>
      <section class="details-section">
        <h3>分类与标签</h3>
        <div class="chip-row">${categoryChips || '<span class="chip">未分类</span>'}</div>
        <div class="chip-row">${tagChips || '<span class="chip">无标签</span>'}</div>
      </section>
      <section class="details-section">
        <h3>备注</h3>
        <p class="note-box">${escapeHtml(doc.note || "暂无备注")}</p>
      </section>
      ${group ? `
        <section class="details-section">
          <h3>版本组：${escapeHtml(group.name)}</h3>
          <div class="version-list">
            ${groupDocs.map((item) => `
              <button class="version-item ${item.id === doc.id ? "active" : ""}" data-action="details" data-doc-id="${escapeHtml(item.id)}" type="button">
                <span>${escapeHtml(item.versionLabel || "未标识")}</span>
                <strong>${escapeHtml(item.displayName)}</strong>
                <span>${escapeHtml(formatDateTime(item.fileModifiedAt))}</span>
              </button>
            `).join("")}
          </div>
        </section>
      ` : ""}
      <div class="details-actions">
        <button class="secondary-button" data-action="edit" data-doc-id="${escapeHtml(doc.id)}" type="button"><i data-lucide="pencil"></i><span>编辑</span></button>
        <button class="secondary-button" data-action="remind" data-doc-id="${escapeHtml(doc.id)}" type="button"><i data-lucide="bell-plus"></i><span>提醒</span></button>
        <button class="secondary-button" data-action="remove" data-doc-id="${escapeHtml(doc.id)}" type="button"><i data-lucide="trash-2"></i><span>移除索引</span></button>
      </div>
    </div>
  `;
}

function renderBookshelfHome() {
  const activeReminders = getActiveReminders();
  const stickyNotes = getStickyNotes();
  const boxes = getRootCategories().map((category) => {
    const docs = library.documents.filter((doc) => matchesCategory(doc, category.id));
    const childCount = getCategoryDescendantIds(category.id).size - 1;
    const latest = latestDocument(docs);
    return `
      <button class="bookshelf-box" data-category-id="${escapeHtml(category.id)}" type="button" style="--box-color:${escapeHtml(category.color)}">
        <span class="box-icon"><i data-lucide="${escapeHtml(category.icon || "folder")}"></i></span>
        <span class="box-name">${escapeHtml(category.name)}</span>
        <span class="box-meta">${docs.length} 个文件 · ${countGroups(category.id)} 个版本组${childCount ? ` · ${childCount} 个子分类` : ""}</span>
        <span class="box-footer">
          <span>最新 ${escapeHtml(formatDateTime(latest?.fileModifiedAt))}</span>
          <span class="box-foot-badges">
            ${countMissing(category.id) ? `<span class="box-badge">缺失 ${countMissing(category.id)}</span>` : ""}
            ${countRemindersForCategory(category.id) ? `<span class="box-alert">待办 ${countRemindersForCategory(category.id)}</span>` : ""}
          </span>
        </span>
      </button>
    `;
  }).join("");

  const systemBoxes = systemCategories.slice(0, 3).map((category) => `
    <button class="bookshelf-box" data-category-id="${escapeHtml(category.id)}" type="button" style="--box-color:#8b8f77">
      <span class="box-icon"><i data-lucide="${escapeHtml(category.icon)}"></i></span>
      <span class="box-name">${escapeHtml(category.name)}</span>
      <span class="box-meta">${countDocuments(category.id)} 个文件</span>
      <span class="box-footer"><span>系统视图</span>${countMissing(category.id) ? `<span class="box-badge">缺失 ${countMissing(category.id)}</span>` : ""}</span>
    </button>
  `).join("");

  const reminderBox = `
    <button class="bookshelf-box reminder-box" data-open-reminders="1" type="button">
      <span class="reminder-paperclip" aria-hidden="true"></span>
      <span class="box-icon"><i data-lucide="bell"></i></span>
      <span class="box-name">待办提醒</span>
      <span class="box-meta">${activeReminders.length} 条未完成</span>
      <span class="reminder-preview">
        ${activeReminders.slice(0, 2).map((reminder) => `<span class="reminder-preview-item">${escapeHtml(reminder.text)}</span>`).join("")}
        ${activeReminders.length === 0 ? '<span class="reminder-preview-item muted">暂无待办</span>' : ""}
      </span>
    </button>
  `;

  const stickyNoteBox = `
    <button class="bookshelf-box sticky-note-box" data-open-sticky-notes="1" type="button">
      <span class="sticky-note-tape" aria-hidden="true"></span>
      <span class="box-icon"><i data-lucide="sticky-note"></i></span>
      <span class="box-name">灵感便签</span>
      <span class="box-meta">${stickyNotes.length} 张便签 · 文字与涂鸦</span>
      <span class="sticky-note-preview">
        ${stickyNotes.slice(0, 2).map((note) => `<span class="sticky-note-preview-item">${escapeHtml(note.title || stickyNotePreview(note))}</span>`).join("")}
        ${stickyNotes.length === 0 ? '<span class="sticky-note-preview-item muted">记下问题、随笔或随手画几笔</span>' : ""}
      </span>
    </button>
  `;

  bookshelfHome.innerHTML = `
    <div class="bookcase">
      ${reminderBox}
      ${stickyNoteBox}
      ${boxes || '<div class="bookshelf-empty-box">还没有自定义分类<br>点击右上角新建分类</div>'}
      ${systemBoxes}
    </div>
  `;
}

function renderBookshelfDetailHeader() {
  const docs = library.documents.filter((doc) => matchesCategory(doc, state.activeCategoryId));
  const latest = latestDocument(docs);
  const categoryPath = getCategoryPath(state.activeCategoryId);
  const childCategories = getChildCategories(state.activeCategoryId);
  const categoryTree = categoryPath.length ? `
    <div class="bookshelf-category-tree">
      <span class="tree-label">层级</span>
      ${categoryPath.map((category, index) => `
        ${index ? '<i data-lucide="chevron-right" aria-hidden="true"></i>' : ""}
        <button class="tree-item ${category.id === state.activeCategoryId ? "active" : ""}"
                data-bookshelf-category="${escapeHtml(category.id)}"
                style="--tree-color:${escapeHtml(category.color)}"
                type="button">${escapeHtml(category.name)}</button>
      `).join("")}
      ${childCategories.length ? '<i data-lucide="chevron-right" aria-hidden="true"></i>' : ""}
      ${childCategories.map((category) => `
        <button class="tree-item child"
                data-bookshelf-category="${escapeHtml(category.id)}"
                style="--tree-color:${escapeHtml(category.color)}"
                type="button">${escapeHtml(category.name)}</button>
      `).join("")}
    </div>
  ` : "";
  bookshelfDetailHeader.innerHTML = `
    <button class="icon-button" data-bookshelf-back="1" type="button" title="返回书柜" aria-label="返回书柜"><i data-lucide="arrow-left"></i></button>
    <div class="bookshelf-detail-title">
      <h2>${escapeHtml(getCategoryName(state.activeCategoryId))}</h2>
      <p>${docs.length} 个文件 · ${countGroups(state.activeCategoryId)} 个版本组 · 最新 ${escapeHtml(formatDateTime(latest?.fileModifiedAt))}</p>
      ${categoryTree}
    </div>
    <div class="bookshelf-detail-actions">
      <button class="icon-button" data-detail-action="check" type="button" title="检查状态" aria-label="检查状态"><i data-lucide="refresh-cw"></i></button>
      <button class="icon-button" data-detail-action="add" type="button" title="添加文件" aria-label="添加文件"><i data-lucide="file-plus"></i></button>
    </div>
  `;
}

async function refreshLibrary(nextLibrary = null) {
  library = nextLibrary || await api.loadLibrary();
  searchContext = window.FileBuddySearch.createSearchContext(library);
  if (!getDoc(state.selectedDocId) && library.documents.length > 0) {
    state.selectedDocId = latestDocument(library.documents)?.id || library.documents[0].id;
  }
  if (!getDoc(state.selectedDocId)) state.selectedDocId = null;
  render();
}

async function persistSetting(key, value) {
  library.settings = await api.setSettings({ [key]: value });
  return library.settings;
}

async function setViewMode(mode) {
  if (!["classic", "bookshelf"].includes(mode)) return;
  state.viewMode = mode;
  await persistSetting("viewMode", mode);
  if (mode === "bookshelf") {
    bookshelfSearchInput.value = state.search;
    bookshelfStatusFilter.value = state.statusFilter;
  } else {
    searchInput.value = state.search;
  }
  render();
}

async function toggleTheme() {
  state.theme = state.theme === "light" ? "dark" : "light";
  await persistSetting("theme", state.theme);
  render();
}

async function openDocument(id) {
  const doc = getDoc(id);
  if (!doc) return;
  try {
    const nextLibrary = await api.openDocument(id);
    await refreshLibrary(nextLibrary);
    showToast(`已打开：${doc.displayName}`, "external-link");
  } catch (error) {
    showToast(error.message, "file-x");
    await refreshLibrary();
  }
}

async function revealDocument(id) {
  try {
    await api.revealDocument(id);
    showToast("已在资源管理器中定位", "folder-open");
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

async function copyPath(id) {
  try {
    await api.copyDocumentPath(id);
    showToast("路径已复制", "copy");
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

async function checkCurrentDocuments() {
  const categoryIds = state.activeCategoryId.startsWith("cat-") ? [state.activeCategoryId] : null;
  try {
    showToast("正在检查文件状态", "refresh-cw");
    const nextLibrary = await api.checkDocuments(categoryIds);
    await refreshLibrary(nextLibrary);
    showToast("状态检查完成", "check-circle");
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

function formatBackupSize(size) {
  return formatSize(size);
}

async function openMaintenanceModal() {
  let backups = [];
  try {
    backups = await api.listBackups();
  } catch (error) {
    showToast(error.message, "alert-circle");
  }

  modalLayer.innerHTML = `
    <div class="modal maintenance-modal">
      <header class="modal-header">
        <div>
          <h2>备份与导出</h2>
          <p class="modal-subtitle">导出只复制索引数据；恢复备份前会保留当前数据库快照。</p>
        </div>
        <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
      </header>
      <section class="maintenance-section">
        <h3>导出索引</h3>
        <p>JSON 保留分类、版本组、待办和便签；CSV 适合用 Excel 查看文档清单。</p>
        <div class="maintenance-actions">
          <button class="secondary-button" data-maintenance-action="export-json" type="button">
            <i data-lucide="file-json"></i><span>导出 JSON</span>
          </button>
          <button class="secondary-button" data-maintenance-action="export-csv" type="button">
            <i data-lucide="file-spreadsheet"></i><span>导出 CSV</span>
          </button>
        </div>
      </section>
      <section class="maintenance-section">
        <h3>自动备份</h3>
        ${backups.length === 0 ? `
          <p class="maintenance-empty">还没有可用备份。FileBuddy 每天首次启动时会自动保留最近 7 份。</p>
        ` : `
          <div class="maintenance-list">
            ${backups.map((backup) => `
              <article class="maintenance-row">
                <div>
                  <strong>备份 ${backup.index}</strong>
                  <span>${escapeHtml(formatDateTime(backup.modifiedAt))} · ${formatBackupSize(backup.size)}</span>
                </div>
                <button class="secondary-button" data-restore-backup="${escapeHtml(backup.path)}" type="button">
                  <i data-lucide="rotate-ccw"></i><span>恢复</span>
                </button>
              </article>
            `).join("")}
          </div>
        `}
      </section>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();
}

async function exportLibrary(format) {
  try {
    const result = await api.exportLibrary({ format });
    if (!result) return;
    closeModal();
    showToast(`已导出 ${result.counts.documents} 个文档：${result.path}`, "download");
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

async function restoreBackup(backupPath) {
  if (!backupPath || !confirm("确定恢复这份备份吗？当前索引会被替换，磁盘上的源文件不会变化。")) return;
  try {
    showToast("正在恢复备份", "rotate-ccw");
    const result = await api.restoreBackup({ backupPath });
    await refreshLibrary(result.library);
    searchContext = window.FileBuddySearch.createSearchContext(library);
    closeModal();
    showToast("备份已恢复，当前数据快照已保留", "check-circle");
  } catch (error) {
    showToast(error.message, "alert-circle");
    await refreshLibrary();
  }
}

async function addFilesFromDialog() {
  try {
    const paths = await api.selectFile();
    if (paths.length === 0) return;
    if (paths.length === 1) {
      openAddDocumentModal(paths[0]);
    } else {
      openImportConfirmModal({ title: "批量添加文件", paths, sourceType: "manual" });
    }
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

async function importFolderFromDialog() {
  try {
    const folder = await api.selectFolder();
    if (!folder) return;
    showToast("正在扫描文件夹", "folder-search");
    const result = await api.scanFolder({ folder, maxFiles: 20000 });
    if (result.count === 0) {
      showToast("该文件夹内没有支持的文档", "folder-x");
      return;
    }
    openImportConfirmModal({
      title: "导入文件夹",
      paths: result.files.map((info) => info.path),
      sourceType: "folder",
      folder: result.folder
    });
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

function categoryOptions(selectedId = null) {
  if (selectedId === null) {
    selectedId = state.activeCategoryId.startsWith("cat-") ? state.activeCategoryId : "general";
  }
  return library.categories.map((category) => `
    <option value="${escapeHtml(category.id)}" ${category.id === selectedId ? "selected" : ""}>${escapeHtml(category.name)}</option>
  `).join("");
}

function groupOptions(selectedId = "", includeEmpty = true) {
  const options = library.groups.map((group) => `
    <option value="${escapeHtml(group.id)}" ${group.id === selectedId ? "selected" : ""}>${escapeHtml(group.name)}（${getGroupDocuments(group.id).length} 个版本）</option>
  `).join("");
  return includeEmpty ? `<option value="" ${selectedId ? "" : "selected"}>不加入版本组</option>${options}` : options;
}

function openAddDocumentModal(filePath) {
  const fileName = filePath.split(/[\\/]/).pop() || filePath;
  const displayName = fileName.replace(/\.[^.]+$/, "");
  modalLayer.innerHTML = `
    <div class="modal">
      <header class="modal-header">
        <h2>添加本地文件</h2>
        <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
      </header>
      <form class="form-grid" id="addDocumentForm">
        <div class="form-row"><label for="displayName">展示名称</label><input id="displayName" required value="${escapeHtml(displayName)}"></div>
        <div class="form-row"><label for="physicalPath">真实路径</label><input id="physicalPath" readonly value="${escapeHtml(filePath)}"></div>
        <div class="form-row"><label for="versionLabel">版本标识</label><input id="versionLabel" placeholder="例如 V3、终版、2026-12"></div>
        <div class="form-row"><label for="categoryId">分类</label><select id="categoryId">${categoryOptions()}</select></div>
        <div class="form-row"><label for="groupId">版本组</label><select id="groupId">${groupOptions()}</select></div>
        <div class="form-row"><label for="tags">标签</label><input id="tags" placeholder="用逗号分隔"></div>
        <div class="form-row"><label for="note">备注</label><textarea id="note" placeholder="记录这一版的关键变化"></textarea></div>
        <div class="modal-actions">
          <button class="secondary-button" id="cancelModalBtn" type="button"><i data-lucide="x"></i><span>取消</span></button>
          <button class="primary-button" type="submit"><i data-lucide="check"></i><span>添加</span></button>
        </div>
      </form>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();

  document.getElementById("addDocumentForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      paths: [filePath],
      categoryIds: [document.getElementById("categoryId").value],
      tags: splitTags(document.getElementById("tags").value),
      groupId: document.getElementById("groupId").value || null,
      versionLabel: document.getElementById("versionLabel").value.trim(),
      displayName: document.getElementById("displayName").value.trim(),
      note: document.getElementById("note").value.trim()
    };
    await importDocuments(payload);
  });
}

function openImportConfirmModal({ title, paths, sourceType, folder = "" }) {
  modalLayer.innerHTML = `
    <div class="modal">
      <header class="modal-header">
        <h2>${escapeHtml(title)}</h2>
        <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
      </header>
      <form class="form-grid" id="importConfirmForm">
        <div class="form-row"><label>将导入文件</label><div class="path-box">${escapeHtml(folder ? `${folder}\n共 ${paths.length} 个支持的文档` : paths.join("\n"))}</div></div>
        <div class="form-row"><label for="batchCategoryId">默认分类</label><select id="batchCategoryId">${categoryOptions()}</select></div>
        <div class="form-row"><label for="batchTags">标签</label><input id="batchTags" placeholder="用逗号分隔，可为空"></div>
        <div class="modal-actions">
          <button class="secondary-button" id="cancelModalBtn" type="button"><i data-lucide="x"></i><span>取消</span></button>
          <button class="primary-button" type="submit"><i data-lucide="download"></i><span>导入 ${paths.length} 个</span></button>
        </div>
      </form>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();

  document.getElementById("importConfirmForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    await importDocuments({
      paths,
      categoryIds: [document.getElementById("batchCategoryId").value],
      tags: splitTags(document.getElementById("batchTags").value),
      groupId: null,
      sourceType
    });
  });
}

async function importDocuments(payload) {
  if (state.busy) return;
  state.busy = true;
  showToast("正在写入本地索引", "database");
  try {
    const result = await api.importDocuments(payload);
    closeModal();
    await refreshLibrary(result.library);
    const createdCount = result.imported.filter((item) => item.created).length;
    showToast(`导入完成：新增 ${createdCount}，更新 ${result.imported.length - createdCount}，跳过 ${result.skipped.length}`, "check-circle");
    if (library.settings.autoGroupSuggestions === "true") {
      await openVersionSuggestions(false);
    }
  } catch (error) {
    showToast(error.message, "alert-circle");
  } finally {
    state.busy = false;
  }
}

async function dismissOnboarding() {
  await persistSetting("onboardingDismissed", "true");
}

async function createDemoDataFromOnboarding() {
  if (state.busy) return;
  state.busy = true;
  showToast("正在创建演示数据", "sparkles");
  try {
    const result = await api.createDemoData();
    await refreshLibrary(result.library);
    state.activeCategoryId = "all";
    state.selectedDocId = latestDocument(library.documents)?.id || null;
    await dismissOnboarding();
    render();
    showToast(result.created ? "演示数据已创建" : "演示数据已存在", "check-circle");
  } catch (error) {
    showToast(error.message, "alert-circle");
  } finally {
    state.busy = false;
  }
}

function openFirstRunOnboarding() {
  if (library.documents.length > 0 || library.settings.onboardingDismissed === "true") return;

  modalLayer.innerHTML = `
    <div class="modal onboarding-modal">
      <header class="modal-header">
        <div>
          <h2>欢迎使用 FileBuddy</h2>
          <p class="modal-subtitle">先把常用的深层路径文档放进本地索引，之后搜索和打开都会更快。</p>
        </div>
        <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
      </header>
      <div class="onboarding-options">
        <button class="onboarding-option" type="button" data-onboarding-action="add">
          <span class="onboarding-option-icon"><i data-lucide="file-plus"></i></span>
          <strong>添加我的文件</strong>
          <span>从磁盘选择一个或多个真实文档</span>
        </button>
        <button class="onboarding-option" type="button" data-onboarding-action="folder">
          <span class="onboarding-option-icon"><i data-lucide="folder-search"></i></span>
          <strong>导入文件夹</strong>
          <span>批量索引一个项目或资料目录</span>
        </button>
        <button class="onboarding-option" type="button" data-onboarding-action="demo">
          <span class="onboarding-option-icon"><i data-lucide="sparkles"></i></span>
          <strong>创建演示数据</strong>
          <span>体验分类、搜索和版本组</span>
        </button>
      </div>
      <div class="modal-actions onboarding-actions">
        <button class="secondary-button" type="button" data-onboarding-action="skip">
          <i data-lucide="x"></i><span>稍后再说</span>
        </button>
      </div>
      <p class="onboarding-note">演示数据只包含通用示例文件，保存在 FileBuddy 用户数据目录；FileBuddy 不会移动、复制或修改你的真实文档。</p>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();

  modalLayer.querySelectorAll("[data-onboarding-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.onboardingAction;
      if (action === "add") {
        await dismissOnboarding();
        closeModal();
        await addFilesFromDialog();
      } else if (action === "folder") {
        await dismissOnboarding();
        closeModal();
        await importFolderFromDialog();
      } else if (action === "demo") {
        await createDemoDataFromOnboarding();
        closeModal();
      } else if (action === "skip") {
        await dismissOnboarding();
        closeModal();
      }
    });
  });
}

function splitTags(value) {
  return String(value || "").split(/[,，]/).map((tag) => tag.trim()).filter(Boolean);
}

function openCategoryModal(category = null, parentCategory = null) {
  const isEdit = Boolean(category);
  const defaultParentId = isEdit
    ? category?.parentId || ""
    : parentCategory?.id || getCategory(state.activeCategoryId)?.id || "";
  const parentOptions = [
    '<option value="">无上级分类</option>',
    ...library.categories.filter((item) => item.id !== category?.id).map((item) =>
      `<option value="${escapeHtml(item.id)}" ${defaultParentId === item.id ? "selected" : ""}>${escapeHtml(item.name)}</option>`
    )
  ].join("");
  modalLayer.innerHTML = `
    <div class="modal">
      <header class="modal-header">
        <h2>${isEdit ? "编辑分类" : (parentCategory ? "新建子分类" : "新建分类")}</h2>
        <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
      </header>
      <form class="form-grid" id="categoryForm">
        <div class="form-row"><label for="categoryName">分类名称</label><input id="categoryName" required maxlength="30" value="${escapeHtml(category?.name || "")}"></div>
        <div class="form-row"><label for="categoryColor">颜色</label><input id="categoryColor" type="color" value="${escapeHtml(category?.color || "#4f8074")}"></div>
        <div class="form-row"><label for="categoryParent">上级分类</label><select id="categoryParent">${parentOptions}</select></div>
        <div class="form-row"><label for="categoryNote">备注</label><textarea id="categoryNote">${escapeHtml(category?.note || "")}</textarea></div>
        <div class="modal-actions">
          ${isEdit ? '<button class="danger-button" id="deleteCategoryBtn" type="button"><i data-lucide="trash-2"></i><span>删除</span></button>' : ""}
          <button class="secondary-button" id="cancelModalBtn" type="button"><i data-lucide="x"></i><span>取消</span></button>
          <button class="primary-button" type="submit"><i data-lucide="check"></i><span>${isEdit ? "保存" : "创建"}</span></button>
        </div>
      </form>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();

  document.getElementById("categoryForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      name: document.getElementById("categoryName").value.trim(),
      color: document.getElementById("categoryColor").value,
      parentId: document.getElementById("categoryParent").value || null,
      note: document.getElementById("categoryNote").value.trim()
    };
    try {
      if (isEdit) {
        await api.updateCategory({ id: category.id, changes: payload });
      } else {
        const created = await api.createCategory(payload);
        state.activeCategoryId = created.id;
        revealCategoryAncestors(created.id);
        await persistSetting("lastCategoryId", created.id);
      }
      closeModal();
      await refreshLibrary();
      showToast(isEdit ? "分类已保存" : `已创建分类：${payload.name}`, "folder-check");
    } catch (error) {
      showToast(error.message, "alert-circle");
    }
  });

  if (isEdit) {
    document.getElementById("deleteCategoryBtn").addEventListener("click", async () => {
      if (!confirm(`删除分类“${category.name}”？只会解除关联，不会删除文件。`)) return;
      try {
        const nextLibrary = await api.deleteCategory(category.id);
        if (state.activeCategoryId === category.id) state.activeCategoryId = "all";
        closeModal();
        await refreshLibrary(nextLibrary);
        showToast("分类已删除", "trash-2");
      } catch (error) {
        showToast(error.message, "alert-circle");
      }
    });
  }
}

function openDocumentEditModal(id) {
  const doc = getDoc(id);
  if (!doc) return;
  const categoryCheckboxes = library.categories.map((category) => `
    <label class="checkbox-row">
      <input type="checkbox" name="editCategories" value="${escapeHtml(category.id)}" ${doc.categoryIds.includes(category.id) ? "checked" : ""}>
      <span>${escapeHtml(category.name)}</span>
    </label>
  `).join("");
  modalLayer.innerHTML = `
    <div class="modal">
      <header class="modal-header">
        <h2>编辑文档条目</h2>
        <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
      </header>
      <form class="form-grid" id="editDocumentForm">
        <div class="form-row"><label for="editDisplayName">展示名称</label><input id="editDisplayName" required value="${escapeHtml(doc.displayName)}"></div>
        <div class="form-row"><label for="editVersion">版本标识</label><input id="editVersion" value="${escapeHtml(doc.versionLabel || "")}"></div>
        <div class="form-row"><label>分类</label><div class="checkbox-grid">${categoryCheckboxes}</div></div>
        <div class="form-row"><label for="editTags">标签</label><input id="editTags" value="${escapeHtml(doc.tags.join(", "))}"></div>
        <div class="form-row"><label for="editGroup">版本组</label><select id="editGroup">${groupOptions(doc.groupId)}</select></div>
        <div class="form-row"><label for="editNote">备注</label><textarea id="editNote">${escapeHtml(doc.note || "")}</textarea></div>
        <div class="modal-actions">
          <button class="secondary-button" id="cancelModalBtn" type="button"><i data-lucide="x"></i><span>取消</span></button>
          <button class="primary-button" type="submit"><i data-lucide="check"></i><span>保存</span></button>
        </div>
      </form>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();

  document.getElementById("editDocumentForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const categoryIds = [...modalLayer.querySelectorAll('input[name="editCategories"]:checked')].map((input) => input.value);
    if (categoryIds.length === 0) {
      showToast("请至少选择一个分类", "alert-circle");
      return;
    }
    try {
      const nextLibrary = await api.updateDocument({
        id,
        changes: {
          displayName: document.getElementById("editDisplayName").value.trim(),
          versionLabel: document.getElementById("editVersion").value.trim(),
          note: document.getElementById("editNote").value.trim(),
          tags: splitTags(document.getElementById("editTags").value),
          categoryIds,
          groupId: document.getElementById("editGroup").value || null
        }
      });
      closeModal();
      await refreshLibrary(nextLibrary);
      showToast("文档条目已保存", "check-circle");
    } catch (error) {
      showToast(error.message, "alert-circle");
    }
  });
}

function openGroupEditModal(groupId) {
  const group = getGroup(groupId);
  if (!group) return;
  const documentCheckboxes = library.documents.map((doc) => `
    <label class="checkbox-row">
      <input type="checkbox" name="groupDocuments" value="${escapeHtml(doc.id)}" ${doc.groupId === groupId ? "checked" : ""}>
      <span>${escapeHtml(doc.displayName)} · ${escapeHtml(doc.versionLabel || "未标识")}</span>
    </label>
  `).join("");
  modalLayer.innerHTML = `
    <div class="modal">
      <header class="modal-header">
        <h2>编辑版本组</h2>
        <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
      </header>
      <form class="form-grid" id="editGroupForm">
        <div class="form-row"><label for="groupName">版本组名称</label><input id="groupName" required value="${escapeHtml(group.name)}"></div>
        <div class="form-row"><label>成员文件</label><div class="checkbox-grid tall">${documentCheckboxes}</div></div>
        <div class="modal-actions">
          <button class="danger-button" id="deleteGroupBtn" type="button"><i data-lucide="trash-2"></i><span>删除版本组</span></button>
          <button class="secondary-button" id="cancelModalBtn" type="button"><i data-lucide="x"></i><span>取消</span></button>
          <button class="primary-button" type="submit"><i data-lucide="check"></i><span>保存</span></button>
        </div>
      </form>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();

  document.getElementById("editGroupForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const documentIds = [...modalLayer.querySelectorAll('input[name="groupDocuments"]:checked')].map((input) => input.value);
    if (documentIds.length === 0) {
      showToast("版本组至少需要一个文件", "alert-circle");
      return;
    }
    try {
      const nextLibrary = await api.updateVersionGroup({
        id: groupId,
        changes: {
          name: document.getElementById("groupName").value.trim(),
          documentIds
        }
      });
      closeModal();
      await refreshLibrary(nextLibrary);
      showToast("版本组已保存", "check-circle");
    } catch (error) {
      showToast(error.message, "alert-circle");
    }
  });

  document.getElementById("deleteGroupBtn").addEventListener("click", async () => {
    if (!confirm(`删除版本组“${group.name}”？文件条目会保留。`)) return;
    try {
      const nextLibrary = await api.deleteVersionGroup(groupId);
      closeModal();
      await refreshLibrary(nextLibrary);
      showToast("版本组已删除", "trash-2");
    } catch (error) {
      showToast(error.message, "alert-circle");
    }
  });
}

async function openVersionSuggestions(notifyWhenEmpty = true) {
  try {
    const suggestions = await api.suggestVersionGroups();
    if (suggestions.length === 0) {
      if (notifyWhenEmpty) showToast("暂无新的版本组建议", "info");
      return;
    }
    modalLayer.innerHTML = `
      <div class="modal">
        <header class="modal-header">
          <h2>版本组建议</h2>
          <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
        </header>
        <p class="modal-note">建议不会自动生效，确认后才会写入版本组。</p>
        <div class="suggestion-list">
          ${suggestions.map((suggestion, index) => `
            <article class="suggestion-item">
              <div class="suggestion-main">
                <strong>${escapeHtml(suggestion.name)}</strong>
                <span>${escapeHtml(suggestion.reason)} · ${suggestion.documentIds.length} 个文件</span>
                <ul>${suggestion.documentIds.map((id) => `<li>${escapeHtml(getDoc(id)?.displayName || id)}</li>`).join("")}</ul>
              </div>
              <button class="primary-button" data-create-suggestion="${index}" type="button"><i data-lucide="git-merge"></i><span>创建</span></button>
            </article>
          `).join("")}
        </div>
      </div>
    `;
    modalLayer.classList.remove("hidden");
    refreshIcons();
    bindCommonModalClose();
    modalLayer.dataset.suggestions = JSON.stringify(suggestions);
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

async function createSuggestion(index) {
  try {
    const suggestions = JSON.parse(modalLayer.dataset.suggestions || "[]");
    const suggestion = suggestions[index];
    if (!suggestion) return;
    const result = await api.createVersionGroup({
      name: suggestion.name,
      documentIds: suggestion.documentIds,
      ruleSource: "suggestion"
    });
    await refreshLibrary(result.library);
    showToast(`已创建版本组：${suggestion.name}`, "git-branch");
    suggestions.splice(index, 1);
    if (suggestions.length === 0) closeModal();
    else await openVersionSuggestions(false);
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

function stickyNoteColorButtons(selectedColor) {
  const selected = normalizeStickyNoteColor(selectedColor);
  return stickyNoteColors.map((color) => `
    <button class="sticky-color-swatch ${color === selected ? "active" : ""}"
            data-note-color="${escapeHtml(color)}"
            style="--swatch-color:${escapeHtml(color)}"
            type="button"
            title="使用 ${escapeHtml(color)} 纸张"
            aria-label="使用 ${escapeHtml(color)} 纸张"></button>
  `).join("");
}

function stickyNoteListMarkup(notes, activeNoteId) {
  if (notes.length === 0) {
    return '<div class="sticky-note-list-empty">还没有便签</div>';
  }
  return notes.map((note) => {
    const color = normalizeStickyNoteColor(note.color);
    return `
      <button class="sticky-note-list-item ${note.id === activeNoteId ? "active" : ""}"
              data-sticky-note-id="${escapeHtml(note.id)}"
              style="--note-color:${escapeHtml(color)}"
              type="button">
        <span class="sticky-note-list-heading">
          <strong class="sticky-note-list-title">${escapeHtml(note.title || "未命名便签")}</strong>
          ${Number(note.pinned) ? '<i data-lucide="pin"></i>' : ""}
        </span>
        <span class="sticky-note-list-preview">${escapeHtml(stickyNotePreview(note))}</span>
        <span class="sticky-note-list-time">${escapeHtml(formatDateTime(note.updatedAt))}</span>
      </button>
    `;
  }).join("");
}

function stickyNoteEditorMarkup(note) {
  const color = normalizeStickyNoteColor(note.color);
  return `
    <section class="sticky-note-editor" style="--note-color:${escapeHtml(color)}">
      <header class="sticky-note-editor-header">
        <div>
          <span class="sticky-note-editor-label"><i data-lucide="sticky-note"></i><span>便签</span></span>
          <span class="sticky-note-save-state" id="stickyNoteSaveState">已保存</span>
        </div>
        <span class="sticky-note-date">${escapeHtml(formatDateTime(note.updatedAt))}</span>
      </header>
      <input class="sticky-note-title-input"
             id="stickyNoteTitle"
             maxlength="80"
             value="${escapeHtml(note.title)}"
             placeholder="便签标题"
             aria-label="便签标题">
      <textarea class="sticky-note-content"
                id="stickyNoteContent"
                placeholder="记下问题、想法、随笔或待确认事项……"
                aria-label="便签内容">${escapeHtml(note.content)}</textarea>
      <section class="sticky-doodle-section" aria-label="便签涂鸦">
        <div class="sticky-doodle-toolbar">
          <button class="icon-button active" data-note-tool="pen" type="button" title="画笔" aria-label="画笔"><i data-lucide="pencil"></i></button>
          <button class="icon-button" data-note-tool="eraser" type="button" title="橡皮" aria-label="橡皮"><i data-lucide="eraser"></i></button>
          <button class="icon-button" data-note-action="undo" type="button" title="撤销上一笔" aria-label="撤销上一笔"><i data-lucide="undo-2"></i></button>
          <button class="icon-button" data-note-action="clear" type="button" title="清空涂鸦" aria-label="清空涂鸦"><i data-lucide="trash-2"></i></button>
          <button class="icon-button doodle-focus-toggle" data-note-action="toggle-doodle-focus" type="button" title="放大涂鸦区" aria-label="放大涂鸦区" aria-pressed="false"><i data-lucide="maximize-2"></i></button>
          <span class="sticky-doodle-divider"></span>
          ${stickyNoteColorButtons(color)}
        </div>
        <div class="sticky-canvas-wrap">
          <canvas id="stickyNoteCanvas" aria-label="便签涂鸦画布"></canvas>
        </div>
      </section>
      <footer class="sticky-note-editor-actions">
        <label class="sticky-pin-toggle">
          <input id="stickyNotePinned" type="checkbox" ${Number(note.pinned) ? "checked" : ""}>
          <span><i data-lucide="pin"></i>置顶</span>
        </label>
        <button class="danger-button" data-note-action="delete" type="button"><i data-lucide="trash-2"></i><span>删除便签</span></button>
        <button class="primary-button" data-note-action="save" type="button"><i data-lucide="save"></i><span>保存便签</span></button>
      </footer>
    </section>
  `;
}

function setupStickyNoteEditor(note, modal) {
  const editor = modal.querySelector(".sticky-note-editor");
  const titleInput = document.getElementById("stickyNoteTitle");
  const contentInput = document.getElementById("stickyNoteContent");
  const pinnedInput = document.getElementById("stickyNotePinned");
  const saveState = document.getElementById("stickyNoteSaveState");
  const saveButton = editor.querySelector('[data-note-action="save"]');
  const canvas = document.getElementById("stickyNoteCanvas");
  const canvasWrap = editor.querySelector(".sticky-canvas-wrap");
  const focusToggle = editor.querySelector('[data-note-action="toggle-doodle-focus"]');
  const context = canvas.getContext("2d");
  let strokes = (Array.isArray(note.drawingJson) ? note.drawingJson : [])
    .map((stroke) => ({
      color: String(stroke?.color || "#5b4636"),
      size: Math.max(1, Math.min(12, Number(stroke?.size) || 3)),
      points: (Array.isArray(stroke?.points) ? stroke.points : [])
        .map((point) => ({
          x: Math.max(0, Math.min(1, Number(point?.x))),
          y: Math.max(0, Math.min(1, Number(point?.y)))
        }))
        .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    }))
    .filter((stroke) => stroke.points.length > 0);
  let activeStroke = null;
  let activePointerId = null;
  let tool = "pen";
  let dirty = false;
  let saving = false;
  let resizeFrame = null;

  function setDirty(value) {
    dirty = value;
    if (saveState) saveState.textContent = dirty ? "未保存" : "已保存";
    saveState?.classList.toggle("dirty", dirty);
  }

  function canvasMetrics() {
    const rect = canvas.getBoundingClientRect();
    return {
      rect,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height)
    };
  }

  function drawStroke(stroke) {
    if (!stroke.points.length) return;
    const { width, height } = canvasMetrics();
    context.beginPath();
    stroke.points.forEach((point, index) => {
      const x = point.x * width;
      const y = point.y * height;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.size;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke();
  }

  function redrawCanvas() {
    const { rect, width, height } = canvasMetrics();
    const ratio = window.devicePixelRatio || 1;
    const targetWidth = Math.max(1, Math.round(width * ratio));
    const targetHeight = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, rect.width, rect.height);
    strokes.forEach(drawStroke);
  }

  function setDoodleFocus(enabled) {
    modal.classList.toggle("doodle-focus", enabled);
    focusToggle.classList.toggle("active", enabled);
    focusToggle.setAttribute("aria-pressed", String(enabled));
    focusToggle.title = enabled ? "还原便签布局" : "放大涂鸦区";
    focusToggle.setAttribute("aria-label", focusToggle.title);
    focusToggle.innerHTML = `<i data-lucide="${enabled ? "minimize-2" : "maximize-2"}"></i>`;
    refreshIcons();
    requestAnimationFrame(redrawCanvas);
  }

  function pointFromEvent(event) {
    const { width, height } = canvasMetrics();
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / height))
    };
  }

  function pointToSegmentDistance(point, start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (dx === 0 && dy === 0) return Math.hypot(point.x - start.x, point.y - start.y);
    const t = Math.max(0, Math.min(1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)
    ));
    return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
  }

  function eraseAt(point) {
    const threshold = 14 / Math.max(1, Math.min(canvas.clientWidth, canvas.clientHeight));
    const before = strokes.length;
    strokes = strokes.filter((stroke) => !stroke.points.some((strokePoint, index) => {
      if (index === 0) return Math.hypot(point.x - strokePoint.x, point.y - strokePoint.y) <= threshold;
      return pointToSegmentDistance(point, stroke.points[index - 1], strokePoint) <= threshold;
    }));
    if (strokes.length !== before) {
      setDirty(true);
      redrawCanvas();
    }
  }

  function updateNoteCard(draft) {
    const card = modal.querySelector(`[data-sticky-note-id="${CSS.escape(note.id)}"]`);
    if (!card) return;
    card.style.setProperty("--note-color", normalizeStickyNoteColor(draft.color));
    const title = card.querySelector(".sticky-note-list-title");
    const preview = card.querySelector(".sticky-note-list-preview");
    if (title) title.textContent = draft.title || "未命名便签";
    if (preview) {
      preview.textContent = String(draft.content || "").replace(/\s+/g, " ").trim()
        || (strokes.length ? "这是一张涂鸦便签" : "暂未填写内容");
    }
  }

  function draftPayload() {
    return {
      title: titleInput.value.trim(),
      content: contentInput.value,
      drawingJson: strokes,
      color: normalizeStickyNoteColor(editor.style.getPropertyValue("--note-color").trim()),
      pinned: pinnedInput.checked
    };
  }

  async function saveNote({ closeAfter = false } = {}) {
    if (saving) return false;
    saving = true;
    saveButton.disabled = true;
    try {
      const draft = draftPayload();
      const nextLibrary = await api.updateStickyNote({ id: note.id, changes: draft });
      await refreshLibrary(nextLibrary);
      setDirty(false);
      updateNoteCard(draft);
      if (closeAfter) closeModal();
      else showToast("便签已保存", "save");
      return true;
    } catch (error) {
      showToast(error.message, "alert-circle");
      return false;
    } finally {
      saving = false;
      saveButton.disabled = false;
    }
  }

  function markDraftDirty() {
    if (!dirty) setDirty(true);
  }

  titleInput.addEventListener("input", markDraftDirty);
  contentInput.addEventListener("input", markDraftDirty);
  pinnedInput.addEventListener("change", markDraftDirty);

  editor.querySelectorAll("[data-note-color]").forEach((button) => {
    button.addEventListener("click", () => {
      const color = normalizeStickyNoteColor(button.dataset.noteColor);
      editor.style.setProperty("--note-color", color);
      editor.querySelectorAll("[data-note-color]").forEach((swatch) => {
        swatch.classList.toggle("active", swatch === button);
      });
      markDraftDirty();
    });
  });

  editor.querySelectorAll("[data-note-tool]").forEach((button) => {
    button.addEventListener("click", () => {
      tool = button.dataset.noteTool;
      editor.querySelectorAll("[data-note-tool]").forEach((toolButton) => {
        toolButton.classList.toggle("active", toolButton === button);
      });
      canvas.dataset.tool = tool;
    });
  });

  focusToggle.addEventListener("click", () => {
    setDoodleFocus(!modal.classList.contains("doodle-focus"));
  });

  editor.querySelector('[data-note-action="undo"]').addEventListener("click", () => {
    if (!strokes.length) return;
    strokes.pop();
    setDirty(true);
    redrawCanvas();
  });

  editor.querySelector('[data-note-action="clear"]').addEventListener("click", () => {
    if (!strokes.length || !confirm("清空这张便签上的全部涂鸦？")) return;
    strokes = [];
    setDirty(true);
    redrawCanvas();
  });

  saveButton.addEventListener("click", () => saveNote());
  editor.querySelector('[data-note-action="delete"]').addEventListener("click", async () => {
    if (!confirm(`删除便签“${note.title || "未命名便签"}”？`)) return;
    try {
      const nextLibrary = await api.deleteStickyNote(note.id);
      await refreshLibrary(nextLibrary);
      openStickyNotesModal(getStickyNotes()[0]?.id || "");
      showToast("便签已删除", "trash-2");
    } catch (error) {
      showToast(error.message, "alert-circle");
    }
  });

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    activePointerId = event.pointerId;
    const point = pointFromEvent(event);
    if (tool === "eraser") {
      eraseAt(point);
      return;
    }
    activeStroke = { color: "#5b4636", size: 3, points: [point] };
    strokes.push(activeStroke);
    redrawCanvas();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (activePointerId !== event.pointerId) return;
    event.preventDefault();
    const point = pointFromEvent(event);
    if (tool === "eraser") {
      eraseAt(point);
      return;
    }
    if (!activeStroke) return;
    const previous = activeStroke.points[activeStroke.points.length - 1];
    if (Math.hypot(point.x - previous.x, point.y - previous.y) < 0.0015) return;
    activeStroke.points.push(point);
    redrawCanvas();
  });

  function finishStroke(event) {
    if (activePointerId !== event?.pointerId) return;
    activePointerId = null;
    if (activeStroke) {
      activeStroke = null;
      setDirty(true);
    }
    try {
      canvas.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture can already be released when the pointer leaves the canvas.
    }
  }

  canvas.addEventListener("pointerup", finishStroke);
  canvas.addEventListener("pointercancel", finishStroke);

  const resizeObserver = new ResizeObserver(() => {
    if (resizeFrame) cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = null;
      redrawCanvas();
    });
  });
  resizeObserver.observe(canvasWrap);

  modal.cleanup = () => {
    if (resizeFrame) cancelAnimationFrame(resizeFrame);
    resizeObserver.disconnect();
  };

  modal.saveDraft = async () => {
    if (!dirty) return true;
    return saveNote();
  };

  modal.saveBeforeClose = async () => {
    const saved = await modal.saveDraft();
    if (saved) closeModal();
  };

  requestAnimationFrame(redrawCanvas);
}

function openStickyNotesModal(noteId = "") {
  const notes = getStickyNotes();
  const activeNote = notes.find((note) => note.id === noteId) || notes[0] || null;
  modalLayer.querySelector(".sticky-notes-modal")?.cleanup?.();
  modalLayer.innerHTML = `
    <div class="modal sticky-notes-modal">
      <header class="modal-header sticky-notes-modal-header">
        <div class="sticky-notes-modal-title">
          <span class="sticky-notes-modal-icon"><i data-lucide="sticky-note"></i></span>
          <div>
            <h2>灵感便签</h2>
            <p>问题、随笔和涂鸦都保存在本机</p>
          </div>
        </div>
        <div class="sticky-notes-header-actions">
          <button class="primary-button" data-note-action="new" type="button"><i data-lucide="plus"></i><span>新便签</span></button>
          <button class="icon-button" id="closeModalBtn" type="button" title="保存并关闭" aria-label="保存并关闭"><i data-lucide="x"></i></button>
        </div>
      </header>
      <div class="sticky-notes-layout">
        <aside class="sticky-notes-sidebar">
          <div class="sticky-notes-sidebar-title">
            <span>便签墙</span>
            <span>${notes.length}</span>
          </div>
          <div class="sticky-notes-list">
            ${stickyNoteListMarkup(notes, activeNote?.id || "")}
          </div>
        </aside>
        ${activeNote
          ? stickyNoteEditorMarkup(activeNote)
          : `
            <section class="sticky-note-empty-editor">
              <span><i data-lucide="sticky-note"></i></span>
              <h3>还没有便签</h3>
              <p>新建一张便签，把问题和随手画留在这里。</p>
              <button class="primary-button" data-note-action="new" type="button"><i data-lucide="plus"></i><span>新建便签</span></button>
            </section>
          `}
      </div>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();

  const modal = modalLayer.querySelector(".sticky-notes-modal");

  async function createNote() {
    if (modal.saveDraft && modal.querySelector(".sticky-note-editor")) {
      const saved = await modal.saveDraft();
      if (!saved) return;
    }
    try {
      const result = await api.createStickyNote({
        title: "未命名便签",
        content: "",
        color: stickyNoteColors[getStickyNotes().length % stickyNoteColors.length],
        pinned: false
      });
      await refreshLibrary(result.library);
      openStickyNotesModal(result.note.id);
    } catch (error) {
      showToast(error.message, "alert-circle");
    }
  }

  modal.querySelectorAll('[data-note-action="new"]').forEach((button) => {
    button.addEventListener("click", createNote);
  });

  modal.querySelectorAll("[data-sticky-note-id]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.classList.contains("active")) return;
      if (modal.saveDraft && modal.querySelector(".sticky-note-editor")) {
        const saved = await modal.saveDraft();
        if (!saved) return;
      }
      openStickyNotesModal(button.dataset.stickyNoteId);
    });
  });

  document.getElementById("closeModalBtn").addEventListener("click", () => {
    if (modal.saveBeforeClose) modal.saveBeforeClose();
    else closeModal();
  });

  if (activeNote) setupStickyNoteEditor(activeNote, modal);
}

function getReminderTargetMeta(reminder) {
  if (reminder.targetType === "doc") {
    const doc = getDoc(reminder.targetId);
    return doc ? { label: doc.displayName, docs: [doc], targetDoc: doc, value: `doc:${doc.id}` } : null;
  }
  if (reminder.targetType === "group") {
    const group = getGroup(reminder.targetId);
    const docs = getGroupDocuments(reminder.targetId);
    if (!group || docs.length === 0) return null;
    return { label: `${group.name}（${docs.length} 个版本）`, docs, targetDoc: latestDocument(docs), value: `group:${group.id}` };
  }
  return null;
}

function reminderTargetOptions(selectedValue = "") {
  const groupOptions = library.groups.map((group) => `
    <option value="group:${escapeHtml(group.id)}" ${selectedValue === `group:${group.id}` ? "selected" : ""}>${escapeHtml(group.name)}（版本组）</option>
  `).join("");
  const docOptions = library.documents.map((doc) => `
    <option value="doc:${escapeHtml(doc.id)}" ${selectedValue === `doc:${doc.id}` ? "selected" : ""}>${escapeHtml(doc.displayName)}</option>
  `).join("");
  return `<option value="" ${selectedValue ? "" : "selected"}>不关联对象</option><optgroup label="版本组">${groupOptions}</optgroup><optgroup label="单个文件">${docOptions}</optgroup>`;
}

function openReminderModal(defaultTarget = "", reminderId = "") {
  const editingReminder = reminderId
    ? library.reminders.find((reminder) => reminder.id === reminderId) || null
    : null;
  const isEditing = Boolean(editingReminder);
  const selectedTarget = editingReminder
    ? editingReminder.targetType ? `${editingReminder.targetType}:${editingReminder.targetId}` : ""
    : defaultTarget;
  const dueParts = String(editingReminder?.dueDate || "").split("T");
  const reminderDate = dueParts[0] || "";
  const reminderTime = dueParts[1]?.slice(0, 5) || "";
  modalLayer.innerHTML = `
    <div class="modal reminder-modal">
      <header class="modal-header reminder-modal-title">
        <span class="reminder-modal-icon"><i data-lucide="bell"></i></span>
        <div><h2>待办提醒</h2><p>提醒保存在本机，只关联索引，不修改文件。</p></div>
        <button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button>
      </header>
      <form class="reminder-form ${isEditing ? "editing" : ""}" id="reminderForm">
        <input id="reminderText" required placeholder="例如：确认合同终版是否归档" value="${escapeHtml(editingReminder?.text || "")}">
        <input id="reminderDate" type="date" aria-label="提醒日期" value="${escapeHtml(reminderDate)}">
        <input id="reminderTime" type="time" step="60" aria-label="提醒时间" value="${escapeHtml(reminderTime)}">
        <div class="repeat-days" id="reminderRepeatDays">
          <span class="repeat-day-label">重复</span>
          ${renderReminderRepeatChecks(editingReminder?.repeatDays || [])}
        </div>
        ${isEditing ? `
          <button class="secondary-button" id="cancelReminderEditBtn" type="button"><i data-lucide="x"></i><span>取消</span></button>
        ` : ""}
        <button class="primary-button" type="submit"><i data-lucide="check"></i><span>${isEditing ? "保存" : "确定"}</span></button>
        <select id="reminderTarget">${reminderTargetOptions(selectedTarget)}</select>
      </form>
      <div class="reminder-list">
        ${library.reminders.length ? library.reminders.map(renderReminderItem).join("") : '<div class="reminder-empty">暂无待办提醒</div>'}
      </div>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();

  document.getElementById("reminderForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = document.getElementById("reminderText").value.trim();
    const reminderDay = document.getElementById("reminderDate").value;
    const reminderTime = document.getElementById("reminderTime").value || "00:00";
    const repeatDays = readReminderRepeatDays();
    const dueDate = reminderDay
      ? `${reminderDay}T${reminderTime}`
      : (repeatDays.length ? nextReminderOccurrence(repeatDays, reminderTime) : "");
    const target = parseReminderTarget(document.getElementById("reminderTarget").value);
    if (!text) return;
    try {
      if (isEditing) {
        const nextLibrary = await api.updateReminder({
          id: editingReminder.id,
          changes: { text, dueDate, repeatDays, targetType: target.targetType, targetId: target.targetId }
        });
        await refreshLibrary(nextLibrary);
        openReminderModal(document.getElementById("reminderTarget").value);
        showToast("待办已更新", "check-circle");
      } else {
        await api.createReminder({ text, dueDate, repeatDays, targetType: target.targetType, targetId: target.targetId });
        await refreshLibrary();
        openReminderModal(document.getElementById("reminderTarget").value);
        showToast("待办已添加", "bell-plus");
      }
    } catch (error) {
      showToast(error.message, "alert-circle");
    }
  });

  document.getElementById("reminderRepeatDays").addEventListener("change", () => {
    document.querySelectorAll("#reminderRepeatDays .repeat-day").forEach((item) => {
      const input = item.querySelector("input");
      item.classList.toggle("active", Boolean(input?.checked));
    });
  });

  document.getElementById("cancelReminderEditBtn")?.addEventListener("click", () => {
    openReminderModal(document.getElementById("reminderTarget").value);
  });
}

function renderReminderItem(reminder) {
  const target = getReminderTargetMeta(reminder);
  const completed = Number(reminder.completed);
  return `
    <div class="reminder-item ${completed ? "completed" : ""}">
      <label class="reminder-check">
        <input type="checkbox" data-toggle-reminder="${escapeHtml(reminder.id)}" ${completed ? "checked" : ""}>
        <span>${escapeHtml(reminder.text)}${isOverdue(reminder) ? "（已逾期）" : ""}</span>
      </label>
      <button class="reminder-target ${target ? "" : "unlinked"}" ${target ? `data-open-reminder-target="${escapeHtml(target.value)}"` : ""} type="button">
        ${target ? `<i data-lucide="${reminder.targetType === "group" ? "git-branch" : "file"}"></i><span>${escapeHtml(target.label)}</span>` : '<span>未关联</span>'}
      </button>
      <span class="reminder-date">
        ${escapeHtml(formatDate(reminder.dueDate))}
        ${repeatDaysLabel(reminder.repeatDays) ? ` · ${escapeHtml(repeatDaysLabel(reminder.repeatDays))}` : ""}
      </span>
      <button class="icon-button reminder-edit" data-edit-reminder="${escapeHtml(reminder.id)}" type="button" title="编辑提醒" aria-label="编辑提醒"><i data-lucide="pencil"></i></button>
      <button class="icon-button reminder-delete" data-delete-reminder="${escapeHtml(reminder.id)}" type="button" title="删除提醒" aria-label="删除提醒"><i data-lucide="trash-2"></i></button>
    </div>
  `;
}

function parseReminderTarget(value) {
  const [targetType, ...idParts] = String(value || "").split(":");
  const targetId = idParts.join(":");
  if (targetType === "doc" && getDoc(targetId)) return { targetType, targetId };
  if (targetType === "group" && getGroup(targetId)) return { targetType, targetId };
  return { targetType: null, targetId: null };
}

async function openReminderTarget(value) {
  const { targetType, targetId } = parseReminderTarget(value);
  if (!targetType) return;
  const docs = targetType === "group" ? getGroupDocuments(targetId) : [getDoc(targetId)].filter(Boolean);
  const doc = latestDocument(docs);
  if (doc) {
    const category = doc.categoryIds.find((id) => getCategory(id));
    state.activeCategoryId = category || "all";
    revealCategoryAncestors(state.activeCategoryId);
    state.selectedDocId = doc.id;
    if (state.viewMode === "bookshelf") state.bookshelfPage = "detail";
    await persistSetting("lastCategoryId", state.activeCategoryId);
  }
  closeModal();
  render();
  showToast(`已定位：${doc?.displayName || "关联文件"}`, "locate");
}

async function removeDocument(id) {
  const doc = getDoc(id);
  if (!doc || !confirm(`移除“${doc.displayName}”的索引？磁盘文件不会被删除。`)) return;
  try {
    const nextLibrary = await api.removeDocument(id);
    state.compareIds = state.compareIds.filter((compareId) => compareId !== id);
    await refreshLibrary(nextLibrary);
    showToast("索引已移除", "trash-2");
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

async function rebindDocument(id) {
  try {
    const nextLibrary = await api.selectRebind(id);
    if (!nextLibrary) return;
    await refreshLibrary(nextLibrary);
    showToast("路径已重新绑定", "link");
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

function toggleCompare(id) {
  if (state.compareIds.includes(id)) {
    state.compareIds = state.compareIds.filter((compareId) => compareId !== id);
  } else {
    state.compareIds.push(id);
    if (state.compareIds.length > 2) state.compareIds.shift();
  }
  render();
}

function openCompareModal() {
  if (state.compareIds.length !== 2) return;
  const left = getDoc(state.compareIds[0]);
  const right = getDoc(state.compareIds[1]);
  if (!left || !right) return;
  const leftDate = getDocDate(left, "fileModifiedAt")?.getTime() || 0;
  const rightDate = getDocDate(right, "fileModifiedAt")?.getTime() || 0;
  const dayDifference = Math.round((rightDate - leftDate) / 86400000);
  const sizeDifference = Number(right.fileSize || 0) - Number(left.fileSize || 0);
  const directoryChanged = getDirectory(left.physicalPath) !== getDirectory(right.physicalPath);
  modalLayer.innerHTML = `
    <div class="modal">
      <header class="modal-header"><h2>版本对比</h2><button class="icon-button" id="closeModalBtn" type="button" title="关闭" aria-label="关闭"><i data-lucide="x"></i></button></header>
      <div class="compare-grid">${renderCompareColumn(left)}${renderCompareColumn(right)}</div>
      <section class="compare-difference">
        <h3>基础变动</h3>
        <table class="difference-table">
          <tbody>
            <tr><th>修改时间</th><td>${dayDifference >= 0 ? "+" : ""}${dayDifference} 天</td></tr>
            <tr><th>文件大小</th><td>${sizeDifference >= 0 ? "+" : "-"}${escapeHtml(formatSize(Math.abs(sizeDifference)))}</td></tr>
            <tr><th>扩展名</th><td>${escapeHtml(left.extension)} → ${escapeHtml(right.extension)}</td></tr>
            <tr><th>目录</th><td>${directoryChanged ? "目录变化" : "目录未变化"}</td></tr>
            <tr><th>版本标识</th><td>${escapeHtml(left.versionLabel || "未标识")} → ${escapeHtml(right.versionLabel || "未标识")}</td></tr>
          </tbody>
        </table>
      </section>
      <div class="modal-actions">
        <button class="secondary-button" id="closeCompareBtn" type="button"><i data-lucide="x"></i><span>关闭</span></button>
        <button class="primary-button" id="openBothBtn" type="button"><i data-lucide="external-link"></i><span>并排打开</span></button>
      </div>
    </div>
  `;
  modalLayer.classList.remove("hidden");
  refreshIcons();
  bindCommonModalClose();
  document.getElementById("closeCompareBtn").addEventListener("click", closeModal);
  document.getElementById("openBothBtn").addEventListener("click", async () => {
    closeModal();
    await openDocument(left.id);
    await openDocument(right.id);
  });
}

function renderCompareColumn(doc) {
  return `
    <div class="compare-column">
      <h3>${escapeHtml(doc.displayName)}</h3>
      <div class="compare-list">
        <div class="compare-item"><span>版本标识</span><strong>${escapeHtml(doc.versionLabel || "未标识")}</strong></div>
        <div class="compare-item"><span>修改时间</span><strong>${escapeHtml(formatDateTime(doc.fileModifiedAt))}</strong></div>
        <div class="compare-item"><span>文件大小</span><strong>${escapeHtml(formatSize(doc.fileSize))}</strong></div>
        <div class="compare-item"><span>路径</span><strong>${escapeHtml(doc.physicalPath)}</strong></div>
      </div>
    </div>
  `;
}

function getDirectory(filePath) {
  return String(filePath || "").replace(/[\\/][^\\/]+$/, "");
}

function showDocumentContextMenu(event, docId) {
  const doc = getDoc(docId);
  if (!doc) return;
  state.contextDocId = docId;
  contextMenu.innerHTML = `
    <button data-menu-action="open" type="button"><i data-lucide="external-link"></i><span>打开</span></button>
    <button data-menu-action="reveal" type="button"><i data-lucide="folder-open"></i><span>显示位置</span></button>
    <button data-menu-action="copy" type="button"><i data-lucide="copy"></i><span>复制路径</span></button>
    <button data-menu-action="compare" type="button"><i data-lucide="git-compare"></i><span>加入对比</span></button>
    <button data-menu-action="remind" type="button"><i data-lucide="bell-plus"></i><span>添加提醒</span></button>
    <button data-menu-action="edit" type="button"><i data-lucide="pencil"></i><span>编辑条目</span></button>
    <button data-menu-action="rebind" type="button"><i data-lucide="link"></i><span>重新绑定</span></button>
    <button data-menu-action="remove" type="button"><i data-lucide="trash-2"></i><span>移除索引</span></button>
  `;
  contextMenu.style.left = `${Math.min(event.clientX, window.innerWidth - 210)}px`;
  contextMenu.style.top = `${Math.min(event.clientY, window.innerHeight - 330)}px`;
  contextMenu.classList.remove("hidden");
  refreshIcons();
}

function hideContextMenu() {
  contextMenu.classList.add("hidden");
  state.contextDocId = null;
  state.contextCategoryId = null;
}

function closeModal() {
  modalLayer.querySelector(".modal")?.cleanup?.();
  modalLayer.innerHTML = "";
  modalLayer.classList.add("hidden");
  delete modalLayer.dataset.suggestions;
}

function bindCommonModalClose() {
  document.getElementById("closeModalBtn")?.addEventListener("click", closeModal);
  document.getElementById("cancelModalBtn")?.addEventListener("click", closeModal);
}

function showToast(message, icon = "info") {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.innerHTML = `<i data-lucide="${escapeHtml(icon)}"></i><span>${escapeHtml(message)}</span>`;
  toastLayer.appendChild(toast);
  refreshIcons();
  setTimeout(() => toast.remove(), 3200);
}

function loadAssistantStates() {
  try {
    return JSON.parse(window.localStorage.getItem(assistantStorageKey) || "{}");
  } catch {
    return {};
  }
}

function saveAssistantStates(states) {
  try {
    window.localStorage.setItem(assistantStorageKey, JSON.stringify(states));
  } catch {
    // 某些环境禁用 localStorage 时，提醒仍在本轮会话内可用。
  }
}

function writeAssistantState(reminder, patch) {
  const states = loadAssistantStates();
  states[reminder.id] = {
    ...(states[reminder.id] || {}),
    dueDate: reminder.dueDate || "",
    ...patch
  };
  saveAssistantStates(states);
}

function isAssistantSnoozed(reminder) {
  const record = loadAssistantStates()[reminder.id];
  return record?.dueDate === (reminder.dueDate || "")
    && Number(record.snoozedUntil || 0) > Date.now();
}

function dueReminders() {
  return getActiveReminders()
    .map((reminder) => ({ reminder, dueAt: reminderDueDate(reminder.dueDate)?.getTime() || 0 }))
    .filter((item) => item.dueAt > 0 && item.dueAt <= Date.now())
    .sort((left, right) => left.dueAt - right.dueAt)
    .map((item) => item.reminder);
}

function nextReminderForIdle() {
  return getActiveReminders()
    .filter((reminder) => !isAssistantSnoozed(reminder))
    .map((reminder) => ({ reminder, dueAt: reminderDueDate(reminder.dueDate)?.getTime() || Infinity }))
    .sort((left, right) => left.dueAt - right.dueAt)
    .map((item) => item.reminder)[0] || null;
}

function renderAssistant() {
  const active = library.reminders.find((item) => item.id === assistantActiveReminderId) || null;
  const activeIsDue = active
    && !Number(active.completed)
    && (reminderDueDate(active.dueDate)?.getTime() || 0) <= Date.now();
  const reminder = activeIsDue ? active : null;
  if (active && !activeIsDue) assistantActiveReminderId = null;

  const next = nextReminderForIdle();
  assistantCompanion.dataset.state = reminder ? "alert" : "idle";
  const repeatLabel = reminder ? repeatDaysLabel(reminder.repeatDays) : repeatDaysLabel(next?.repeatDays || []);
  assistantBubble.innerHTML = reminder ? `
    <strong><i data-lucide="bell-ring"></i>小豆提醒</strong>
    <p>${escapeHtml(reminder.text)}</p>
    <span>${escapeHtml(formatDate(reminder.dueDate))}${isOverdue(reminder) ? " · 已到期" : ""}${repeatLabel ? ` · ${escapeHtml(repeatLabel)}` : ""}</span>
    <div class="assistant-actions">
      <button type="button" data-assistant-action="view"><i data-lucide="list-checks"></i><span>查看</span></button>
      <button type="button" data-assistant-action="snooze"><i data-lucide="clock"></i><span>稍后</span></button>
      <button type="button" data-assistant-action="complete"><i data-lucide="check"></i><span>完成</span></button>
    </div>
  ` : `
    <strong>小豆</strong>
    <p>${escapeHtml(next ? `${next.text} · ${formatDate(next.dueDate)}` : "暂无待办")}</p>
    ${next && repeatLabel ? `<span>${escapeHtml(repeatLabel)}</span>` : ""}
  `;
  assistantRobot.title = reminder ? "小豆：拖动移动，点击查看待办" : "小豆：拖动移动，点击待办提醒";
}

function playAssistantChime() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const audio = new AudioContext();
    const now = audio.currentTime;
    const gain = audio.createGain();
    gain.connect(audio.destination);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

    for (const [frequency, offset] of [[740, 0], [988, 0.18]]) {
      const oscillator = audio.createOscillator();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      oscillator.connect(gain);
      oscillator.start(now + offset);
      oscillator.stop(now + offset + 0.55);
    }
    setTimeout(() => audio.close(), 1100);
  } catch {
    // 声音失败不影响提醒气泡。
  }
}

function showAssistantReminder(reminder) {
  assistantActiveReminderId = reminder.id;
  renderAssistant();
  refreshIcons();
  playAssistantChime();
  showToast(`小豆提醒：${reminder.text}`, "bell");
}

function checkAssistantReminders() {
  const current = library.reminders.find((item) => item.id === assistantActiveReminderId);
  if (current && !Number(current.completed) && (reminderDueDate(current.dueDate)?.getTime() || 0) <= Date.now()) {
    renderAssistant();
    return;
  }
  assistantActiveReminderId = null;
  const reminder = dueReminders().find((item) => !isAssistantSnoozed(item));
  if (reminder) showAssistantReminder(reminder);
  else renderAssistant();
}

async function completeAssistantReminder() {
  const reminder = library.reminders.find((item) => item.id === assistantActiveReminderId);
  if (!reminder) return;
  try {
    assistantActiveReminderId = null;
    const isRepeating = (reminder.repeatDays || []).length > 0;
    const nextLibrary = await api.completeReminder(reminder.id);
    await refreshLibrary(nextLibrary);
    showToast(isRepeating ? "已完成本轮，下一次提醒已排好" : "待办已完成", "check-circle");
  } catch (error) {
    showToast(error.message, "alert-circle");
  }
}

function snoozeAssistantReminder() {
  const reminder = library.reminders.find((item) => item.id === assistantActiveReminderId);
  if (!reminder) return;
  writeAssistantState(reminder, { snoozedUntil: Date.now() + 10 * 60 * 1000 });
  assistantActiveReminderId = null;
  renderAssistant();
  showToast("小豆 10 分钟后再提醒", "clock");
}

function bindAssistantEvents() {
  assistantRobot.addEventListener("pointerdown", startAssistantDrag);
  assistantRobot.addEventListener("pointermove", moveAssistantDrag);
  assistantRobot.addEventListener("pointerup", endAssistantDrag);
  assistantRobot.addEventListener("pointercancel", endAssistantDrag);
  assistantRobot.addEventListener("click", () => {
    if (assistantDragMoved) return;
    openReminderModal();
  });
  window.addEventListener("resize", keepAssistantInViewport);
  assistantBubble.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-assistant-action]");
    if (!button) return;
    const action = button.dataset.assistantAction;
    if (action === "view") openReminderModal();
    if (action === "snooze") snoozeAssistantReminder();
    if (action === "complete") await completeAssistantReminder();
  });
}

function startAssistantDrag(event) {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  const rect = assistantCompanion.getBoundingClientRect();
  assistantDragMoved = false;
  assistantDragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    right: window.innerWidth - rect.right,
    top: rect.top
  };
  assistantRobot.setPointerCapture(event.pointerId);
  assistantCompanion.classList.add("dragging");
}

function moveAssistantDrag(event) {
  if (!assistantDragState || assistantDragState.pointerId !== event.pointerId) return;
  const deltaX = event.clientX - assistantDragState.startX;
  const deltaY = event.clientY - assistantDragState.startY;
  if (!assistantDragMoved && Math.hypot(deltaX, deltaY) < 4) return;
  assistantDragMoved = true;
  applyAssistantPosition({
    right: assistantDragState.right - deltaX,
    top: assistantDragState.top + deltaY
  });
}

function endAssistantDrag(event) {
  if (!assistantDragState || assistantDragState.pointerId !== event.pointerId) return;
  const position = {
    right: Number.parseFloat(assistantCompanion.style.right || "0"),
    top: Number.parseFloat(assistantCompanion.style.top || "0")
  };
  if (assistantRobot.hasPointerCapture(event.pointerId)) {
    assistantRobot.releasePointerCapture(event.pointerId);
  }
  assistantCompanion.classList.remove("dragging");
  assistantDragState = null;
  if (!assistantDragMoved) return;
  persistSetting("assistantPosition", JSON.stringify(position)).catch(() => {});
}

function parseAssistantPosition(value) {
  try {
    const position = JSON.parse(String(value || ""));
    return {
      right: Number(position?.right),
      top: Number(position?.top)
    };
  } catch {
    return null;
  }
}

function applyAssistantPosition({ right, top }) {
  const rect = assistantCompanion.getBoundingClientRect();
  const safeRight = Math.min(
    Math.max(0, Number.isFinite(right) ? right : 0),
    Math.max(0, window.innerWidth - rect.width)
  );
  const safeTop = Math.min(
    Math.max(0, Number.isFinite(top) ? top : 0),
    Math.max(0, window.innerHeight - rect.height)
  );
  assistantCompanion.style.bottom = "auto";
  assistantCompanion.style.right = `${safeRight.toFixed(1)}px`;
  assistantCompanion.style.top = `${safeTop.toFixed(1)}px`;
}

function restoreAssistantPosition(value) {
  const position = parseAssistantPosition(value);
  if (!position || !Number.isFinite(position.right) || !Number.isFinite(position.top)) return;
  applyAssistantPosition(position);
}

function keepAssistantInViewport() {
  const rect = assistantCompanion.getBoundingClientRect();
  applyAssistantPosition({
    right: window.innerWidth - rect.right,
    top: rect.top
  });
}

function selectDocument(id) {
  state.selectedDocId = id;
  document.querySelectorAll(".file-row[data-doc-id]").forEach((row) => {
    row.classList.toggle("selected", row.dataset.docId === id);
  });
  renderDetails(detailsPane);
  renderDetails(bookshelfDetailsPane);
  refreshIcons();
}

function toggleFileDetail(id) {
  if (state.expandedFileRows.has(id)) state.expandedFileRows.delete(id);
  else state.expandedFileRows.add(id);
  state.selectedDocId = id;
  render();
}

async function toggleDetailsPane() {
  state.detailsCollapsed = !state.detailsCollapsed;
  await persistSetting("detailsCollapsed", state.detailsCollapsed ? "true" : "false");
  render();
}

async function toggleListDensity() {
  state.listDensity = state.listDensity === "compact" ? "full" : "compact";
  await persistSetting("listDensity", state.listDensity);
  render();
}

async function setActiveCategory(id) {
  state.activeCategoryId = id;
  revealCategoryAncestors(id);
  if (state.viewMode === "bookshelf") state.bookshelfPage = "detail";
  await persistSetting("lastCategoryId", id);
  render();
}

function bindFileListEvents(container) {
  container.addEventListener("click", (event) => {
    const emptyAction = event.target.closest("[data-empty-action]");
    if (emptyAction) {
      const action = emptyAction.dataset.emptyAction;
      if (action === "add") void addFilesFromDialog();
      if (action === "folder") void importFolderFromDialog();
      if (action === "demo") void createDemoDataFromOnboarding();
      return;
    }

    const fileToggle = event.target.closest("[data-toggle-file]");
    if (fileToggle) {
      event.stopPropagation();
      toggleFileDetail(fileToggle.dataset.toggleFile);
      return;
    }

    const checkbox = event.target.closest("[data-compare-id]");
    if (checkbox) {
      event.stopPropagation();
      toggleCompare(checkbox.dataset.compareId);
      return;
    }

    const actionButton = event.target.closest("[data-action]");
    if (actionButton) {
      event.stopPropagation();
      const id = actionButton.dataset.docId;
      const action = actionButton.dataset.action;
      if (action === "open") openDocument(id);
      if (action === "reveal") revealDocument(id);
      if (action === "copy") copyPath(id);
      if (action === "details") {
        state.expandedFileRows.add(id);
        selectDocument(id);
        render();
      }
      if (action === "edit") openDocumentEditModal(id);
      if (action === "remind") openReminderModal(`doc:${id}`);
      if (action === "remove") removeDocument(id);
      if (action === "rebind") rebindDocument(id);
      return;
    }

    const groupButton = event.target.closest("[data-group-action]");
    if (groupButton) {
      event.stopPropagation();
      openGroupEditModal(groupButton.dataset.groupId);
      return;
    }

    const toggle = event.target.closest("[data-toggle-group]");
    if (toggle) {
      const groupId = toggle.dataset.toggleGroup;
      if (!groupId) return;
      if (state.expandedGroups.has(groupId)) state.expandedGroups.delete(groupId);
      else state.expandedGroups.add(groupId);
      render();
      return;
    }

    const row = event.target.closest("[data-doc-id]");
    if (row) selectDocument(row.dataset.docId);
  });

  container.addEventListener("dblclick", (event) => {
    const row = event.target.closest("[data-doc-id]");
    if (row) openDocument(row.dataset.docId);
  });

  container.addEventListener("contextmenu", (event) => {
    const row = event.target.closest("[data-doc-id]");
    if (!row) return;
    event.preventDefault();
    selectDocument(row.dataset.docId);
    showDocumentContextMenu(event, row.dataset.docId);
  });
}

function bindEvents() {
  categoryNav.addEventListener("click", (event) => {
    const toggle = event.target.closest("[data-category-toggle]");
    if (toggle) {
      event.stopPropagation();
      const categoryId = toggle.dataset.categoryToggle;
      if (state.collapsedCategoryIds.has(categoryId)) state.collapsedCategoryIds.delete(categoryId);
      else state.collapsedCategoryIds.add(categoryId);
      renderCategoryNav();
      refreshIcons();
      return;
    }
    const button = event.target.closest("[data-category-id]");
    if (button) setActiveCategory(button.dataset.categoryId);
  });

  categoryNav.addEventListener("contextmenu", (event) => {
    const button = event.target.closest('[data-category-menu="1"]');
    if (!button) return;
    event.preventDefault();
    state.contextCategoryId = button.dataset.categoryId;
    contextMenu.innerHTML = `
      <button data-menu-action="create-child-category" type="button"><i data-lucide="folder-plus"></i><span>新建子分类</span></button>
      <button data-menu-action="edit-category" type="button"><i data-lucide="pencil"></i><span>编辑分类</span></button>
      <button data-menu-action="delete-category" type="button"><i data-lucide="trash-2"></i><span>删除分类</span></button>
    `;
    contextMenu.style.left = `${Math.min(event.clientX, window.innerWidth - 210)}px`;
    contextMenu.style.top = `${Math.min(event.clientY, window.innerHeight - 120)}px`;
    contextMenu.classList.remove("hidden");
    refreshIcons();
  });

  searchInput.addEventListener("input", () => {
    state.search = searchInput.value;
    bookshelfSearchInput.value = state.search;
    render();
  });

  bookshelfSearchInput.addEventListener("input", () => {
    state.search = bookshelfSearchInput.value;
    searchInput.value = state.search;
    render();
  });

  statusFilter.addEventListener("change", () => {
    state.statusFilter = statusFilter.value;
    bookshelfStatusFilter.value = state.statusFilter;
    render();
  });

  bookshelfStatusFilter.addEventListener("change", () => {
    state.statusFilter = bookshelfStatusFilter.value;
    statusFilter.value = state.statusFilter;
    render();
  });

  sortSelect.addEventListener("change", () => {
    state.sort = sortSelect.value;
    render();
  });

  document.getElementById("checkBtn").addEventListener("click", checkCurrentDocuments);
  document.getElementById("suggestionBtn").addEventListener("click", () => openVersionSuggestions(true));
  document.getElementById("detailsToggleBtn").addEventListener("click", toggleDetailsPane);
  document.getElementById("densityToggleBtn").addEventListener("click", toggleListDensity);
  document.getElementById("importFolderBtn").addEventListener("click", importFolderFromDialog);
  document.getElementById("addDocBtn").addEventListener("click", addFilesFromDialog);
  document.getElementById("maintenanceBtn").addEventListener("click", openMaintenanceModal);
  document.getElementById("bookshelfMaintenanceBtn").addEventListener("click", openMaintenanceModal);
  document.getElementById("addCategoryBtn").addEventListener("click", () => openCategoryModal());
  document.getElementById("bookshelfAddCategoryBtn").addEventListener("click", () => openCategoryModal());
  document.getElementById("bookshelfRemindersBtn").addEventListener("click", () => openReminderModal());
  document.getElementById("bookshelfNotesBtn")?.addEventListener("click", () => openStickyNotesModal());
  bindAssistantEvents();

  document.querySelectorAll("[data-view-mode]").forEach((button) => {
    button.addEventListener("click", () => setViewMode(button.dataset.viewMode));
  });
  document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", toggleTheme);
  });

  bookshelfHome.addEventListener("click", (event) => {
    if (event.target.closest("[data-open-sticky-notes]")) {
      openStickyNotesModal();
      return;
    }
    if (event.target.closest("[data-open-reminders]")) {
      openReminderModal();
      return;
    }
    const box = event.target.closest("[data-category-id]");
    if (box) setActiveCategory(box.dataset.categoryId);
  });

  bookshelfDetailHeader.addEventListener("click", async (event) => {
    if (event.target.closest("[data-bookshelf-back]")) {
      state.bookshelfPage = "home";
      render();
      return;
    }
    const treeItem = event.target.closest("[data-bookshelf-category]");
    if (treeItem) {
      state.activeCategoryId = treeItem.dataset.bookshelfCategory;
      revealCategoryAncestors(state.activeCategoryId);
      await persistSetting("lastCategoryId", state.activeCategoryId);
      render();
      return;
    }
    const action = event.target.closest("[data-detail-action]");
    if (action?.dataset.detailAction === "check") await checkCurrentDocuments();
    if (action?.dataset.detailAction === "add") await addFilesFromDialog();
  });

  bindFileListEvents(fileList);
  bindFileListEvents(bookshelfFileList);

  contextMenu.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-menu-action]");
    if (!button) return;
    const action = button.dataset.menuAction;
    const docId = state.contextDocId;
    const categoryId = state.contextCategoryId;
    hideContextMenu();
    if (docId) {
      if (action === "open") await openDocument(docId);
      if (action === "reveal") await revealDocument(docId);
      if (action === "copy") await copyPath(docId);
      if (action === "compare") toggleCompare(docId);
      if (action === "remind") openReminderModal(`doc:${docId}`);
      if (action === "edit") openDocumentEditModal(docId);
      if (action === "rebind") await rebindDocument(docId);
      if (action === "remove") await removeDocument(docId);
    }
    if (categoryId && action === "create-child-category") openCategoryModal(null, getCategory(categoryId));
    if (categoryId && action === "edit-category") openCategoryModal(getCategory(categoryId));
    if (categoryId && action === "delete-category") {
      const category = getCategory(categoryId);
      if (category && confirm(`删除分类“${category.name}”？只会解除关联，不会删除文件。`)) {
        try {
          const nextLibrary = await api.deleteCategory(categoryId);
          if (state.activeCategoryId === categoryId) state.activeCategoryId = "all";
          await refreshLibrary(nextLibrary);
          showToast("分类已删除", "trash-2");
        } catch (error) {
          showToast(error.message, "alert-circle");
        }
      }
    }
  });

  modalLayer.addEventListener("click", async (event) => {
    if (event.target === modalLayer) {
      const stickyModal = modalLayer.querySelector(".sticky-notes-modal");
      if (stickyModal?.saveBeforeClose) await stickyModal.saveBeforeClose();
      else closeModal();
      return;
    }

    const suggestionButton = event.target.closest("[data-create-suggestion]");
    if (suggestionButton) {
      await createSuggestion(Number(suggestionButton.dataset.createSuggestion));
      return;
    }

    const editButton = event.target.closest("[data-edit-reminder]");
    if (editButton) {
      openReminderModal("", editButton.dataset.editReminder);
      return;
    }

    const targetButton = event.target.closest("[data-open-reminder-target]");
    if (targetButton) {
      await openReminderTarget(targetButton.dataset.openReminderTarget);
      return;
    }

    const toggle = event.target.closest("[data-toggle-reminder]");
    if (toggle) {
      const reminder = library.reminders.find((item) => item.id === toggle.dataset.toggleReminder);
      if (reminder) {
        try {
          const isRepeating = (reminder.repeatDays || []).length > 0;
          const nextLibrary = await api.completeReminder(reminder.id);
          await refreshLibrary(nextLibrary);
          openReminderModal();
          showToast(isRepeating ? "已完成本轮，下一次提醒已排好" : "待办已完成", "check-circle");
        } catch (error) {
          showToast(error.message, "alert-circle");
        }
      }
      return;
    }

    const deleteButton = event.target.closest("[data-delete-reminder]");
    if (deleteButton) {
      try {
        const nextLibrary = await api.deleteReminder(deleteButton.dataset.deleteReminder);
        await refreshLibrary(nextLibrary);
        openReminderModal();
        showToast("提醒已删除", "trash-2");
      } catch (error) {
        showToast(error.message, "alert-circle");
      }
    }

    const exportButton = event.target.closest("[data-maintenance-action]");
    if (exportButton) {
      const action = exportButton.dataset.maintenanceAction;
      if (action === "export-json") await exportLibrary("json");
      if (action === "export-csv") await exportLibrary("csv");
      return;
    }

    const restoreButton = event.target.closest("[data-restore-backup]");
    if (restoreButton) {
      await restoreBackup(restoreButton.dataset.restoreBackup);
    }
  });

  document.addEventListener("click", (event) => {
    if (!contextMenu.contains(event.target)) hideContextMenu();
  });

  document.addEventListener("keydown", async (event) => {
    if (event.ctrlKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      (state.viewMode === "bookshelf" ? bookshelfSearchInput : searchInput).focus();
    }
    if (event.ctrlKey && event.key.toLowerCase() === "b") {
      event.preventDefault();
      setViewMode(state.viewMode === "bookshelf" ? "classic" : "bookshelf");
    }
    if (event.ctrlKey && event.key.toLowerCase() === "o" && state.selectedDocId) {
      event.preventDefault();
      openDocument(state.selectedDocId);
    }
    if (event.ctrlKey && event.key.toLowerCase() === "r" && state.selectedDocId) {
      event.preventDefault();
      revealDocument(state.selectedDocId);
    }
    if (event.key === "Escape") {
      const stickyModal = modalLayer.querySelector(".sticky-notes-modal");
      if (stickyModal?.saveBeforeClose) {
        event.preventDefault();
        hideContextMenu();
        await stickyModal.saveBeforeClose();
        return;
      }
      closeModal();
      hideContextMenu();
      if (state.viewMode === "bookshelf" && state.bookshelfPage === "detail") state.bookshelfPage = "home";
      render();
    }
  });

  document.addEventListener("dragover", (event) => event.preventDefault());
  document.addEventListener("drop", async (event) => {
    event.preventDefault();
    if (!api.getPathForFile) return;
    const paths = [...event.dataTransfer.files]
      .map((file) => api.getPathForFile(file))
      .filter(Boolean);
    if (paths.length === 0) return;
    if (paths.length === 1) openAddDocumentModal(paths[0]);
    else openImportConfirmModal({ title: "拖入文件", paths, sourceType: "manual" });
  });
}

async function init() {
  if (!api) {
    document.body.innerHTML = '<div class="startup-error">应用初始化失败：无法访问本地服务。</div>';
    return;
  }
  try {
    library = await api.loadLibrary();
    searchContext = window.FileBuddySearch.createSearchContext(library);
    state.theme = library.settings.theme === "dark" ? "dark" : "light";
    state.viewMode = library.settings.viewMode === "bookshelf" ? "bookshelf" : "classic";
    state.detailsCollapsed = library.settings.detailsCollapsed !== "false";
    state.listDensity = library.settings.listDensity === "full" ? "full" : "compact";
    state.activeCategoryId = library.settings.lastCategoryId || "all";
    if (!matchesAnyCategory(state.activeCategoryId)) state.activeCategoryId = "all";
    revealCategoryAncestors(state.activeCategoryId);
    state.selectedDocId = latestDocument(library.documents)?.id || null;
    searchInput.value = "";
    statusFilter.value = state.statusFilter;
    bookshelfStatusFilter.value = state.statusFilter;
    sortSelect.value = state.sort;
    bindEvents();
    restoreAssistantPosition(library.settings.assistantPosition);
    render();
    openFirstRunOnboarding();
    setInterval(checkAssistantReminders, 30 * 1000);
    checkAssistantReminders();
    if (library.settings.startupStatusCheck === "true") {
      await checkCurrentDocuments();
    }
  } catch (error) {
    document.body.innerHTML = `<div class="startup-error">应用初始化失败：${escapeHtml(error.message)}</div>`;
  }
}

function matchesAnyCategory(categoryId) {
  return categoryId === "all" || categoryId === "recent" || categoryId === "ungrouped" || categoryId === "missing" || Boolean(getCategory(categoryId));
}

init();
