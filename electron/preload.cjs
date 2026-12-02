const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  loadState: () => ipcRenderer.invoke("state:load"),
  saveState: (state) => ipcRenderer.invoke("state:save", state),
  notify: (payload) => ipcRenderer.invoke("notification:show", payload),
  copyText: (value) => ipcRenderer.invoke("clipboard:write", value),
  openExternal: (value) => ipcRenderer.invoke("external:open", value),
  appInfo: () => ipcRenderer.invoke("app:info"),
  onQuickCapture: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("quick-capture", listener);
    return () => ipcRenderer.removeListener("quick-capture", listener);
  },
});