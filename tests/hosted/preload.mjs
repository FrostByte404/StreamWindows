import { contextBridge } from "electron";
import client from "clientBridge";

const { StreamWindows } = client.pluginHelpers;
// A headless developer run must never bring the host onto the desktop.
if (!process.argv.includes("--visible-fixture")) delete StreamWindows.manager;
contextBridge.exposeInMainWorld("VencordNative", { pluginHelpers: { StreamWindows } });
