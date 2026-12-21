/**
 * PS 常用工具箱 - ExtendScript 宿主脚本（高性能与高稳定性优化版，兼容 Photoshop CC 2018 ~ 2022+）
 */

var PSQT_HOST_VERSION = "2.0.0";
var PSQT_C2T_CACHE = {};
var PSQT_S2T_CACHE = {};
var PSQT_VIEW_MENU_INDEX = -1;
var PSQT_SNAP_ITEM_INDEX = -1;

function psqt_c2t(code) {
  var id = PSQT_C2T_CACHE[code];
  if (id === undefined) {
    id = app.charIDToTypeID(code);
    PSQT_C2T_CACHE[code] = id;
  }
  return id;
}

function psqt_s2t(name) {
  var id = PSQT_S2T_CACHE[name];
  if (id === undefined) {
    id = app.stringIDToTypeID(name);
    PSQT_S2T_CACHE[name] = id;
  }
  return id;
}

function psqt_escapeJsonString(str) {
  return String(str).replace(/[\\"\x00-\x1f]/g, function (ch) {
    switch (ch) {
      case "\\":
        return "\\\\";
      case '"':
        return '\\"';
      case "\b":
        return "\\b";
      case "\f":
        return "\\f";
      case "\n":
        return "\\n";
      case "\r":
        return "\\r";
      case "\t":
        return "\\t";
      default:
        var hex = ch.charCodeAt(0).toString(16);
        return "\\u" + ("0000" + hex).slice(-4);
    }
  });
}

function psqt_result(ok, message, extra) {
  var parts = [
    '"ok":' + (ok ? "true" : "false"),
    '"message":"' + psqt_escapeJsonString(message) + '"'
  ];
  if (extra) {
    for (var key in extra) {
      if (extra.hasOwnProperty(key)) {
        var val = extra[key];
        if (typeof val === "number" && isFinite(val)) {
          parts.push('"' + psqt_escapeJsonString(key) + '":' + val);
        } else if (typeof val === "boolean") {
          parts.push('"' + psqt_escapeJsonString(key) + '":' + (val ? "true" : "false"));
        } else if (val !== undefined && val !== null) {
          parts.push('"' + psqt_escapeJsonString(key) + '":"' + psqt_escapeJsonString(val) + '"');
        }
      }
    }
  }
  return "{" + parts.join(",") + "}";
}

function psqt_ping() {
  return psqt_result(true, "ready", { version: PSQT_HOST_VERSION });
}

function psqt_isUnsupportedLayerMode(doc) {
  return doc.mode === DocumentMode.BITMAP || doc.mode === DocumentMode.INDEXEDCOLOR;
}

function psqt_getSelectedLayerIds() {
  var ids = [];
  var targetLayersKey = psqt_s2t("targetLayersIDs");
  try {
    var ref = new ActionReference();
    ref.putProperty(psqt_c2t("Prpr"), targetLayersKey);
    ref.putEnumerated(psqt_c2t("Dcmn"), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
    var desc = executeActionGet(ref);
    if (desc.hasKey(targetLayersKey)) {
      var list = desc.getList(targetLayersKey);
      for (var i = 0; i < list.count; i++) {
        ids.push(list.getReference(i).getIdentifier());
      }
    }
  } catch (e) {
    // Fallback to activeLayer below when targetLayersIDs is unavailable.
  }

  if (ids.length === 0 && app.activeDocument && app.activeDocument.activeLayer) {
    ids.push(app.activeDocument.activeLayer.id);
  }
  return ids;
}

function psqt_isLayerBackgroundById(layerId) {
  try {
    var bgKey = psqt_s2t("background");
    var ref = new ActionReference();
    ref.putProperty(psqt_c2t("Prpr"), bgKey);
    ref.putIdentifier(psqt_c2t("Lyr "), layerId);
    var desc = executeActionGet(ref);
    if (desc.hasKey(bgKey)) {
      return desc.getBoolean(bgKey);
    }
  } catch (e) {
    // Ignore and fallback below.
  }
  return false;
}

function psqt_selectLayerById(layerId) {
  var desc = new ActionDescriptor();
  var ref = new ActionReference();
  ref.putIdentifier(psqt_c2t("Lyr "), layerId);
  desc.putReference(psqt_c2t("null"), ref);
  desc.putBoolean(psqt_c2t("MkVs"), false);
  executeAction(psqt_c2t("slct"), desc, DialogModes.NO);
}

function psqt_makeLevelsAdjustmentLayer() {
  var desc = new ActionDescriptor();
  var ref = new ActionReference();
  ref.putClass(psqt_s2t("adjustmentLayer"));
  desc.putReference(psqt_c2t("null"), ref);

  var adjDesc = new ActionDescriptor();
  var levelsDesc = new ActionDescriptor();
  levelsDesc.putEnumerated(
    psqt_s2t("presetKind"),
    psqt_s2t("presetKindType"),
    psqt_s2t("presetKindDefault")
  );
  adjDesc.putObject(psqt_c2t("Type"), psqt_c2t("Lvls"), levelsDesc);
  desc.putObject(psqt_c2t("Usng"), psqt_c2t("AdjL"), adjDesc);

  executeAction(psqt_c2t("Mk  "), desc, DialogModes.NO);
}

/**
 * 为当前选中图层添加「色阶」调整图层并置入下方图层（创建剪贴蒙版）。
 * @param {boolean} unlockBackground 遇到背景图层时是否自动解锁
 * @param {boolean} applyToEachSelected 多选图层时是否为每个图层分别添加
 */
function psqt_addLevelsAndClip(unlockBackground, applyToEachSelected) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  if (psqt_isUnsupportedLayerMode(doc)) {
    return psqt_result(
      false,
      "当前文档为位图或索引颜色模式，无法添加调整图层，请先在「图像 -> 模式」中转为 RGB 颜色。"
    );
  }

  var selectedIds = psqt_getSelectedLayerIds();
  if (selectedIds.length === 0) {
    return psqt_result(false, "请先选中至少一个目标图层。");
  }

  var targetIds = applyToEachSelected ? selectedIds : [selectedIds[0]];

  // Non-destructive pre-check by layer ID (does not alter user layer selection).
  if (!unlockBackground) {
    for (var i = 0; i < targetIds.length; i++) {
      var isBg =
        targetIds.length === 1 && doc.activeLayer && doc.activeLayer.id === targetIds[0]
          ? Boolean(doc.activeLayer.isBackgroundLayer)
          : psqt_isLayerBackgroundById(targetIds[i]);
      if (isBg) {
        return psqt_result(
          false,
          "选中的是锁定的「背景」图层，无法直接创建剪贴蒙版。请先解锁背景图层，或勾选「背景图层自动解锁」。"
        );
      }
    }
  }

  var state = {
    count: 0,
    unlockedBackground: false
  };

  $.global.__psqt_runLevels = function () {
    for (var j = 0; j < targetIds.length; j++) {
      if (targetIds.length > 1 || !doc.activeLayer || doc.activeLayer.id !== targetIds[j]) {
        psqt_selectLayerById(targetIds[j]);
      }
      var targetLayer = doc.activeLayer;

      if (targetLayer.isBackgroundLayer) {
        targetLayer.isBackgroundLayer = false;
        state.unlockedBackground = true;
      }

      psqt_makeLevelsAdjustmentLayer();
      doc.activeLayer.grouped = true;
      state.count++;
    }
  };

  try {
    doc.suspendHistory("添加色阶并置入下方图层", "$.global.__psqt_runLevels()");
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runLevels;
  }

  return psqt_result(true, "完成", {
    count: state.count,
    unlockedBackground: state.unlockedBackground
  });
}

function psqt_pad2(n) {
  return n < 10 ? "0" + n : String(n);
}

function psqt_getTimestampName() {
  var d = new Date();
  return (
    String(d.getFullYear()) +
    psqt_pad2(d.getMonth() + 1) +
    psqt_pad2(d.getDate()) +
    psqt_pad2(d.getHours()) +
    psqt_pad2(d.getMinutes()) +
    psqt_pad2(d.getSeconds())
  );
}

function psqt_sanitizeFileName(name) {
  var cleaned = String(name)
    .replace(/[\\\/:\*\?"<>\|]+/g, "_")
    .replace(/^\s+|\s+$/g, "");
  return cleaned || psqt_getTimestampName();
}

function psqt_getDefaultSaveFolder(preferDocDir, fallbackDir) {
  if (preferDocDir && app.documents.length > 0) {
    try {
      return app.activeDocument.path.fsName;
    } catch (e) {
      // Unsaved document has no path yet; fall through to fallbackDir.
    }
  }

  if (fallbackDir) {
    var f = new Folder(fallbackDir);
    if (f.exists) {
      return f.fsName;
    }
  }

  return Folder.desktop.fsName;
}

/**
 * 打开 Photoshop 原生「存储为」对话框，并默认填入当前时间文件名（如 20261217112221.psd）。
 */
function psqt_saveAsWithTimestamp(preferDocDir, fallbackDir) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开或新建一个文档。");
  }

  var targetDir = psqt_getDefaultSaveFolder(preferDocDir, fallbackDir);
  var fileName = psqt_getTimestampName() + ".psd";
  var targetFile = new File(targetDir + "/" + fileName);

  try {
    var saveDesc = new ActionDescriptor();
    var psdDesc = new ActionDescriptor();
    psdDesc.putBoolean(psqt_s2t("maximizeCompatibility"), true);

    saveDesc.putObject(psqt_s2t("as"), psqt_s2t("photoshop35Format"), psdDesc);
    saveDesc.putPath(psqt_s2t("in"), targetFile);
    saveDesc.putBoolean(psqt_s2t("lowerCase"), true);
    saveDesc.putEnumerated(psqt_s2t("saveStage"), psqt_s2t("saveStageType"), psqt_s2t("saveBegin"));

    var resDesc = executeAction(psqt_s2t("save"), saveDesc, DialogModes.ALL);

    var savedFilePath = targetFile.fsName;
    var savedFolderPath = targetDir;
    var inKey = psqt_s2t("in");

    if (resDesc && resDesc.hasKey(inKey)) {
      var savedFile = resDesc.getPath(inKey);
      if (savedFile) {
        savedFilePath = savedFile.fsName;
        if (savedFile.parent) {
          savedFolderPath = savedFile.parent.fsName;
        }
      }
    } else {
      try {
        savedFolderPath = app.activeDocument.path.fsName;
        savedFilePath = app.activeDocument.fullName.fsName;
      } catch (ignore) {}
    }

    return psqt_result(true, "已保存", {
      cancelled: false,
      fileName: fileName,
      savedPath: savedFilePath,
      savedFolder: savedFolderPath
    });
  } catch (err) {
    if (err && err.number === 8007) {
      return psqt_result(true, "已取消保存", { cancelled: true });
    }
    return psqt_result(false, err && err.message ? err.message : String(err));
  }
}

function psqt_cleanMenuTitle(title) {
  return String(title)
    .replace(/\t.*$/, "")
    .replace(/[\(（]&?[A-Za-z0-9][\)）]/g, "")
    .replace(/&/g, "")
    .replace(/\s+/g, "");
}

function psqt_isViewMenuTitle(rawTitle) {
  var t = psqt_cleanMenuTitle(rawTitle);
  return t === "视图" || t === "檢視" || t.toLowerCase() === "view";
}

function psqt_isSnapMenuTitle(rawTitle) {
  var t = psqt_cleanMenuTitle(rawTitle);
  return t === "对齐" || t === "對齊" || t.toLowerCase() === "snap";
}

function psqt_findMenuSnapChecked() {
  var menuBarKey = psqt_s2t("menuBarInfo");
  var submenuKey = psqt_s2t("submenu");
  var titleKey = psqt_s2t("title");
  var checkedKey = psqt_s2t("checked");

  var ref = new ActionReference();
  ref.putProperty(psqt_s2t("property"), menuBarKey);
  ref.putEnumerated(psqt_s2t("application"), psqt_s2t("ordinal"), psqt_s2t("targetEnum"));

  var menuBarDesc = executeActionGet(ref);
  if (!menuBarDesc.hasKey(menuBarKey)) {
    return null;
  }

  var topMenus = menuBarDesc.getObjectValue(menuBarKey).getList(submenuKey);

  // Fast path using cached menu indices when valid.
  if (PSQT_VIEW_MENU_INDEX >= 0 && PSQT_VIEW_MENU_INDEX < topMenus.count) {
    var cachedTop = topMenus.getObjectValue(PSQT_VIEW_MENU_INDEX);
    if (
      cachedTop.hasKey(titleKey) &&
      psqt_isViewMenuTitle(cachedTop.getString(titleKey)) &&
      cachedTop.hasKey(submenuKey)
    ) {
      var cachedSubs = cachedTop.getList(submenuKey);
      if (PSQT_SNAP_ITEM_INDEX >= 0 && PSQT_SNAP_ITEM_INDEX < cachedSubs.count) {
        var cachedItem = cachedSubs.getObjectValue(PSQT_SNAP_ITEM_INDEX);
        if (
          cachedItem.hasKey(titleKey) &&
          psqt_isSnapMenuTitle(cachedItem.getString(titleKey))
        ) {
          return cachedItem.hasKey(checkedKey) ? cachedItem.getBoolean(checkedKey) : false;
        }
      }
    }
  }

  // Full scan fallback (updates cached indices for subsequent O(1) lookups).
  for (var i = 0; i < topMenus.count; i++) {
    var menuObj = topMenus.getObjectValue(i);
    if (!menuObj.hasKey(titleKey)) continue;
    if (!psqt_isViewMenuTitle(menuObj.getString(titleKey))) continue;
    if (!menuObj.hasKey(submenuKey)) continue;

    PSQT_VIEW_MENU_INDEX = i;
    var subMenus = menuObj.getList(submenuKey);

    for (var j = 0; j < subMenus.count; j++) {
      var subItem = subMenus.getObjectValue(j);
      if (!subItem.hasKey(titleKey)) continue;
      if (psqt_isSnapMenuTitle(subItem.getString(titleKey))) {
        PSQT_SNAP_ITEM_INDEX = j;
        return subItem.hasKey(checkedKey) ? subItem.getBoolean(checkedKey) : false;
      }
    }
  }

  return null;
}

/**
 * 查询当前「视图 -> 对齐」是否开启。
 */
function psqt_getSnapState() {
  if (app.documents.length === 0) {
    return psqt_result(true, "未打开文档", { available: false, enabled: false });
  }

  try {
    var checked = psqt_findMenuSnapChecked();
    if (checked === null) {
      return psqt_result(true, "未能读取对齐状态", { available: false, enabled: false });
    }
    return psqt_result(true, checked ? "对齐已开启" : "对齐已关闭", {
      available: true,
      enabled: checked
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  }
}

/**
 * 切换「视图 -> 对齐」开关并返回切换后的真实状态。
 */
function psqt_toggleSnap() {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先打开一个文档后再切换对齐开关。");
  }

  try {
    app.runMenuItem(psqt_s2t("snap"));
    var checked = psqt_findMenuSnapChecked();
    if (checked === null) {
      return psqt_result(true, "已切换对齐", { available: false, enabled: false });
    }
    return psqt_result(true, checked ? "对齐已开启" : "对齐已关闭", {
      available: true,
      enabled: checked
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  }
}

/**
 * 将当前图像大小等比例调整为 1440px 宽度（高度随宽度比例变化）。
 */
function psqt_resizeWidth1440() {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  var prevUnits = app.preferences.rulerUnits;
  app.preferences.rulerUnits = Units.PIXELS;

  try {
    var curW = Math.round(doc.width.as("px"));
    var curH = Math.round(doc.height.as("px"));
    if (curW === 1440) {
      return psqt_result(true, "当前宽度已是 1440×" + curH + " px", {
        width: curW,
        height: curH
      });
    }

    $.global.__psqt_runResize1440 = function () {
      var method = ResampleMethod.AUTOMATIC ? ResampleMethod.AUTOMATIC : ResampleMethod.BICUBIC;
      doc.resizeImage(UnitValue(1440, "px"), null, null, method);
    };

    doc.suspendHistory("图像宽度调整为 1440px", "$.global.__psqt_runResize1440()");
    var newW = Math.round(doc.width.as("px"));
    var newH = Math.round(doc.height.as("px"));
    return psqt_result(true, "已调至 " + newW + "×" + newH + " px", {
      width: newW,
      height: newH
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runResize1440;
    app.preferences.rulerUnits = prevUnits;
  }
}

/**
 * 通用文件夹选择弹窗。
 */
function psqt_pickFolder(title, currentDir) {
  var startFolder = currentDir ? new Folder(currentDir) : Folder.desktop;
  if (!startFolder.exists) {
    startFolder = Folder.desktop;
  }
  var chosen = startFolder.selectDlg(title || "选择文件夹");
  if (!chosen) {
    return psqt_result(true, "已取消选择", { cancelled: true });
  }
  return psqt_result(true, "已选择目录", {
    cancelled: false,
    folder: chosen.fsName,
    folderName: decodeURI(chosen.name) || chosen.fsName
  });
}

/**
 * 打开指定文件夹到 Windows 资源管理器（ExtendScript 备用路径）。
 */
function psqt_openFolder(folderPath) {
  if (!folderPath) {
    return psqt_result(false, "尚未配置文件夹路径。");
  }
  var folder = new Folder(folderPath);
  if (!folder.exists) {
    return psqt_result(false, "文件夹不存在：" + folderPath);
  }
  var ok = folder.execute();
  if (!ok) {
    return psqt_result(false, "无法打开文件夹：" + folderPath);
  }
  return psqt_result(true, "已打开文件夹：" + (decodeURI(folder.name) || folder.fsName));
}

/**
 * 选择要跳转的程序或快捷方式（.exe / .lnk）。
 */
function psqt_pickAppFile() {
  var filter = "程序与快捷方式:*.exe;*.lnk;*.bat;*.cmd,所有文件:*.*";
  var chosen = File.openDialog("选择要跳转的软件（.exe 或桌面快捷方式 .lnk）", filter, false);
  if (!chosen) {
    return psqt_result(true, "已取消选择", { cancelled: true });
  }
  var rawName = decodeURI(chosen.name);
  var displayName = rawName.replace(/\.(exe|lnk|bat|cmd)$/i, "");
  return psqt_result(true, "已选择软件", {
    cancelled: false,
    path: chosen.fsName,
    name: displayName || rawName
  });
}

/**
 * ExtendScript 备用方案：直接调用系统打开程序或快捷方式。
 */
function psqt_launchAppFallback(appPath) {
  if (!appPath) {
    return psqt_result(false, "尚未配置软件路径。");
  }
  var target = new File(appPath);
  if (!target.exists) {
    return psqt_result(false, "找不到软件文件：" + appPath);
  }
  var ok = target.execute();
  if (!ok) {
    return psqt_result(false, "启动软件失败：" + appPath);
  }
  return psqt_result(true, "已跳转软件");
}

function psqt_activeLayerHasUserMask() {
  try {
    var key = psqt_s2t("hasUserMask");
    var ref = new ActionReference();
    ref.putProperty(psqt_c2t("Prpr"), key);
    ref.putEnumerated(psqt_c2t("Lyr "), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
    var desc = executeActionGet(ref);
    return desc.hasKey(key) ? desc.getBoolean(key) : false;
  } catch (e) {
    return false;
  }
}

function psqt_selectActiveLayerMaskChannel() {
  var desc = new ActionDescriptor();
  var ref = new ActionReference();
  ref.putEnumerated(psqt_c2t("Chnl"), psqt_c2t("Chnl"), psqt_c2t("Msk "));
  desc.putReference(psqt_c2t("null"), ref);
  desc.putBoolean(psqt_c2t("MkVs"), false);
  executeAction(psqt_c2t("slct"), desc, DialogModes.NO);
}

function psqt_fillActiveTargetBlack() {
  var desc = new ActionDescriptor();
  desc.putEnumerated(psqt_c2t("Usng"), psqt_c2t("FlCn"), psqt_c2t("Blck"));
  desc.putUnitDouble(psqt_c2t("Opct"), psqt_c2t("#Prc"), 100.0);
  desc.putEnumerated(psqt_c2t("Md  "), psqt_c2t("BlnM"), psqt_c2t("Nrml"));
  executeAction(psqt_c2t("Fl  "), desc, DialogModes.NO);
}

/**
 * 为当前选中图层添加蒙版并填充为黑色（若已有蒙版则直接将其填充为黑色）。
 */
function psqt_addBlackMask(unlockBackground) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  if (psqt_isUnsupportedLayerMode(doc)) {
    return psqt_result(
      false,
      "当前文档为位图或索引颜色模式，无法添加图层蒙版，请先转为 RGB 颜色。"
    );
  }

  var targetLayer = doc.activeLayer;
  if (!targetLayer) {
    return psqt_result(false, "请先选中一个目标图层。");
  }

  if (targetLayer.isBackgroundLayer && !unlockBackground) {
    return psqt_result(
      false,
      "背景图层无法直接添加蒙版。请先解锁背景图层，或勾选「背景图层自动解锁」。"
    );
  }

  if (!targetLayer.isBackgroundLayer && targetLayer.allLocked) {
    return psqt_result(false, "当前图层已完全锁定，请先解锁图层后再添加蒙版。");
  }

  var state = {
    filledExisting: false
  };

  $.global.__psqt_runBlackMask = function () {
    var layer = doc.activeLayer;
    if (layer.isBackgroundLayer) {
      layer.isBackgroundLayer = false;
    }

    if (psqt_activeLayerHasUserMask()) {
      psqt_selectActiveLayerMaskChannel();
      psqt_fillActiveTargetBlack();
      state.filledExisting = true;
    } else {
      var desc = new ActionDescriptor();
      desc.putClass(psqt_c2t("Nw  "), psqt_c2t("Chnl"));
      var ref = new ActionReference();
      ref.putEnumerated(psqt_c2t("Chnl"), psqt_c2t("Chnl"), psqt_c2t("Msk "));
      desc.putReference(psqt_c2t("At  "), ref);
      desc.putEnumerated(psqt_c2t("Usng"), psqt_c2t("UsrM"), psqt_c2t("HdAl"));
      executeAction(psqt_c2t("Mk  "), desc, DialogModes.NO);
    }
  };

  try {
    doc.suspendHistory("添加黑色蒙版", "$.global.__psqt_runBlackMask()");
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runBlackMask;
  }

  return psqt_result(
    true,
    state.filledExisting ? "已将现有蒙版填充为黑色" : "已添加黑色蒙版"
  );
}

function psqt_getLayerBoundsPx(layer) {
  var b = layer.boundsNoEffects ? layer.boundsNoEffects : layer.bounds;
  return [b[0].as("px"), b[1].as("px"), b[2].as("px"), b[3].as("px")];
}

/**
 * 将当前图层放大/调整到与画布一样大并居中对齐。
 */
function psqt_fitLayerToCanvas(stretchMode) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  var layer = doc.activeLayer;
  if (!layer) {
    return psqt_result(false, "请先选中一个目标图层。");
  }

  if (layer.isBackgroundLayer) {
    return psqt_result(true, "当前为背景图层，已与画布一样大");
  }

  if (layer.allLocked || layer.positionLocked || layer.pixelsLocked) {
    return psqt_result(false, "当前图层处于锁定状态，请先解锁后再调整尺寸。");
  }

  var prevUnits = app.preferences.rulerUnits;
  app.preferences.rulerUnits = Units.PIXELS;

  var state = {
    newW: 0,
    newH: 0
  };

  $.global.__psqt_runFitCanvas = function () {
    var canvasW = doc.width.as("px");
    var canvasH = doc.height.as("px");

    var b = psqt_getLayerBoundsPx(layer);
    var layerW = b[2] - b[0];
    var layerH = b[3] - b[1];

    if (layerW <= 0 || layerH <= 0) {
      throw new Error("当前图层为空白图层，无法计算尺寸。");
    }

    var scaleX, scaleY;
    if (stretchMode) {
      scaleX = (canvasW / layerW) * 100;
      scaleY = (canvasH / layerH) * 100;
    } else {
      var uniformScale = Math.max(canvasW / layerW, canvasH / layerH) * 100;
      scaleX = uniformScale;
      scaleY = uniformScale;
    }

    var bAfter = b;
    if (Math.abs(scaleX - 100) >= 0.01 || Math.abs(scaleY - 100) >= 0.01) {
      layer.resize(scaleX, scaleY, AnchorPosition.MIDDLECENTER);
      bAfter = psqt_getLayerBoundsPx(layer);
    }

    var dx = canvasW / 2 - (bAfter[0] + bAfter[2]) / 2;
    var dy = canvasH / 2 - (bAfter[1] + bAfter[3]) / 2;
    if (Math.abs(dx) >= 0.05 || Math.abs(dy) >= 0.05) {
      layer.translate(dx, dy);
    }

    state.newW = Math.round(bAfter[2] - bAfter[0]);
    state.newH = Math.round(bAfter[3] - bAfter[1]);
  };

  try {
    doc.suspendHistory("图层放大至画布大小", "$.global.__psqt_runFitCanvas()");
    return psqt_result(
      true,
      "图层已适配画布（" + state.newW + "×" + state.newH + " px）"
    );
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runFitCanvas;
    app.preferences.rulerUnits = prevUnits;
  }
}

function psqt_isDocumentSaved(doc) {
  try {
    var p = doc.path;
    return Boolean(p);
  } catch (e) {
    return false;
  }
}

function psqt_buildUniqueExportFile(folderObj, baseName, ext) {
  var folderPath = folderObj.fsName;
  var candidate = new File(folderPath + "/" + baseName + "." + ext);
  if (!candidate.exists) {
    return candidate;
  }
  for (var index = 1; index <= 9999; index++) {
    candidate = new File(folderPath + "/" + baseName + "_" + index + "." + ext);
    if (!candidate.exists) {
      return candidate;
    }
  }
  return new File(folderPath + "/" + baseName + "_" + psqt_getTimestampName() + "." + ext);
}

function psqt_saveWithFormat(doc, outFile, format, jpgQuality, trimPngTransparent) {
  var saveOpts;
  if (format === "png") {
    saveOpts = new PNGSaveOptions();
    // Level 2 balances rapid PNG encoding on large 1440px+ images with good compression.
    saveOpts.compression = 2;
    saveOpts.interlaced = false;
  } else {
    saveOpts = new JPEGSaveOptions();
    saveOpts.quality = jpgQuality;
    saveOpts.embedColorProfile = true;
    saveOpts.formatOptions = FormatOptions.STANDARDBASELINE;
    saveOpts.matte = MatteType.NONE;
  }

  var needsTrimCopy = format === "png" && Boolean(trimPngTransparent);
  var needsRgb8Copy =
    doc.bitsPerChannel !== BitsPerChannelType.EIGHT ||
    doc.mode === DocumentMode.LAB ||
    doc.mode === DocumentMode.DUOTONE ||
    doc.mode === DocumentMode.MULTICHANNEL ||
    doc.mode === DocumentMode.BITMAP ||
    (format === "png" && doc.mode === DocumentMode.CMYK);

  if (!needsTrimCopy && !needsRgb8Copy) {
    doc.saveAs(outFile, saveOpts, true, Extension.LOWERCASE);
    return;
  }

  // Merge visible layers when duplicating multi-layer docs: retains PNG transparency while avoiding full layer-stack clone.
  var hasMultipleNodes =
    doc.layers.length > 1 || (doc.layerSets && doc.layerSets.length > 0);
  var tempDoc = doc.duplicate("__psqt_export_tmp", hasMultipleNodes);
  try {
    if (needsTrimCopy) {
      try {
        tempDoc.trim(TrimType.TRANSPARENT, true, true, true, true);
      } catch (ignoreTrim) {}
    }
    if (needsRgb8Copy) {
      if (tempDoc.mode !== DocumentMode.RGB) {
        tempDoc.changeMode(ChangeMode.RGB);
      }
      if (tempDoc.bitsPerChannel !== BitsPerChannelType.EIGHT) {
        tempDoc.bitsPerChannel = BitsPerChannelType.EIGHT;
      }
    }
    tempDoc.saveAs(outFile, saveOpts, true, Extension.LOWERCASE);
  } finally {
    try {
      tempDoc.close(SaveOptions.DONOTSAVECHANGES);
    } catch (ignoreClose) {}
  }
}

/**
 * 快速导出当前文档为 JPG 或 PNG 到指定文件夹（不弹窗、不改变原文档状态）。
 */
function psqt_quickExport(format, targetDir, useTimestamp, jpgQuality, trimPngTransparent) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  if (!targetDir) {
    return psqt_result(false, "尚未配置导出目录。");
  }

  var outFolder = new Folder(targetDir);
  if (!outFolder.exists && !outFolder.create()) {
    return psqt_result(false, "导出目录不存在且无法创建：" + targetDir);
  }

  var normFormat = String(format).toLowerCase() === "png" ? "png" : "jpg";
  var quality = Number(jpgQuality);
  if (isNaN(quality) || quality < 1 || quality > 12) {
    quality = 12;
  }

  var doc = app.activeDocument;
  var rawBaseName;
  if (useTimestamp || !psqt_isDocumentSaved(doc)) {
    rawBaseName = psqt_getTimestampName();
  } else {
    rawBaseName = doc.name.replace(/\.[^\.]+$/, "") || psqt_getTimestampName();
  }

  var baseName = psqt_sanitizeFileName(rawBaseName);
  var outFile = psqt_buildUniqueExportFile(outFolder, baseName, normFormat);
  var prevDialogs = app.displayDialogs;
  app.displayDialogs = DialogModes.NO;

  try {
    psqt_saveWithFormat(doc, outFile, normFormat, quality, trimPngTransparent);
    var finalName = decodeURI(outFile.name);
    return psqt_result(true, "已导出：" + finalName, {
      fileName: finalName,
      savedPath: outFile.fsName
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    app.displayDialogs = prevDialogs;
  }
}

/**
 * 裁切掉当前文档（如 PNG 透明图）四周多余的透明边距。
 */
function psqt_trimTransparent() {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  if (doc.layers.length === 1 && doc.activeLayer && doc.activeLayer.isBackgroundLayer) {
    return psqt_result(true, "当前仅有不透明背景图层，无透明边距可裁切");
  }

  var prevUnits = app.preferences.rulerUnits;
  app.preferences.rulerUnits = Units.PIXELS;

  var state = {
    beforeW: Math.round(doc.width.as("px")),
    beforeH: Math.round(doc.height.as("px")),
    afterW: 0,
    afterH: 0
  };

  $.global.__psqt_runTrimTransparent = function () {
    doc.trim(TrimType.TRANSPARENT, true, true, true, true);
  };

  try {
    doc.suspendHistory("去掉透明边", "$.global.__psqt_runTrimTransparent()");
    state.afterW = Math.round(doc.width.as("px"));
    state.afterH = Math.round(doc.height.as("px"));

    if (state.afterW === state.beforeW && state.afterH === state.beforeH) {
      return psqt_result(
        true,
        "未检测到可裁切的透明边距（" + state.afterW + "×" + state.afterH + " px）"
      );
    }

    return psqt_result(
      true,
      "已去透明边：" + state.beforeW + "×" + state.beforeH + " -> " + state.afterW + "×" + state.afterH + " px"
    );
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runTrimTransparent;
    app.preferences.rulerUnits = prevUnits;
  }
}
