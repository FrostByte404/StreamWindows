const { contextBridge, ipcRenderer } = require("electron");

const helper = {};
for (const method of ["snapshot", "move", "alignStreamWindowEdges", "split", "pin", "manager", "detach"])
    helper[method] = (...args) => ipcRenderer.invoke(method, ...args);
contextBridge.exposeInMainWorld("VencordNative", { pluginHelpers: { StreamWindows: helper } });
