const fs = require("fs");
const path = require("path");

async function main() {
  const port = process.env.CDP_PORT || 9223;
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

  async function evaluate(expression, options = {}) {
    const result = await send("Runtime.evaluate", {
      expression,
      awaitPromise: Boolean(options.awaitPromise),
      returnByValue: true
    });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }

  async function wait(ms) {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function measure(label) {
    return evaluate(`(() => {
      const modal = document.querySelector(".sticky-notes-modal");
      const wrap = document.querySelector(".sticky-canvas-wrap");
      const canvas = document.getElementById("stickyNoteCanvas");
      const textarea = document.getElementById("stickyNoteContent");
      const sidebar = document.querySelector(".sticky-notes-sidebar");
      const context = canvas?.getContext("2d");
      let paintedPixels = 0;
      if (context && canvas.width && canvas.height) {
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let index = 3; index < data.length; index += 4) {
          if (data[index] > 0) paintedPixels++;
        }
      }
      const modalRect = modal?.getBoundingClientRect();
      const wrapRect = wrap?.getBoundingClientRect();
      return {
        label: ${JSON.stringify(label)},
        focus: modal?.classList.contains("doodle-focus") || false,
        modal: modalRect ? { width: Math.round(modalRect.width), height: Math.round(modalRect.height) } : null,
        wrap: wrapRect ? { width: Math.round(wrapRect.width), height: Math.round(wrapRect.height) } : null,
        canvas: canvas ? { width: Math.round(canvas.clientWidth), height: Math.round(canvas.clientHeight) } : null,
        backing: canvas ? { width: canvas.width, height: canvas.height } : null,
        contentHidden: textarea ? getComputedStyle(textarea).display === "none" : null,
        sidebarHidden: sidebar ? getComputedStyle(sidebar).display === "none" : null,
        paintedPixels
      };
    })()`);
  }

  async function capture(name) {
    const image = await send("Page.captureScreenshot", { format: "png" });
    const outputDir = path.join(__dirname, "..", "runtime-output");
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(path.join(outputDir, `${name}.png`), Buffer.from(image.data, "base64"));
  }

  let noteId = "";
  try {
    await send("Page.enable");
    await evaluate(`(() => {
      if (!document.querySelector(".sticky-notes-modal") && document.querySelector("[data-open-sticky-notes]")) {
        document.querySelector("[data-open-sticky-notes]").click();
      }
    })()`);
    await wait(300);

    const created = await evaluate(`window.docHistory.createStickyNote({
      title: "FileBuddy canvas verification",
      content: "temporary verification note",
      color: "#dcefdc",
      pinned: false
    }).then((result) => {
      noteId = result.note.id;
      return result.note.id;
    })`, { awaitPromise: true });
    noteId = created;

    await evaluate(`refreshLibrary().then(() => {
      openStickyNotesModal(${JSON.stringify(noteId)});
    })`, { awaitPromise: true });
    await wait(400);

    const initial = await measure("initial");
    const canvasPosition = await evaluate(`(() => {
      const canvas = document.getElementById("stickyNoteCanvas");
      const rect = canvas.getBoundingClientRect();
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    })()`);

    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: canvasPosition.x + canvasPosition.width * 0.2,
      y: canvasPosition.y + canvasPosition.height * 0.25,
      button: "left",
      buttons: 1,
      clickCount: 1
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: canvasPosition.x + canvasPosition.width * 0.8,
      y: canvasPosition.y + canvasPosition.height * 0.75,
      button: "left",
      buttons: 1
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: canvasPosition.x + canvasPosition.width * 0.8,
      y: canvasPosition.y + canvasPosition.height * 0.75,
      button: "left",
      buttons: 0,
      clickCount: 1
    });
    await wait(150);

    const drawn = await measure("drawn");
    await capture("sticky-canvas-initial");
    await evaluate(`document.querySelector('[data-note-action="toggle-doodle-focus"]').click()`);
    await wait(350);
    const focused = await measure("focused");
    await capture("sticky-canvas-focus");

    await send("Emulation.setDeviceMetricsOverride", {
      width: 640,
      height: 700,
      deviceScaleFactor: 1,
      mobile: false
    });
    await wait(350);
    const resized = await measure("resized");
    await send("Emulation.clearDeviceMetricsOverride");
    await wait(350);

    await evaluate(`document.querySelector('[data-note-action="toggle-doodle-focus"]').click()`);
    await wait(250);
    await evaluate(`document.querySelector('[data-note-action="save"]').click()`);
    await wait(500);
    await evaluate(`document.getElementById("closeModalBtn").click()`);
    await wait(500);
    await evaluate(`openStickyNotesModal(${JSON.stringify(noteId)})`);
    await wait(400);
    const reopened = await measure("reopened");
    await capture("sticky-canvas-reopened");
    const persisted = await evaluate(`window.docHistory.loadLibrary().then((library) => {
      const note = library.stickyNotes.find((item) => item.id === ${JSON.stringify(noteId)});
      return {
        title: note?.title,
        content: note?.content,
        strokes: note?.drawingJson?.length || 0,
        points: note?.drawingJson?.[0]?.points?.length || 0
      };
    })`, { awaitPromise: true });

    await evaluate(`document.getElementById("closeModalBtn").click()`);
    await wait(500);

    console.log(JSON.stringify({
      initial,
      drawn,
      focused,
      resized,
      reopened,
      persisted
    }, null, 2));
  } finally {
    if (noteId) {
      await evaluate(`window.docHistory.deleteStickyNote(${JSON.stringify(noteId)})`, { awaitPromise: true }).catch(() => {});
      await evaluate(`refreshLibrary()`, { awaitPromise: true }).catch(() => {});
    }
    socket.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
