const STORAGE_KEYS = {
  LAST_SAVE_DIR: "psqt_last_save_dir",
  PREFER_DOC_DIR: "psqt_prefer_doc_dir",
  UNLOCK_BG: "psqt_unlock_bg",
  MULTI_LAYER: "psqt_multi_layer",
  STRETCH_FIT: "psqt_stretch_fit",
  EXPORT_TIMESTAMP: "psqt_export_timestamp",
  REPAINT_DIFF: "psqt_repaint_diff",
  SLICE_HEIGHT: "psqt_slice_height",
  SLICE_OPEN_FOLDER: "psqt_slice_open_folder",
  LAST_SLICE_DIR: "psqt_last_slice_dir",
  EXPORT_JPG_DIR: "psqt_export_jpg_dir",
  JPG_QUALITY: "psqt_jpg_quality",
  FOLDER_1: "psqt_quick_folder_1",
  FOLDER_2: "psqt_quick_folder_2",
  APPS: "psqt_quick_apps"
};

const EXPECTED_HOST_VERSION = "2.6.1";

// Cached DOM references
const btnLevelsClip = document.getElementById("btn-levels-clip");
const btnSaveTimestamp = document.getElementById("btn-save-timestamp");
const btnToggleSnap = document.getElementById("btn-toggle-snap");
const btnResize1440 = document.getElementById("btn-resize-1440");
const btnBlackMask = document.getElementById("btn-black-mask");
const btnFitCanvas = document.getElementById("btn-fit-canvas");
const btnAlignLeft = document.getElementById("btn-align-left");
const btnAlignCenter = document.getElementById("btn-align-center");
const btnAlignRight = document.getElementById("btn-align-right");
const btnCopyTextStyle = document.getElementById("btn-copy-text-style");
const btnPasteTextStyle = document.getElementById("btn-paste-text-style");
const btnRepaintCapture = document.getElementById("btn-repaint-capture");
const btnRepaintPaste = document.getElementById("btn-repaint-paste");
const btnRepaintFinish = document.getElementById("btn-repaint-finish");
const btnTrimTransparent = document.getElementById("btn-trim-transparent");
const btnExportJpg = document.getElementById("btn-export-jpg");
const btnSliceLong = document.getElementById("btn-slice-long");
const btnFolder1 = document.getElementById("btn-folder-1");
const btnFolder2 = document.getElementById("btn-folder-2");
const btnAppLauncher = document.getElementById("btn-app-launcher");
const btnToggleSettings = document.getElementById("btn-toggle-settings");

const folder1BtnText = document.getElementById("folder-1-btn-text");
const folder2BtnText = document.getElementById("folder-2-btn-text");
const appLauncherBtnText = document.getElementById("app-launcher-btn-text");
const settingsBtnText = document.getElementById("settings-btn-text");

const appMenu = document.getElementById("app-menu");
const appMenuList = document.getElementById("app-menu-list");
const settingsPanel = document.getElementById("settings-panel");

const snapDot = document.getElementById("snap-dot");
const snapLabel = document.getElementById("snap-label");

const optUnlockBg = document.getElementById("opt-unlock-bg");
const optMultiLayer = document.getElementById("opt-multi-layer");
const optPreferDocDir = document.getElementById("opt-prefer-doc-dir");
const optStretchFit = document.getElementById("opt-stretch-fit");
const optExportTimestamp = document.getElementById("opt-export-timestamp");
const optRepaintDiff = document.getElementById("opt-repaint-diff");
const optSliceOpenFolder = document.getElementById("opt-slice-open-folder");
const inputSliceHeight = document.getElementById("input-slice-height");
const selectJpgQuality = document.getElementById("select-jpg-quality");
const exportJpgPathEl = document.getElementById("export-jpg-path");
const btnPickExportJpg = document.getElementById("btn-pick-export-jpg");
const saveDirLabel = document.getElementById("save-dir-label");
const btnPickDir = document.getElementById("btn-pick-dir");

const inputFolder1Label = document.getElementById("input-folder-1-label");
const folder1PathEl = document.getElementById("folder-1-path");
const btnPickFolder1 = document.getElementById("btn-pick-folder-1");

const inputFolder2Label = document.getElementById("input-folder-2-label");
const folder2PathEl = document.getElementById("folder-2-path");
const btnPickFolder2 = document.getElementById("btn-pick-folder-2");

const btnAddApp = document.getElementById("btn-add-app");
const settingsAppList = document.getElementById("settings-app-list");
const statusBar = document.getElementById("status-bar");
const pluginUpdatedAtEl = document.getElementById("plugin-updated-at");

const ACTION_BUTTONS = [
  btnLevelsClip,
  btnSaveTimestamp,
  btnToggleSnap,
  btnResize1440,
  btnBlackMask,
  btnFitCanvas,
  btnAlignLeft,
  btnAlignCenter,
  btnAlignRight,
  btnCopyTextStyle,
  btnPasteTextStyle,
  btnRepaintCapture,
  btnRepaintPaste,
  btnRepaintFinish,
  btnTrimTransparent,
  btnExportJpg,
  btnSliceLong,
  btnFolder1,
  btnFolder2,
  btnAppLauncher,
  btnPickDir,
  btnPickExportJpg,
  btnPickFolder1,
  btnPickFolder2,
  btnAddApp
];

// Runtime caches & state flags
let cachedCep = null;
let cachedExtRootWin = "";
let cachedHostJsxPosix = "";
let cachedNode = null;
let hostScriptVerified = false;
let bootBundleMtime = 0;

let isActionRunning = false;
let isSnapRefreshing = false;
let lastSnapRenderKey = "";
let lastTextAlignKey = "";
let lastCopiedSummaryKey = "";
let lastRepaintStateKey = "";
let lastSnapCheckTime = 0;
let snapDebounceTimer = null;

let isAppMenuDirty = true;
let isSettingsAppsDirty = true;

// In-memory configuration cache (avoids repeated localStorage reads + JSON.parse)
const appState = {
  lastSaveDir: "",
  lastSliceDir: "",
  exportJpgDir: "",
  folder1: { label: "目录1", path: "" },
  folder2: { label: "目录2", path: "" },
  apps: []
};

function setStatus(message, type = "idle") {
  statusBar.textContent = message;
  statusBar.title = message;
  statusBar.className = `status-text status-${type}`;
}

function getCepBridge() {
  if (cachedCep) return cachedCep;
  if (typeof window.__adobe_cep__ === "undefined") {
    throw new Error("未检测到 Photoshop CEP 运行环境，请在 Photoshop 面板中打开。");
  }
  cachedCep = window.__adobe_cep__;
  const rawExt = cachedCep.getSystemPath("extension");
  cachedExtRootWin = rawExt.replace(/\//g, "\\");
  cachedHostJsxPosix = `${rawExt.replace(/\\/g, "/")}/jsx/host.jsx`;
  return cachedCep;
}

function getNodeModules() {
  if (cachedNode !== null) return cachedNode || null;
  try {
    const req =
      typeof cep_node !== "undefined"
        ? cep_node.require
        : typeof require === "function"
          ? require
          : null;
    if (!req) {
      cachedNode = false;
      return null;
    }
    cachedNode = {
      cp: req("child_process"),
      fs: req("fs"),
      path: req("path")
    };
    return cachedNode;
  } catch (_) {
    cachedNode = false;
    return null;
  }
}

function getBundleMaxMtime() {
  try {
    const node = getNodeModules();
    if (!node) return 0;
    getCepBridge();
    const files = ["index.html", "index.js", "styles.css", "jsx\\host.jsx"];
    let maxTime = 0;
    for (let i = 0; i < files.length; i++) {
      const full = node.path.join(cachedExtRootWin, files[i]);
      if (node.fs.existsSync(full)) {
        const t = node.fs.statSync(full).mtimeMs;
        if (t > maxTime) maxTime = t;
      }
    }
    return maxTime;
  } catch (_) {
    return 0;
  }
}

function checkHotReloadOnDisk() {
  if (isActionRunning || bootBundleMtime <= 0) return false;
  const currentMax = getBundleMaxMtime();
  if (currentMax > bootBundleMtime + 50) {
    bootBundleMtime = currentMax;
    hostScriptVerified = false;
    window.location.reload();
    return true;
  }
  return false;
}

function rawEvalScript(script, timeoutMs = 0) {
  return new Promise((resolve, reject) => {
    let cep;
    try {
      cep = getCepBridge();
    } catch (err) {
      reject(err);
      return;
    }

    let settled = false;
    let timer = null;

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error("Photoshop 响应超时，请确认未处于模态弹窗或文本编辑状态。"));
        }
      }, timeoutMs);
    }

    cep.evalScript(script, (rawResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(rawResult);
    });
  });
}

async function reloadHostScript() {
  getCepBridge();
  const res = await rawEvalScript(
    `$.evalFile(${JSON.stringify(cachedHostJsxPosix)}); psqt_ping();`,
    8000
  );
  if (!res || res === "EvalScript error.") {
    throw new Error("加载 Photoshop 宿主脚本失败，请尝试重启面板。");
  }
  hostScriptVerified = true;
}

/**
 * Single-IPC ExtendScript invocation with automatic hot-reload self-healing.
 * @param {string} callExpr ExtendScript expression returning psqt_result JSON
 * @param {{ timeoutMs?: number }} options
 */
async function callHostJson(callExpr, options = {}) {
  const { timeoutMs = 15000 } = options;

  if (!hostScriptVerified) {
    getCepBridge();
    const verRaw = await rawEvalScript(
      'typeof PSQT_HOST_VERSION === "string" ? PSQT_HOST_VERSION : ""',
      4000
    );
    if (verRaw !== EXPECTED_HOST_VERSION) {
      await reloadHostScript();
    } else {
      hostScriptVerified = true;
    }
  }

  let raw = await rawEvalScript(callExpr, timeoutMs);

  if (!raw || raw === "EvalScript error." || raw === "undefined") {
    // Self-heal once by reloading host.jsx and retrying.
    await reloadHostScript();
    raw = await rawEvalScript(callExpr, timeoutMs);
  }

  if (!raw || raw === "EvalScript error.") {
    throw new Error("Photoshop 脚本执行出错，请检查当前文档或图层状态。");
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    throw new Error(`返回结果解析异常：${String(raw).slice(0, 80)}`);
  }

  hostScriptVerified = true;
  return parsed;
}

function syncPhotoshopTheme() {
  try {
    const cep = getCepBridge();
    const env = JSON.parse(cep.getHostEnvironment());
    const skin = env && env.appSkinInfo;
    if (!skin || !skin.panelBackgroundColor || !skin.panelBackgroundColor.color) {
      return;
    }

    const bg = skin.panelBackgroundColor.color;
    const r = Math.round(bg.red);
    const g = Math.round(bg.green);
    const b = Math.round(bg.blue);
    const isLight = r * 0.299 + g * 0.587 + b * 0.114 > 128;

    const root = document.documentElement.style;
    root.setProperty("--bg-color", `rgb(${r}, ${g}, ${b})`);
    root.setProperty("--text-color", isLight ? "#222222" : "#e6e6e6");
    root.setProperty("--muted-color", isLight ? "#555555" : "#a3a3a3");
    root.setProperty("--border-color", isLight ? "rgba(0,0,0,0.16)" : "rgba(255,255,255,0.14)");
    root.setProperty("--btn-bg", isLight ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.08)");
    root.setProperty("--btn-hover", isLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.15)");
    root.setProperty("--panel-bg", isLight ? "rgba(0,0,0,0.04)" : "rgba(255,255,255,0.04)");
    root.setProperty("--input-bg", isLight ? "rgba(255,255,255,0.8)" : "rgba(0,0,0,0.22)");
    root.setProperty("--scroll-thumb", isLight ? "rgba(0,0,0,0.24)" : "rgba(255,255,255,0.22)");
    root.setProperty(
      "--scroll-thumb-hover",
      isLight ? "rgba(0,0,0,0.42)" : "rgba(255,255,255,0.38)"
    );
  } catch (_) {
    // Keep default dark theme fallback.
  }
}

function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function loadFolderSlotFromStorage(slot) {
  const key = slot === 1 ? STORAGE_KEYS.FOLDER_1 : STORAGE_KEYS.FOLDER_2;
  const defaultLabel = slot === 1 ? "目录1" : "目录2";
  const saved = readJsonStorage(key, null);
  return {
    label: saved && saved.label ? saved.label : defaultLabel,
    path: saved && saved.path ? saved.path : ""
  };
}

function getFolderConfig(slot) {
  return slot === 1 ? appState.folder1 : appState.folder2;
}

function setFolderConfig(slot, config) {
  if (slot === 1) {
    appState.folder1 = config;
    writeJsonStorage(STORAGE_KEYS.FOLDER_1, config);
  } else {
    appState.folder2 = config;
    writeJsonStorage(STORAGE_KEYS.FOLDER_2, config);
  }
  renderFolderConfigs();
}

function renderFolderConfigs() {
  const f1 = appState.folder1;
  folder1BtnText.textContent = f1.label || "目录1";
  btnFolder1.title = f1.path ? `打开文件夹：${f1.path}` : "点击配置并打开文件夹 1";
  inputFolder1Label.value = f1.label === "目录1" ? "" : f1.label;
  folder1PathEl.textContent = f1.path || "未设置";
  folder1PathEl.title = f1.path || "";

  const f2 = appState.folder2;
  folder2BtnText.textContent = f2.label || "目录2";
  btnFolder2.title = f2.path ? `打开文件夹：${f2.path}` : "点击配置并打开文件夹 2";
  inputFolder2Label.value = f2.label === "目录2" ? "" : f2.label;
  folder2PathEl.textContent = f2.path || "未设置";
  folder2PathEl.title = f2.path || "";
}

function saveAppsConfig(list) {
  appState.apps = list;
  writeJsonStorage(STORAGE_KEYS.APPS, list);
  isAppMenuDirty = true;
  isSettingsAppsDirty = true;
  renderAppLauncherButton();
  if (!appMenu.hasAttribute("hidden")) {
    renderAppMenuChips();
  }
  if (!settingsPanel.hasAttribute("hidden")) {
    renderSettingsAppRows();
  }
}

function renderAppLauncherButton() {
  const apps = appState.apps;
  if (apps.length === 0) {
    appLauncherBtnText.textContent = "跳软件";
    btnAppLauncher.title = "点击添加要跳转的软件（.exe 或快捷方式 .lnk）";
  } else if (apps.length === 1) {
    appLauncherBtnText.textContent = `跳:${apps[0].name}`;
    btnAppLauncher.title = `一键跳转到：${apps[0].name}（可在「设置」中添加更多软件）`;
  } else {
    appLauncherBtnText.textContent = "跳软件 ▾";
    btnAppLauncher.title = `点击选择要跳转的软件（已配置 ${apps.length} 个）`;
  }
}

function renderAppMenuChips() {
  if (!isAppMenuDirty) return;
  isAppMenuDirty = false;

  const frag = document.createDocumentFragment();
  appState.apps.forEach((appItem) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "app-chip-btn";
    chip.textContent = appItem.name;
    chip.title = appItem.path;
    chip.addEventListener("click", () => {
      appMenu.setAttribute("hidden", "");
      launchAppItem(appItem);
    });
    frag.appendChild(chip);
  });

  const addChip = document.createElement("button");
  addChip.type = "button";
  addChip.className = "app-chip-btn app-chip-add";
  addChip.textContent = "+ 添加";
  addChip.addEventListener("click", () => {
    appMenu.setAttribute("hidden", "");
    handleAddAppClick();
  });
  frag.appendChild(addChip);

  appMenuList.textContent = "";
  appMenuList.appendChild(frag);
}

function renderSettingsAppRows() {
  if (!isSettingsAppsDirty) return;
  isSettingsAppsDirty = false;

  const apps = appState.apps;
  settingsAppList.textContent = "";

  if (apps.length === 0) {
    const tip = document.createElement("div");
    tip.className = "app-empty-tip";
    tip.textContent = "尚未添加软件，点击右上角「+ 添加软件」选择 .exe 或桌面快捷方式。";
    settingsAppList.appendChild(tip);
    return;
  }

  const frag = document.createDocumentFragment();
  apps.forEach((appItem, index) => {
    const row = document.createElement("div");
    row.className = "config-row";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "label-input";
    nameInput.maxLength = 14;
    nameInput.value = appItem.name;
    nameInput.addEventListener("change", () => {
      const updated = appState.apps.slice();
      if (updated[index]) {
        updated[index] = {
          name: nameInput.value.trim() || appItem.name,
          path: updated[index].path
        };
        saveAppsConfig(updated);
      }
    });

    const pathSpan = document.createElement("span");
    pathSpan.className = "dir-label";
    pathSpan.textContent = appItem.path;
    pathSpan.title = appItem.path;

    const testBtn = document.createElement("button");
    testBtn.type = "button";
    testBtn.className = "btn-mini";
    testBtn.textContent = "跳转";
    testBtn.addEventListener("click", () => launchAppItem(appItem));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-mini";
    delBtn.textContent = "删";
    delBtn.addEventListener("click", () => {
      const updated = appState.apps.filter((_, i) => i !== index);
      saveAppsConfig(updated);
      setStatus(`已移除软件：${appItem.name}`, "idle");
    });

    row.appendChild(nameInput);
    row.appendChild(pathSpan);
    row.appendChild(testBtn);
    row.appendChild(delBtn);
    frag.appendChild(row);
  });

  settingsAppList.appendChild(frag);
}

function renderRepaintState(boxSummary, pending) {
  const cleanBox = boxSummary || "";
  const isPending = Boolean(pending);
  const key = `${cleanBox}|${isPending ? 1 : 0}`;
  if (key === lastRepaintStateKey) return;
  lastRepaintStateKey = key;

  btnRepaintPaste.classList.toggle("is-ready", Boolean(cleanBox));
  btnRepaintPaste.title = cleanBox
    ? `原位贴回（已记住选区：${cleanBox}，复制 AI 重绘图后点此自动对回原位）`
    : "从剪贴板粘贴 AI 重绘好的图，自动缩放对齐回原位，并停在 50% 半透明方便微调";

  btnRepaintFinish.classList.toggle("is-finish-ready", isPending);
}

function renderCopiedTextSummary(summary) {
  const clean = summary || "";
  if (clean === lastCopiedSummaryKey) return;
  lastCopiedSummaryKey = clean;

  if (clean) {
    btnPasteTextStyle.classList.add("is-ready");
    btnPasteTextStyle.title = `粘贴文字样式（已复制：${clean}）`;
  } else {
    btnPasteTextStyle.classList.remove("is-ready");
    btnPasteTextStyle.title =
      "将已复制的文字样式粘贴到当前文字图层（不改变文字内容，保持位置稳定）";
  }
}

function renderTextAlignState(alignMode) {
  const norm =
    alignMode === "left" || alignMode === "center" || alignMode === "right"
      ? alignMode
      : "";
  if (norm === lastTextAlignKey) return;
  lastTextAlignKey = norm;

  btnAlignLeft.classList.toggle("is-active", norm === "left");
  btnAlignCenter.classList.toggle("is-active", norm === "center");
  btnAlignRight.classList.toggle("is-active", norm === "right");
}

function renderSnapState(available, enabled) {
  const nextKey = `${available ? 1 : 0}:${enabled ? 1 : 0}`;
  if (nextKey === lastSnapRenderKey) return;
  lastSnapRenderKey = nextKey;

  btnToggleSnap.classList.remove("is-on", "is-off");

  if (!available) {
    snapDot.className = "status-dot dot-unknown";
    snapLabel.textContent = "对齐: --";
    return;
  }

  if (enabled) {
    btnToggleSnap.classList.add("is-on");
    snapDot.className = "status-dot dot-on";
    snapLabel.textContent = "对齐: 开";
  } else {
    btnToggleSnap.classList.add("is-off");
    snapDot.className = "status-dot dot-off";
    snapLabel.textContent = "对齐: 关";
  }
}

async function refreshSnapState(force = false) {
  if (isActionRunning || isSnapRefreshing || document.hidden) return;

  const now = Date.now();
  if (!force && now - lastSnapCheckTime < 600) return;

  isSnapRefreshing = true;
  lastSnapCheckTime = now;
  try {
    const result = await callHostJson("psqt_getSnapState()", { timeoutMs: 4000 });
    if (result.ok) {
      renderSnapState(Boolean(result.available), Boolean(result.enabled));
      renderTextAlignState(result.textAlign || "");
      renderCopiedTextSummary(result.copiedTextSummary || "");
      renderRepaintState(result.repaintBoxSummary || "", Boolean(result.repaintPending));
    }
  } catch (_) {
    renderSnapState(false, false);
    renderTextAlignState("");
    renderRepaintState("", false);
  } finally {
    isSnapRefreshing = false;
  }
}

function scheduleSnapRefresh(delayMs = 120) {
  if (snapDebounceTimer) clearTimeout(snapDebounceTimer);
  snapDebounceTimer = setTimeout(() => {
    snapDebounceTimer = null;
    refreshSnapState(true);
  }, delayMs);
}

function registerPhotoshopListeners() {
  try {
    const cep = getCepBridge();
    const env = JSON.parse(cep.getHostEnvironment());
    const appId = (env && env.appId) || "PHSP";
    const extId = cep.getExtensionId();

    // Listen to select, set, open, make, close events in Photoshop.
    cep.dispatchEvent({
      type: "com.adobe.PhotoshopRegisterEvent",
      scope: "APPLICATION",
      appId,
      extensionId: extId,
      data: "1936483188,1936028772,1332768288,1298866208,1131180832"
    });

    cep.addEventListener("PhotoshopCallback", () => {
      scheduleSnapRefresh(120);
    });

    cep.addEventListener("com.adobe.csxs.events.ThemeColorChanged", syncPhotoshopTheme);
  } catch (_) {
    // Fallback below still synchronizes Snap state gently.
  }

  // Gentle low-frequency fallback (5s) only while panel is visible and idle.
  setInterval(() => {
    if (!document.hidden && !isActionRunning) {
      refreshSnapState(false);
    }
  }, 5000);
}

function updateExportDirDisplays() {
  const jpgDir = appState.exportJpgDir;
  exportJpgPathEl.textContent = jpgDir || "未设置";
  exportJpgPathEl.title = jpgDir;
  btnExportJpg.title = jpgDir
    ? `快速导出 JPG 到：${jpgDir}`
    : "快速导出当前文档为 JPG 到指定目录（首次点击弹出选目录）";
}

function updateSaveDirDisplay(dirPath) {
  appState.lastSaveDir = dirPath || "";
  if (dirPath) {
    saveDirLabel.textContent = dirPath;
    saveDirLabel.title = dirPath;
  } else {
    saveDirLabel.textContent = "桌面（保存后自动记忆）";
    saveDirLabel.title = "";
  }
}

function restorePreferences() {
  const savedUnlock = localStorage.getItem(STORAGE_KEYS.UNLOCK_BG);
  if (savedUnlock !== null) optUnlockBg.checked = savedUnlock === "true";

  const savedMulti = localStorage.getItem(STORAGE_KEYS.MULTI_LAYER);
  if (savedMulti !== null) optMultiLayer.checked = savedMulti === "true";

  const savedPreferDoc = localStorage.getItem(STORAGE_KEYS.PREFER_DOC_DIR);
  if (savedPreferDoc !== null) optPreferDocDir.checked = savedPreferDoc === "true";

  const savedStretchFit = localStorage.getItem(STORAGE_KEYS.STRETCH_FIT);
  if (savedStretchFit !== null) optStretchFit.checked = savedStretchFit === "true";

  const savedExportTs = localStorage.getItem(STORAGE_KEYS.EXPORT_TIMESTAMP);
  if (savedExportTs !== null) optExportTimestamp.checked = savedExportTs === "true";

  const savedRepaintDiff = localStorage.getItem(STORAGE_KEYS.REPAINT_DIFF);
  if (savedRepaintDiff !== null) optRepaintDiff.checked = savedRepaintDiff === "true";

  const savedSliceOpen = localStorage.getItem(STORAGE_KEYS.SLICE_OPEN_FOLDER);
  if (savedSliceOpen !== null) optSliceOpenFolder.checked = savedSliceOpen === "true";

  const savedSliceHeight = localStorage.getItem(STORAGE_KEYS.SLICE_HEIGHT);
  if (savedSliceHeight) inputSliceHeight.value = savedSliceHeight;

  const savedQuality = localStorage.getItem(STORAGE_KEYS.JPG_QUALITY);
  if (savedQuality) selectJpgQuality.value = savedQuality;

  appState.lastSaveDir = localStorage.getItem(STORAGE_KEYS.LAST_SAVE_DIR) || "";
  appState.lastSliceDir = localStorage.getItem(STORAGE_KEYS.LAST_SLICE_DIR) || "";
  appState.exportJpgDir = localStorage.getItem(STORAGE_KEYS.EXPORT_JPG_DIR) || "";
  appState.folder1 = loadFolderSlotFromStorage(1);
  appState.folder2 = loadFolderSlotFromStorage(2);

  const loadedApps = readJsonStorage(STORAGE_KEYS.APPS, []);
  appState.apps = Array.isArray(loadedApps) ? loadedApps : [];

  updateSaveDirDisplay(appState.lastSaveDir);
  updateExportDirDisplays();
  renderFolderConfigs();
  renderAppLauncherButton();
}

function setActionButtonsDisabled(disabled) {
  isActionRunning = disabled;
  for (let i = 0; i < ACTION_BUTTONS.length; i++) {
    ACTION_BUTTONS[i].disabled = disabled;
  }
}

function handleToggleSettings() {
  appMenu.setAttribute("hidden", "");
  const isHidden = settingsPanel.hasAttribute("hidden");
  if (isHidden) {
    renderSettingsAppRows();
    settingsPanel.removeAttribute("hidden");
    settingsBtnText.textContent = "收起";
  } else {
    settingsPanel.setAttribute("hidden", "");
    settingsBtnText.textContent = "设置";
  }
}

async function handleLevelsClipClick() {
  setActionButtonsDisabled(true);
  setStatus("处理中...", "idle");

  try {
    const unlockBg = Boolean(optUnlockBg.checked);
    const multiLayer = Boolean(optMultiLayer.checked);
    const result = await callHostJson(`psqt_addLevelsAndClip(${unlockBg}, ${multiLayer})`);
    if (!result.ok) throw new Error(result.message || "执行失败");

    setStatus(`已添加色阶并剪贴（${result.count} 个图层）`, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handlePickSaveDirClick() {
  setActionButtonsDisabled(true);
  try {
    // Modal OS dialog: timeout disabled (0).
    const result = await callHostJson(
      `psqt_pickFolder("选择默认储存目录", ${JSON.stringify(appState.lastSaveDir)})`,
      { timeoutMs: 0 }
    );
    if (!result.ok) throw new Error(result.message || "选择目录失败");
    if (!result.cancelled && result.folder) {
      localStorage.setItem(STORAGE_KEYS.LAST_SAVE_DIR, result.folder);
      updateSaveDirDisplay(result.folder);
      setStatus(`默认目录已设为：${result.folder}`, "success");
    }
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleSaveTimestampClick() {
  setActionButtonsDisabled(true);
  setStatus("打开存储为...", "idle");

  try {
    const preferDocDir = Boolean(optPreferDocDir.checked);
    // Modal Save As dialog: timeout disabled (0).
    const result = await callHostJson(
      `psqt_saveAsWithTimestamp(${preferDocDir}, ${JSON.stringify(appState.lastSaveDir)})`,
      { timeoutMs: 0 }
    );

    if (!result.ok) throw new Error(result.message || "保存失败");
    if (result.cancelled) {
      setStatus("已取消保存", "idle");
      return;
    }

    if (result.savedFolder) {
      localStorage.setItem(STORAGE_KEYS.LAST_SAVE_DIR, result.savedFolder);
      updateSaveDirDisplay(result.savedFolder);
    }

    setStatus(`已保存：${result.fileName || result.savedPath}`, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleToggleSnapClick() {
  setActionButtonsDisabled(true);
  try {
    const result = await callHostJson("psqt_toggleSnap()", { timeoutMs: 5000 });
    if (!result.ok) throw new Error(result.message || "切换对齐失败");

    renderSnapState(Boolean(result.available), Boolean(result.enabled));
    setStatus(result.message, "success");
    scheduleSnapRefresh(160);
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleResize1440Click() {
  setActionButtonsDisabled(true);
  setStatus("正在调整图像宽度为 1440px...", "idle");

  try {
    const result = await callHostJson("psqt_resizeWidth1440()", { timeoutMs: 30000 });
    if (!result.ok) throw new Error(result.message || "调整失败");

    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleBlackMaskClick() {
  setActionButtonsDisabled(true);
  setStatus("正在添加黑色蒙版...", "idle");

  try {
    const unlockBg = Boolean(optUnlockBg.checked);
    const result = await callHostJson(`psqt_addBlackMask(${unlockBg})`);
    if (!result.ok) throw new Error(result.message || "添加蒙版失败");

    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function pickExportJpgFolder() {
  const result = await callHostJson(
    `psqt_pickFolder("选择JPG 导出目录", ${JSON.stringify(appState.exportJpgDir)})`,
    { timeoutMs: 0 }
  );
  if (!result.ok) throw new Error(result.message || "选择目录失败");
  if (result.cancelled || !result.folder) return "";

  appState.exportJpgDir = result.folder;
  localStorage.setItem(STORAGE_KEYS.EXPORT_JPG_DIR, result.folder);
  updateExportDirDisplays();
  return result.folder;
}

async function handlePickExportJpgDirClick() {
  setActionButtonsDisabled(true);
  try {
    const chosen = await pickExportJpgFolder();
    if (chosen) {
      setStatus(`JPG 导出目录已设为：${chosen}`, "success");
    }
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleSliceLongClick() {
  setActionButtonsDisabled(true);
  setStatus("请选择超长切图保存文件夹...", "idle");

  try {
    const startDir = appState.lastSliceDir || appState.exportJpgDir || "";
    const pickRes = await callHostJson(
      `psqt_pickFolder("选择超长切图保存位置", ${JSON.stringify(startDir)})`,
      { timeoutMs: 0 }
    );
    if (!pickRes.ok) throw new Error(pickRes.message || "选择目录失败");
    if (pickRes.cancelled || !pickRes.folder) {
      setStatus("已取消超长切图", "idle");
      return;
    }

    const outDir = pickRes.folder;
    appState.lastSliceDir = outDir;
    localStorage.setItem(STORAGE_KEYS.LAST_SLICE_DIR, outDir);

    let sliceHeight = parseInt(inputSliceHeight.value, 10);
    if (!Number.isFinite(sliceHeight) || sliceHeight < 200) sliceHeight = 1500;
    if (sliceHeight > 28000) sliceHeight = 28000;
    const quality = parseInt(selectJpgQuality.value, 10) || 12;

    setStatus("正在分段切图并导出 JPG，请稍候...", "idle");
    const result = await callHostJson(
      `psqt_sliceLongImage(${JSON.stringify(outDir)}, ${sliceHeight}, ${quality})`,
      { timeoutMs: 180000 }
    );
    if (!result.ok) throw new Error(result.message || "超长切图失败");

    setStatus(result.message, "success");

    if (optSliceOpenFolder.checked) {
      try {
        tryOpenFolderViaNode(outDir);
      } catch (_) {}
    }
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleQuickExportJpgClick() {
  setActionButtonsDisabled(true);
  setStatus("正在导出 JPG...", "idle");

  try {
    let targetDir = appState.exportJpgDir;
    if (!targetDir) {
      targetDir = await pickExportJpgFolder();
      if (!targetDir) {
        setStatus("已取消设置 JPG 导出目录", "idle");
        return;
      }
    }

    const useTimestamp = Boolean(optExportTimestamp.checked);
    const quality = Number(selectJpgQuality.value) || 12;

    // Large posters can take several seconds to encode; allow generous 60s timeout.
    const result = await callHostJson(
      `psqt_quickExportJpg(${JSON.stringify(targetDir)}, ${useTimestamp}, ${quality})`,
      { timeoutMs: 60000 }
    );
    if (!result.ok) throw new Error(result.message || "导出 JPG 失败");

    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleTrimTransparentClick() {
  setActionButtonsDisabled(true);
  setStatus("正在去掉透明边...", "idle");

  try {
    const result = await callHostJson("psqt_trimTransparent()", { timeoutMs: 45000 });
    if (!result.ok) throw new Error(result.message || "去透明边失败");

    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleFitCanvasClick() {
  setActionButtonsDisabled(true);
  setStatus("正在将图层放大至画布大小...", "idle");

  try {
    const stretchMode = Boolean(optStretchFit.checked);
    const result = await callHostJson(`psqt_fitLayerToCanvas(${stretchMode})`, {
      timeoutMs: 30000
    });
    if (!result.ok) throw new Error(result.message || "调整图层大小失败");

    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function runResetAlignAction(expectedMode, hostCallExpr, labelZh) {
  setActionButtonsDisabled(true);
  setStatus(`正在切换文字${labelZh}...`, "idle");

  try {
    const result = await callHostJson(hostCallExpr, { timeoutMs: 15000 });
    if (!result.ok) throw new Error(result.message || "文字对齐失败");

    renderTextAlignState(result.textAlign || expectedMode);
    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleRepaintCaptureClick() {
  setActionButtonsDisabled(true);
  setStatus("正在复制选区原画质并记住位置...", "idle");

  try {
    const result = await callHostJson("psqt_repaintCapture()", { timeoutMs: 15000 });
    if (!result.ok) throw new Error(result.message || "框选送修失败");

    renderRepaintState(result.repaintBoxSummary || "", Boolean(result.repaintPending));
    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleRepaintPasteClick() {
  setActionButtonsDisabled(true);
  setStatus("正在原位贴回并设为半透明对位...", "idle");

  try {
    const useDiff = Boolean(optRepaintDiff.checked);
    const result = await callHostJson(`psqt_repaintPaste(${useDiff})`, { timeoutMs: 25000 });
    if (!result.ok) throw new Error(result.message || "原位贴回失败");

    renderRepaintState(result.repaintBoxSummary || "", Boolean(result.repaintPending));
    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleRepaintFinishClick() {
  setActionButtonsDisabled(true);
  setStatus("正在恢复 100% 并添加黑蒙版...", "idle");

  try {
    const result = await callHostJson("psqt_repaintFinish()", { timeoutMs: 15000 });
    if (!result.ok) throw new Error(result.message || "完工处理失败");

    renderRepaintState(result.repaintBoxSummary || "", false);
    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleCopyTextStyleClick() {
  setActionButtonsDisabled(true);
  setStatus("正在复制文字样式...", "idle");

  try {
    const result = await callHostJson("psqt_copyTextStyle()", { timeoutMs: 10000 });
    if (!result.ok) throw new Error(result.message || "复制文字样式失败");

    renderCopiedTextSummary(result.summary || "");
    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handlePasteTextStyleClick() {
  setActionButtonsDisabled(true);
  setStatus("正在粘贴文字样式...", "idle");

  try {
    const result = await callHostJson("psqt_pasteTextStyle()", { timeoutMs: 20000 });
    if (!result.ok) throw new Error(result.message || "粘贴文字样式失败");

    if (result.textAlign) {
      renderTextAlignState(result.textAlign);
    }
    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function pickFolderForSlot(slot) {
  const current = getFolderConfig(slot);
  const result = await callHostJson(
    `psqt_pickFolder(${JSON.stringify(`选择快捷文件夹 ${slot}`)}, ${JSON.stringify(current.path)})`,
    { timeoutMs: 0 }
  );
  if (!result.ok) throw new Error(result.message || "选择文件夹失败");
  if (result.cancelled || !result.folder) return null;

  const defaultSlotName = slot === 1 ? "目录1" : "目录2";
  const nextLabel =
    current.label && current.label !== defaultSlotName
      ? current.label
      : (result.folderName || defaultSlotName).slice(0, 8);

  const updated = { label: nextLabel, path: result.folder };
  setFolderConfig(slot, updated);
  return updated;
}

/**
 * Fast Node.js folder opener (~5ms, bypasses Photoshop ExtendScript thread).
 */
function tryOpenFolderViaNode(folderPath) {
  const node = getNodeModules();
  if (!node) return null;

  if (!node.fs.existsSync(folderPath)) {
    throw new Error(`文件夹不存在：${folderPath}`);
  }

  const child = node.cp.spawn("explorer.exe", [folderPath], {
    detached: true,
    stdio: "ignore",
    windowsHide: false
  });
  child.unref();
  return node.path.basename(folderPath) || folderPath;
}

async function handleQuickFolderClick(slot) {
  setActionButtonsDisabled(true);
  try {
    let cfg = getFolderConfig(slot);
    if (!cfg.path) {
      cfg = await pickFolderForSlot(slot);
      if (!cfg) {
        setStatus(`已取消配置目录 ${slot}`, "idle");
        return;
      }
    }

    const openedName = tryOpenFolderViaNode(cfg.path);
    if (openedName !== null) {
      setStatus(`已打开文件夹：${openedName}`, "success");
      return;
    }

    const result = await callHostJson(`psqt_openFolder(${JSON.stringify(cfg.path)})`);
    if (!result.ok) throw new Error(result.message || "打开文件夹失败");
    setStatus(result.message, "success");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handlePickFolderSlotClick(slot) {
  setActionButtonsDisabled(true);
  try {
    const updated = await pickFolderForSlot(slot);
    if (updated) {
      setStatus(`已设置「${updated.label}」：${updated.path}`, "success");
    }
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

/**
 * Fast native Win32 app launcher/switcher (~25ms via launch-app.exe, fallback to launch-app.ps1).
 */
function runAppSwitcherNode(appPath) {
  return new Promise((resolve, reject) => {
    const node = getNodeModules();
    if (!node) {
      reject(new Error("NO_NODE"));
      return;
    }

    if (!node.fs.existsSync(appPath)) {
      reject(new Error(`找不到软件文件：${appPath}`));
      return;
    }

    getCepBridge();
    const nativeExe = node.path.join(cachedExtRootWin, "bin", "launch-app.exe");
    const ps1Fallback = node.path.join(cachedExtRootWin, "bin", "launch-app.ps1");

    const cmd = node.fs.existsSync(nativeExe) ? nativeExe : "powershell.exe";
    const args =
      cmd === nativeExe
        ? [appPath]
        : [
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-File",
            ps1Fallback,
            "-TargetPath",
            appPath
          ];

    node.cp.execFile(
      cmd,
      args,
      { windowsHide: true, timeout: 8000 },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr && stderr.trim()) || err.message || "启动进程失败"));
          return;
        }
        resolve(String(stdout || "").trim());
      }
    );
  });
}

async function launchAppItem(appItem) {
  setActionButtonsDisabled(true);
  setStatus(`正在跳转到 ${appItem.name}...`, "idle");

  try {
    try {
      const outcome = await runAppSwitcherNode(appItem.path);
      const verb = outcome === "ACTIVATED" ? "已切换到" : "已启动";
      setStatus(`${verb} ${appItem.name}`, "success");
    } catch (nodeErr) {
      if (nodeErr && nodeErr.message && nodeErr.message.indexOf("找不到软件文件") === 0) {
        throw nodeErr;
      }
      const result = await callHostJson(
        `psqt_launchAppFallback(${JSON.stringify(appItem.path)})`
      );
      if (!result.ok) throw new Error(result.message || "跳转软件失败");
      setStatus(`已跳转到 ${appItem.name}`, "success");
    }
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleAddAppClick() {
  setActionButtonsDisabled(true);
  try {
    const result = await callHostJson("psqt_pickAppFile()", { timeoutMs: 0 });
    if (!result.ok) throw new Error(result.message || "选择软件失败");
    if (result.cancelled || !result.path) return null;

    const apps = appState.apps.slice();
    const item = { name: result.name, path: result.path };
    apps.push(item);
    saveAppsConfig(apps);
    setStatus(`已添加软件：${item.name}`, "success");
    return item;
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "error");
    return null;
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function handleAppLauncherClick() {
  const apps = appState.apps;
  if (apps.length === 0) {
    const added = await handleAddAppClick();
    if (added) {
      await launchAppItem(added);
    }
    return;
  }

  if (apps.length === 1) {
    await launchAppItem(apps[0]);
    return;
  }

  const isHidden = appMenu.hasAttribute("hidden");
  if (isHidden) {
    settingsPanel.setAttribute("hidden", "");
    settingsBtnText.textContent = "设置";
    renderAppMenuChips();
    appMenu.removeAttribute("hidden");
  } else {
    appMenu.setAttribute("hidden", "");
  }
}

// Close popovers when clicking outside or pressing Escape
document.addEventListener("click", (e) => {
  if (!appMenu.hasAttribute("hidden")) {
    if (!appMenu.contains(e.target) && !btnAppLauncher.contains(e.target)) {
      appMenu.setAttribute("hidden", "");
    }
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!appMenu.hasAttribute("hidden")) {
      appMenu.setAttribute("hidden", "");
    } else if (!settingsPanel.hasAttribute("hidden")) {
      settingsPanel.setAttribute("hidden", "");
      settingsBtnText.textContent = "设置";
    }
  }
});

// Settings persistence listeners
optUnlockBg.addEventListener("change", () => {
  localStorage.setItem(STORAGE_KEYS.UNLOCK_BG, String(optUnlockBg.checked));
});

optMultiLayer.addEventListener("change", () => {
  localStorage.setItem(STORAGE_KEYS.MULTI_LAYER, String(optMultiLayer.checked));
});

optPreferDocDir.addEventListener("change", () => {
  localStorage.setItem(STORAGE_KEYS.PREFER_DOC_DIR, String(optPreferDocDir.checked));
});

optStretchFit.addEventListener("change", () => {
  localStorage.setItem(STORAGE_KEYS.STRETCH_FIT, String(optStretchFit.checked));
});

optExportTimestamp.addEventListener("change", () => {
  localStorage.setItem(STORAGE_KEYS.EXPORT_TIMESTAMP, String(optExportTimestamp.checked));
});

optRepaintDiff.addEventListener("change", () => {
  localStorage.setItem(STORAGE_KEYS.REPAINT_DIFF, String(optRepaintDiff.checked));
});

optSliceOpenFolder.addEventListener("change", () => {
  localStorage.setItem(STORAGE_KEYS.SLICE_OPEN_FOLDER, String(optSliceOpenFolder.checked));
});

inputSliceHeight.addEventListener("change", () => {
  let val = parseInt(inputSliceHeight.value, 10);
  if (!Number.isFinite(val) || val < 200) val = 1500;
  if (val > 28000) val = 28000;
  inputSliceHeight.value = String(val);
  localStorage.setItem(STORAGE_KEYS.SLICE_HEIGHT, String(val));
});

selectJpgQuality.addEventListener("change", () => {
  localStorage.setItem(STORAGE_KEYS.JPG_QUALITY, selectJpgQuality.value);
});

inputFolder1Label.addEventListener("change", () => {
  const cfg = { ...getFolderConfig(1), label: inputFolder1Label.value.trim() || "目录1" };
  setFolderConfig(1, cfg);
});

inputFolder2Label.addEventListener("change", () => {
  const cfg = { ...getFolderConfig(2), label: inputFolder2Label.value.trim() || "目录2" };
  setFolderConfig(2, cfg);
});

// Action button listeners
btnToggleSettings.addEventListener("click", handleToggleSettings);
btnLevelsClip.addEventListener("click", handleLevelsClipClick);
btnPickDir.addEventListener("click", handlePickSaveDirClick);
btnSaveTimestamp.addEventListener("click", handleSaveTimestampClick);
btnToggleSnap.addEventListener("click", handleToggleSnapClick);
btnResize1440.addEventListener("click", handleResize1440Click);
btnBlackMask.addEventListener("click", handleBlackMaskClick);
btnFitCanvas.addEventListener("click", handleFitCanvasClick);
btnAlignLeft.addEventListener("click", (e) => {
  e.stopPropagation();
  runResetAlignAction("left", "psqt_doTextAlignLeft()", "左对齐");
});
btnAlignCenter.addEventListener("click", (e) => {
  e.stopPropagation();
  runResetAlignAction("center", "psqt_doTextAlignCenter()", "居中对齐");
});
btnAlignRight.addEventListener("click", (e) => {
  e.stopPropagation();
  runResetAlignAction("right", "psqt_doTextAlignRight()", "右对齐");
});
btnCopyTextStyle.addEventListener("click", handleCopyTextStyleClick);
btnPasteTextStyle.addEventListener("click", handlePasteTextStyleClick);
btnRepaintCapture.addEventListener("click", handleRepaintCaptureClick);
btnRepaintPaste.addEventListener("click", handleRepaintPasteClick);
btnRepaintFinish.addEventListener("click", handleRepaintFinishClick);
btnTrimTransparent.addEventListener("click", handleTrimTransparentClick);
btnExportJpg.addEventListener("click", handleQuickExportJpgClick);
btnSliceLong.addEventListener("click", handleSliceLongClick);
btnPickExportJpg.addEventListener("click", handlePickExportJpgDirClick);
btnFolder1.addEventListener("click", () => handleQuickFolderClick(1));
btnFolder2.addEventListener("click", () => handleQuickFolderClick(2));
btnPickFolder1.addEventListener("click", () => handlePickFolderSlotClick(1));
btnPickFolder2.addEventListener("click", () => handlePickFolderSlotClick(2));
btnAddApp.addEventListener("click", handleAddAppClick);
btnAppLauncher.addEventListener("click", handleAppLauncherClick);

window.addEventListener("focus", () => {
  if (!checkHotReloadOnDisk()) refreshSnapState(false);
});
document.body.addEventListener("mouseenter", () => {
  if (!checkHotReloadOnDisk()) refreshSnapState(false);
});

function renderPluginUpdatedTime(mtimeMs) {
  if (!pluginUpdatedAtEl) return;
  const dt = mtimeMs > 0 ? new Date(mtimeMs) : new Date();
  const pad2 = (n) => (n < 10 ? `0${n}` : String(n));
  const shortText = `更新 ${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  const fullText = `v${EXPECTED_HOST_VERSION} · 更新于 ${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`;
  pluginUpdatedAtEl.textContent = shortText;
  pluginUpdatedAtEl.title = fullText;
}

// Fast synchronous paint initialization (zero ExtendScript IPC before first frame)
bootBundleMtime = getBundleMaxMtime();
renderPluginUpdatedTime(bootBundleMtime);
syncPhotoshopTheme();
restorePreferences();

// Defer ExtendScript IPC & event subscriptions until after first UI paint
requestAnimationFrame(() => {
  setTimeout(() => {
    registerPhotoshopListeners();
    refreshSnapState(true);
  }, 0);
});
