const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Notification,
  Tray,
  Menu,
  nativeImage,
  shell,
  clipboard,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");

const root = path.join(__dirname, "..");
const iconFile = path.join(root, "assets", "icon.png");
const shortcut = "CommandOrControl+Alt+Space";
const maxStateSize = 10 * 1024 * 1024;

let mainWindow = null;
let tray = null;
let isQuitting = false;
let lastNotificationAt = 0;

const dataFile = () => path.join(app.getPath("userData"), "context-data.json");

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function quickCapture() {
  showWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("quick-capture");
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 650,
    show: false,
    title: "Контекст",
    icon: iconFile,
    backgroundColor: "#f6f7fb",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(root, "index.html"));
  mainWindow.once("ready-to-show", showWindow);

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (safeExternalUrl(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

function createTray() {
  const image = nativeImage.createFromPath(iconFile);
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
  tray.setToolTip("Контекст — быстрые задачи");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Быстрая задача", accelerator: shortcut, click: quickCapture },
      { label: "Открыть Контекст", click: showWindow },
      { type: "separator" },
      {
        label: "Выход",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on("click", showWindow);
}

function safeExternalUrl(value) {
  try {
    const url = new URL(String(value));
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

async function readState() {
  const file = dataFile();
  const info = await fs.stat(file);
  if (info.size > maxStateSize) throw new Error("Файл данных слишком большой");
  const data = JSON.parse(await fs.readFile(file, "utf8"));
  return data && typeof data === "object" ? data : null;
}

async function writeState(state) {
  const serialized = JSON.stringify(state);
  if (Buffer.byteLength(serialized) > maxStateSize) throw new Error("Данные слишком большие");
  const file = dataFile();
  const temporary = `${file}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(temporary, serialized, { encoding: "utf8", mode: 0o600 });
  await fs.rename(temporary, file);
  return true;
}

ipcMain.handle("state:load", async () => {
  try {
    return await readState();
  } catch {
    return null;
  }
});

ipcMain.handle("state:save", async (_event, state) => {
  if (!state || typeof state !== "object") return false;
  try {
    return await writeState(state);
  } catch (error) {
    console.error("Не удалось сохранить данные:", error);
    return false;
  }
});

ipcMain.handle("notification:show", (_event, payload) => {
  const now = Date.now();
  if (now - lastNotificationAt < 1000 || !Notification.isSupported()) return false;
  lastNotificationAt = now;
  const notification = new Notification({
    title: String(payload?.title || "Контекст").slice(0, 120),
    body: String(payload?.body || "").slice(0, 500),
    icon: iconFile,
  });
  notification.on("click", showWindow);
  notification.show();
  return true;
});

ipcMain.handle("clipboard:write", (_event, value) => {
  clipboard.writeText(String(value || "").slice(0, 50000));
  return true;
});

ipcMain.handle("external:open", (_event, value) => {
  const url = safeExternalUrl(value);
  if (!url) return false;
  shell.openExternal(url);
  return true;
});

ipcMain.handle("app:info", () => ({
  version: app.getVersion(),
  platform: process.platform,
  dataPath: dataFile(),
}));

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on("second-instance", showWindow);

  app.whenReady().then(() => {
    app.setName("Контекст");
    app.setAppUserModelId("app.context.desktop");
    createWindow();
    createTray();

    if (!globalShortcut.register(shortcut, quickCapture)) {
      console.warn("Не удалось зарегистрировать глобальную горячую клавишу");
    }
  });

  app.on("activate", () => {
    if (!mainWindow) createWindow();
    else showWindow();
  });
}

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  tray?.destroy();
  tray = null;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

process.on("uncaughtException", (error) => console.error(error));
process.on("unhandledRejection", (error) => console.error(error));