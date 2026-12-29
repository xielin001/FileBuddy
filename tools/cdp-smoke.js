const fs = require("fs");
const path = require("path");

async function main() {
  const port = process.env.CDP_PORT || 9222;
  const [action = "inspect", name = "classic"] = process.argv.slice(2);
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
  const target = targets.find((item) => item.type === "page");
  if (!target) throw new Error("No Electron page target found");

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  let sequence = 0;
  const pending = new Map();

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const entry = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
    else entry.resolve(message.result);
  };

  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });

  const expression = `(() => ({
    api: Boolean(window.docHistory),
    theme: document.documentElement.dataset.theme,
    view: document.body.dataset.view,
    bookshelfPage: document.body.dataset.bookshelfPage,
    nav: [...document.querySelectorAll("#categoryNav .category-button")].map((item) => item.textContent.trim()),
    fileEmpty: Boolean(document.querySelector("#fileList .empty-state")),
    bookshelfBoxes: document.querySelectorAll("#bookshelfHome .bookshelf-box").length,
    modalVisible: !document.getElementById("modalLayer").classList.contains("hidden"),
    modalTitle: document.querySelector("#modalLayer h2")?.textContent.trim() || "",
    consoleVisible: document.body.innerText.length
  }))()`;
  let result = await send("Runtime.evaluate", { expression, returnByValue: true });
  let settingsCall;

  if (action === "click") {
    const selectors = {
      bookshelf: "[data-view-mode='bookshelf']",
      classic: "[data-view-mode='classic']",
      onboardingDemo: "[data-onboarding-action='demo']",
      onboardingSkip: "[data-onboarding-action='skip']",
      theme: "[data-theme-toggle]",
      reminders: "#bookshelfRemindersBtn",
      stickyNotes: "[data-open-sticky-notes]",
      addCategory: "#addCategoryBtn",
      bookshelfAddCategory: "#bookshelfAddCategoryBtn",
      maintenance: "#maintenanceBtn",
      bookshelfMaintenance: "#bookshelfMaintenanceBtn",
      closeModal: "#closeModalBtn"
    };
    if (!selectors[name]) throw new Error(`Unknown click target: ${name}`);
    await send("Runtime.evaluate", {
      expression: `document.querySelector(${JSON.stringify(selectors[name])}).click()`
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  if (action === "doubleclick") {
    const row = await send("Runtime.evaluate", {
      expression: `(() => {
        const row = document.querySelector(".file-row[data-doc-id]");
        if (!row) return null;
        const rect = row.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`,
      returnByValue: true
    });
    const position = row.result.value;
    if (!position) throw new Error("No file row found");

    await send("Runtime.evaluate", {
      expression: `window.__docHistoryDblclickSeen = false;
        document.addEventListener("dblclick", (event) => {
          if (event.target.closest(".file-row[data-doc-id]")) {
            window.__docHistoryDblclickSeen = true;
            event.stopImmediatePropagation();
          }
        }, true);`
    });

    for (const clickCount of [1, 2]) {
      await send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: position.x,
        y: position.y,
        button: "left",
        buttons: 1,
        clickCount
      });
      await send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: position.x,
        y: position.y,
        button: "left",
        buttons: 1,
        clickCount
      });
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    const marker = await send("Runtime.evaluate", {
      expression: "window.__docHistoryDblclickSeen",
      returnByValue: true
    });
    result.result.value.dblclickSeen = marker.result.value;
  }

  if (action === "settings") {
    const direct = await send("Runtime.evaluate", {
      expression: `window.docHistory.setSettings({ viewMode: ${JSON.stringify(name)} })
        .then((value) => JSON.stringify(value))
        .catch((error) => "ERROR: " + error.stack)`,
      awaitPromise: true,
      returnByValue: true
    });
    settingsCall = direct.result.value;
  }

  if (action === "click" || action === "settings") {
    result = await send("Runtime.evaluate", { expression, returnByValue: true });
  }

  if (settingsCall) result.result.value.settingsCall = settingsCall;

  if (action === "screenshot") {
    await send("Page.enable");
    const image = await send("Page.captureScreenshot", { format: "png" });
    const outputDir = path.join(__dirname, "..", "runtime-output");
    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `${name}.png`);
    fs.writeFileSync(outputPath, Buffer.from(image.data, "base64"));
    result.result.value.screenshot = outputPath;
  }

  socket.close();
  console.log(JSON.stringify(result.result.value, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
