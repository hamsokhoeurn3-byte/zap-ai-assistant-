const { app, BrowserWindow, dialog, session } = require("electron");
const { spawn } = require("child_process");
const path = require("path");
const http = require("http");

let serverProcess;
let mainWindow;
const port = 3210;
const url = `http://127.0.0.1:${port}`;

function waitForServer(timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      const req = http.get(url, (res) => { res.resume(); resolve(); });
      req.on("error", () => {
        if (Date.now() - started > timeoutMs) return reject(new Error("App server did not start in time."));
        setTimeout(check, 400);
      });
    };
    check();
  });
}

async function createWindow() {
  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow = new BrowserWindow({ width: 1440, height: 950, minWidth: 900, minHeight: 650, webPreferences: { contextIsolation: true, nodeIntegration: false } });
    await mainWindow.loadURL("http://localhost:3000");
    return;
  }

  const serverPath = path.join(process.resourcesPath, "app-server", "server.js");
  const configPath = path.join(app.getPath("userData"), "config.env");
  let userConfig = {};
  if (require("fs").existsSync(configPath)) {
    const lines = require("fs").readFileSync(configPath, "utf8").split(/\\r?\\n/);
    for (const line of lines) {
      const match = line.match(/^\\s*([A-Z0-9_]+)\\s*=\\s*(.*?)\\s*$/);
      if (match && !match[1].startsWith("#")) userConfig[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
  if (!userConfig.GEMINI_API_KEY) {
    dialog.showMessageBoxSync({
      type: "info",
      title: "Gemini API key required",
      message: "Create this file and restart ZAP AI Assistant:\\n\\n" + configPath + "\\n\\nAdd these lines:\\nGEMINI_API_KEY=your_key\\nGEMINI_MODEL=gemini-2.5-flash"
    });
    app.quit();
    return;
  }
  serverProcess = spawn(process.execPath, [serverPath], {
    env: { ...process.env, ...userConfig, ELECTRON_RUN_AS_NODE: "1", PORT: String(port), HOSTNAME: "127.0.0.1" },
    stdio: "ignore",
    windowsHide: true
  });

  try {
    await waitForServer();
    mainWindow = new BrowserWindow({
      width: 1440, height: 950, minWidth: 900, minHeight: 650,
      webPreferences: { contextIsolation: true, nodeIntegration: false }
    });
    await mainWindow.loadURL(url);
  } catch (error) {
    dialog.showErrorBox("ZAP AI Assistant", String(error));
    app.quit();
  }
}

function configureMediaPermissions() {
  const allowedOriginPrefixes = ["http://localhost:", "http://127.0.0.1:"];
  const isAllowedOrigin = (origin) =>
    typeof origin === "string" &&
    allowedOriginPrefixes.some((prefix) => origin.startsWith(prefix));

  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (permission === "media" || permission === "audioCapture" || permission === "microphone") {
      return isAllowedOrigin(requestingOrigin);
    }
    return false;
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const pageUrl = webContents?.getURL() || "";
    if (permission === "media" && isAllowedOrigin(pageUrl)) {
      callback(true);
      return;
    }
    callback(false);
  });
}

app.whenReady().then(() => {
  configureMediaPermissions();
  return createWindow();
});
app.on("window-all-closed", () => { if (serverProcess) serverProcess.kill(); if (process.platform !== "darwin") app.quit(); });
app.on("before-quit", () => { if (serverProcess) serverProcess.kill(); });
