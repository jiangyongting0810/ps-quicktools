/**
 * PS 常用工具箱 - ExtendScript 宿主脚本（高性能与高稳定性优化版，兼容 Photoshop CC 2018 ~ 2022+）
 */

var PSQT_HOST_VERSION = "2.6.1";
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

function psqt_selectMultipleLayersByIds(layerIds) {
  if (!layerIds || layerIds.length === 0) return;
  psqt_selectLayerById(layerIds[0]);
  for (var i = 1; i < layerIds.length; i++) {
    try {
      var desc = new ActionDescriptor();
      var ref = new ActionReference();
      ref.putIdentifier(psqt_c2t("Lyr "), layerIds[i]);
      desc.putReference(psqt_c2t("null"), ref);
      desc.putEnumerated(
        psqt_s2t("selectionModifier"),
        psqt_s2t("selectionModifierType"),
        psqt_s2t("addToSelection")
      );
      desc.putBoolean(psqt_c2t("MkVs"), false);
      executeAction(psqt_c2t("slct"), desc, DialogModes.NO);
    } catch (ignore) {}
  }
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

function psqt_readLayerDomAlignment(layer) {
  if (!layer) return "";
  try {
    if (layer.kind !== LayerKind.TEXT) return "";
  } catch (eKind) {
    return "";
  }

  try {
    var j = layer.textItem.justification;
    if (j === Justification.CENTER || j === Justification.CENTERJUSTIFIED) {
      return "center";
    }
    if (j === Justification.RIGHT || j === Justification.RIGHTJUSTIFIED) {
      return "right";
    }
    if (
      j === Justification.LEFT ||
      j === Justification.LEFTJUSTIFIED ||
      j === Justification.FULLYJUSTIFIED
    ) {
      return "left";
    }
  } catch (eJust) {
    // Error 8800 occurs when a fresh text layer's justification has never been explicitly written;
    // inspect paragraphStyleRange charIDs directly, defaulting to "left".
    try {
      var textKeyId = psqt_s2t("textKey");
      var ref = new ActionReference();
      ref.putProperty(psqt_c2t("Prpr"), textKeyId);
      ref.putEnumerated(psqt_c2t("Lyr "), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
      var desc = executeActionGet(ref);
      if (desc.hasKey(textKeyId)) {
        var textObj = desc.getObjectValue(textKeyId);
        var rangeKey = psqt_s2t("paragraphStyleRange");
        if (textObj.hasKey(rangeKey)) {
          var ranges = textObj.getList(rangeKey);
          for (var i = 0; i < ranges.count; i++) {
            var rItem = ranges.getObjectValue(i);
            if (rItem.hasKey(psqt_s2t("paragraphStyle"))) {
              var para = rItem.getObjectValue(psqt_s2t("paragraphStyle"));
              if (para.hasKey(psqt_s2t("align"))) {
                var aVal = para.getEnumerationValue(psqt_s2t("align"));
                if (aVal === psqt_c2t("Cntr") || app.typeIDToCharID(aVal) === "Cntr") {
                  return "center";
                }
                if (aVal === psqt_c2t("Rght") || app.typeIDToCharID(aVal) === "Rght") {
                  return "right";
                }
                if (aVal === psqt_c2t("Left") || app.typeIDToCharID(aVal) === "Left") {
                  return "left";
                }
              }
            }
          }
        }
      }
    } catch (eFallback) {}
    return "left";
  }

  return "left";
}

function psqt_getActiveTextAlignment() {
  if (app.documents.length === 0) return "";
  try {
    return psqt_readLayerDomAlignment(app.activeDocument.activeLayer);
  } catch (e) {
    return "";
  }
}

/**
 * 查询当前「视图 -> 对齐」是否开启（同时顺带返回当前选中文字图层的段落对齐状态，零额外 IPC）。
 */
function psqt_getSnapState() {
  if (app.documents.length === 0) {
    return psqt_result(true, "未打开文档", {
      available: false,
      enabled: false,
      textAlign: ""
    });
  }

  try {
    var doc = app.activeDocument;
    var docKey = String(doc.id);
    var checked = psqt_findMenuSnapChecked();
    var textAlign = psqt_getActiveTextAlignment();
    var copiedSummary =
      $.global.__psqt_textStyleClip && $.global.__psqt_textStyleClip.summary
        ? $.global.__psqt_textStyleClip.summary
        : "";
    var repaintBox =
      $.global.__psqt_repaintBoxes && $.global.__psqt_repaintBoxes[docKey]
        ? $.global.__psqt_repaintBoxes[docKey]
        : null;
    var repaintBoxSummary = repaintBox ? repaintBox.summary : "";
    var pendingId =
      $.global.__psqt_repaintPending && $.global.__psqt_repaintPending[docKey]
        ? $.global.__psqt_repaintPending[docKey]
        : 0;
    var repaintPending = false;
    try {
      if (doc.activeLayer && !doc.activeLayer.isBackgroundLayer) {
        if (pendingId && doc.activeLayer.id === pendingId) {
          repaintPending = true;
        } else if (
          doc.activeLayer.opacity < 99.5 ||
          doc.activeLayer.blendMode === BlendMode.DIFFERENCE
        ) {
          repaintPending = true;
        }
      }
    } catch (ignorePending) {}

    if (checked === null) {
      return psqt_result(true, "未能读取对齐状态", {
        available: false,
        enabled: false,
        textAlign: textAlign,
        copiedTextSummary: copiedSummary,
        repaintBoxSummary: repaintBoxSummary,
        repaintPending: repaintPending
      });
    }
    return psqt_result(true, checked ? "对齐已开启" : "对齐已关闭", {
      available: true,
      enabled: checked,
      textAlign: textAlign,
      copiedTextSummary: copiedSummary,
      repaintBoxSummary: repaintBoxSummary,
      repaintPending: repaintPending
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

function psqt_selectTool(toolStringId) {
  var desc = new ActionDescriptor();
  var ref = new ActionReference();
  ref.putClass(psqt_s2t(toolStringId));
  desc.putReference(psqt_c2t("null"), ref);
  executeAction(psqt_c2t("slct"), desc, DialogModes.NO);
}

function psqt_selectBrushTool() {
  psqt_selectTool("paintbrushTool");
}

function psqt_setForegroundWhite() {
  var white = new SolidColor();
  white.rgb.red = 255;
  white.rgb.green = 255;
  white.rgb.blue = 255;
  app.foregroundColor = white;
}

/**
 * 为当前选中图层添加蒙版并填充为黑色（若已有蒙版则直接将其填充为黑色），自动切换到画笔工具并将前景色设为白色。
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
    try {
      psqt_selectBrushTool();
      psqt_setForegroundWhite();
    } catch (ignoreTool) {}
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runBlackMask;
  }

  return psqt_result(
    true,
    state.filledExisting ? "已将现有蒙版填黑并切至白色画笔" : "已添加黑色蒙版并切至白色画笔"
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

function psqt_saveJpgCopy(doc, outFile, jpgQuality) {
  var saveOpts = new JPEGSaveOptions();
  saveOpts.quality = jpgQuality;
  saveOpts.embedColorProfile = true;
  saveOpts.formatOptions = FormatOptions.STANDARDBASELINE;
  saveOpts.matte = MatteType.NONE;

  var needsRgb8Copy =
    doc.bitsPerChannel !== BitsPerChannelType.EIGHT ||
    doc.mode === DocumentMode.LAB ||
    doc.mode === DocumentMode.DUOTONE ||
    doc.mode === DocumentMode.MULTICHANNEL ||
    doc.mode === DocumentMode.BITMAP;

  if (!needsRgb8Copy) {
    doc.saveAs(outFile, saveOpts, true, Extension.LOWERCASE);
    return;
  }

  var hasMultipleNodes =
    doc.layers.length > 1 || (doc.layerSets && doc.layerSets.length > 0);
  var tempDoc = doc.duplicate("__psqt_export_tmp", hasMultipleNodes);
  try {
    if (tempDoc.mode !== DocumentMode.RGB) {
      tempDoc.changeMode(ChangeMode.RGB);
    }
    if (tempDoc.bitsPerChannel !== BitsPerChannelType.EIGHT) {
      tempDoc.bitsPerChannel = BitsPerChannelType.EIGHT;
    }
    tempDoc.saveAs(outFile, saveOpts, true, Extension.LOWERCASE);
  } finally {
    try {
      tempDoc.close(SaveOptions.DONOTSAVECHANGES);
    } catch (ignoreClose) {}
  }
}

/**
 * 快速导出当前文档为 JPG 到指定文件夹（不弹窗、不改变原文档状态）。
 */
function psqt_quickExportJpg(targetDir, useTimestamp, jpgQuality) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  if (!targetDir) {
    return psqt_result(false, "尚未配置 JPG 导出目录。");
  }

  var outFolder = new Folder(targetDir);
  if (!outFolder.exists && !outFolder.create()) {
    return psqt_result(false, "导出目录不存在且无法创建：" + targetDir);
  }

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
  var outFile = psqt_buildUniqueExportFile(outFolder, baseName, "jpg");
  var prevDialogs = app.displayDialogs;
  app.displayDialogs = DialogModes.NO;

  try {
    psqt_saveJpgCopy(doc, outFile, quality);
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

function psqt_trimSmartObjectContents(parentDoc) {
  var prevUnits = app.preferences.rulerUnits;
  var prevDialogs = app.displayDialogs;
  app.preferences.rulerUnits = Units.PIXELS;
  app.displayDialogs = DialogModes.NO;

  var openedDoc = null;
  try {
    executeAction(psqt_s2t("placedLayerEditContents"), new ActionDescriptor(), DialogModes.NO);
    if (app.activeDocument === parentDoc) {
      return psqt_result(false, "该智能对象无法在 Photoshop 内直接编辑内容（例如外部矢量/链接文件）。");
    }

    openedDoc = app.activeDocument;
    if (
      openedDoc.layers.length === 1 &&
      openedDoc.activeLayer &&
      openedDoc.activeLayer.isBackgroundLayer
    ) {
      openedDoc.close(SaveOptions.DONOTSAVECHANGES);
      openedDoc = null;
      app.activeDocument = parentDoc;
      return psqt_result(true, "智能对象内仅有不透明背景图层，无透明边（已自动退出）");
    }

    var beforeW = Math.round(openedDoc.width.as("px"));
    var beforeH = Math.round(openedDoc.height.as("px"));

    openedDoc.trim(TrimType.TRANSPARENT, true, true, true, true);

    var afterW = Math.round(openedDoc.width.as("px"));
    var afterH = Math.round(openedDoc.height.as("px"));

    if (afterW === beforeW && afterH === beforeH) {
      openedDoc.close(SaveOptions.DONOTSAVECHANGES);
      openedDoc = null;
      app.activeDocument = parentDoc;
      return psqt_result(
        true,
        "智能对象内无多余透明边（" + afterW + "×" + afterH + " px，已自动退出）"
      );
    }

    openedDoc.close(SaveOptions.SAVECHANGES);
    openedDoc = null;
    app.activeDocument = parentDoc;

    return psqt_result(
      true,
      "智能对象已去透明边并保存：" + beforeW + "×" + beforeH + " -> " + afterW + "×" + afterH + " px"
    );
  } catch (err) {
    if (openedDoc) {
      try {
        openedDoc.close(SaveOptions.DONOTSAVECHANGES);
      } catch (ignoreClose) {}
    }
    try {
      app.activeDocument = parentDoc;
    } catch (ignoreRestore) {}
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    app.preferences.rulerUnits = prevUnits;
    app.displayDialogs = prevDialogs;
  }
}

/**
 * 裁切掉透明边距：
 * - 若当前选中图层为智能对象：自动进入智能对象 -> 去掉透明边 -> 保存并退出返回主文档；
 * - 若为普通文档/普通图层：直接裁切当前文档四周多余透明边距。
 */
function psqt_trimTransparent() {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  if (doc.activeLayer && doc.activeLayer.kind === LayerKind.SMARTOBJECT) {
    return psqt_trimSmartObjectContents(doc);
  }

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

function psqt_isLayerTextById(layerId) {
  try {
    var textKeyId = psqt_s2t("textKey");
    var ref = new ActionReference();
    ref.putProperty(psqt_c2t("Prpr"), textKeyId);
    ref.putIdentifier(psqt_c2t("Lyr "), layerId);
    var desc = executeActionGet(ref);
    return desc.hasKey(textKeyId);
  } catch (e) {
    return false;
  }
}

function psqt_getTextStyleRangeCount() {
  try {
    var textKeyId = psqt_s2t("textKey");
    var ref = new ActionReference();
    ref.putProperty(psqt_c2t("Prpr"), textKeyId);
    ref.putEnumerated(psqt_c2t("Lyr "), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
    var desc = executeActionGet(ref);
    if (!desc.hasKey(textKeyId)) return 0;
    var tk = desc.getObjectValue(textKeyId);
    var rangeKey = psqt_s2t("textStyleRange");
    return tk.hasKey(rangeKey) ? tk.getList(rangeKey).count : 0;
  } catch (e) {
    return 0;
  }
}

function psqt_setMixedTextParagraphAlign(charCode) {
  var textKeyId = psqt_s2t("textKey");
  var paraRangeKey = psqt_s2t("paragraphStyleRange");
  var paraStyleKey = psqt_s2t("paragraphStyle");

  var ref = new ActionReference();
  ref.putProperty(psqt_c2t("Prpr"), textKeyId);
  ref.putEnumerated(psqt_c2t("Lyr "), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
  var layerDesc = executeActionGet(ref);
  if (!layerDesc.hasKey(textKeyId)) return false;

  var origTextKey = layerDesc.getObjectValue(textKeyId);
  var newTextKey = new ActionDescriptor();
  newTextKey.fromStream(origTextKey.toStream());

  var newParaList = new ActionList();
  if (origTextKey.hasKey(paraRangeKey) && origTextKey.getList(paraRangeKey).count > 0) {
    var oldList = origTextKey.getList(paraRangeKey);
    for (var i = 0; i < oldList.count; i++) {
      var origRange = oldList.getObjectValue(i);
      var newRange = new ActionDescriptor();
      newRange.fromStream(origRange.toStream());

      var newParaStyle = new ActionDescriptor();
      if (origRange.hasKey(paraStyleKey)) {
        newParaStyle.fromStream(origRange.getObjectValue(paraStyleKey).toStream());
      }
      newParaStyle.putEnumerated(
        psqt_c2t("Algn"),
        psqt_c2t("Alg "),
        psqt_c2t(charCode)
      );
      newRange.putObject(paraStyleKey, paraStyleKey, newParaStyle);
      newParaList.putObject(paraRangeKey, newRange);
    }
  } else {
    var textStr = origTextKey.hasKey(textKeyId) ? origTextKey.getString(textKeyId) : "";
    var singleRange = new ActionDescriptor();
    singleRange.putInteger(psqt_s2t("from"), 0);
    singleRange.putInteger(psqt_s2t("to"), textStr.length + 1);
    var singlePara = new ActionDescriptor();
    singlePara.putEnumerated(
      psqt_c2t("Algn"),
      psqt_c2t("Alg "),
      psqt_c2t(charCode)
    );
    singleRange.putObject(paraStyleKey, paraStyleKey, singlePara);
    newParaList.putObject(paraRangeKey, singleRange);
  }

  newTextKey.putList(paraRangeKey, newParaList);

  var setDesc = new ActionDescriptor();
  var setRef = new ActionReference();
  setRef.putEnumerated(psqt_c2t("TxLr"), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
  setDesc.putReference(psqt_c2t("null"), setRef);
  setDesc.putObject(psqt_c2t("T   "), psqt_c2t("TxLr"), newTextKey);
  executeAction(psqt_c2t("setd"), setDesc, DialogModes.NO);
  return true;
}

function psqt_applySingleLayerJustification(layer, targetJust, charCode, expectedMode) {
  if (!layer || layer.kind !== LayerKind.TEXT) {
    throw new Error("当前选中的不是可编辑的文字图层。");
  }

  var styleRanges = psqt_getTextStyleRangeCount();
  if (styleRanges > 1) {
    // Mixed character styles (e.g. mixed font sizes/colors in one layer): preserve ranges first.
    try {
      psqt_setMixedTextParagraphAlign(charCode);
      if (psqt_readLayerDomAlignment(layer) === expectedMode) {
        return;
      }
    } catch (ignoreMixed) {}
  }

  // Direct Photoshop DOM justification assignment (authoritative for Left / Center / Right).
  try {
    layer.textItem.justification = targetJust;
    if (psqt_readLayerDomAlignment(layer) === expectedMode) {
      return;
    }
  } catch (ignoreDom) {}

  // Final ActionManager stream fallback if DOM threw Error 8800 on an uninitialized layer.
  psqt_setMixedTextParagraphAlign(charCode);
}

function psqt_runResetTextAlign(targetJust, charCode, expectedMode, labelZh) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  var selectedIds = psqt_getSelectedLayerIds();
  if (selectedIds.length === 0) {
    return psqt_result(false, "请先选中至少一个文字图层。");
  }

  var textLayerIds = [];
  for (var i = 0; i < selectedIds.length; i++) {
    if (psqt_isLayerTextById(selectedIds[i])) {
      textLayerIds.push(selectedIds[i]);
    }
  }

  if (textLayerIds.length === 0) {
    return psqt_result(false, "当前未选中文字图层，请先选择文字图层。");
  }

  var prevUnits = app.preferences.rulerUnits;
  app.preferences.rulerUnits = Units.PIXELS;

  var state = {
    count: 0,
    verifiedMode: expectedMode
  };

  $.global.__psqt_runResetAlignTask = function () {
    for (var j = 0; j < textLayerIds.length; j++) {
      if (
        textLayerIds.length > 1 ||
        selectedIds.length > 1 ||
        !doc.activeLayer ||
        doc.activeLayer.id !== textLayerIds[j]
      ) {
        psqt_selectLayerById(textLayerIds[j]);
      }

      var layer = doc.activeLayer;
      if (layer.allLocked || layer.positionLocked) {
        throw new Error("文字图层「" + layer.name + "」已锁定位置，请先解锁图层。");
      }

      var b0 = psqt_getLayerBoundsPx(layer);
      var hasArea = b0[2] - b0[0] > 0 || b0[3] - b0[1] > 0;

      psqt_applySingleLayerJustification(layer, targetJust, charCode, expectedMode);

      if (hasArea) {
        var b1 = psqt_getLayerBoundsPx(layer);
        var dx = (b0[0] + b0[2]) / 2 - (b1[0] + b1[2]) / 2;
        var dy = (b0[1] + b0[3]) / 2 - (b1[1] + b1[3]) / 2;
        if (Math.abs(dx) >= 0.01 || Math.abs(dy) >= 0.01) {
          layer.translate(UnitValue(dx, "px"), UnitValue(dy, "px"));
        }
      }

      state.verifiedMode = psqt_readLayerDomAlignment(layer) || expectedMode;
      state.count++;
    }

    if (selectedIds.length > 1) {
      psqt_selectMultipleLayersByIds(selectedIds);
    }
  };

  try {
    doc.suspendHistory(
      "文字" + labelZh + "（位置不变）",
      "$.global.__psqt_runResetAlignTask()"
    );
    var suffix = state.count > 1 ? "（共 " + state.count + " 个文字图层）" : "";
    return psqt_result(true, "已设为" + labelZh + "（位置保持不变）" + suffix, {
      count: state.count,
      textAlign: state.verifiedMode,
      hostVer: PSQT_HOST_VERSION
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runResetAlignTask;
    app.preferences.rulerUnits = prevUnits;
  }
}

function psqt_doTextAlignLeft() {
  return psqt_runResetTextAlign(Justification.LEFT, "Left", "left", "左对齐");
}

function psqt_doTextAlignCenter() {
  return psqt_runResetTextAlign(Justification.CENTER, "Cntr", "center", "居中对齐");
}

function psqt_doTextAlignRight() {
  return psqt_runResetTextAlign(Justification.RIGHT, "Rght", "right", "右对齐");
}

function psqt_copyDescriptorKeys(src, dst) {
  if (!src || !dst) return;
  for (var i = 0; i < src.count; i++) {
    var k = src.getKey(i);
    var t = src.getType(k);
    try {
      switch (t) {
        case DescValueType.BOOLEANTYPE:
          dst.putBoolean(k, src.getBoolean(k));
          break;
        case DescValueType.DOUBLETYPE:
          dst.putDouble(k, src.getDouble(k));
          break;
        case DescValueType.INTEGERTYPE:
          dst.putInteger(k, src.getInteger(k));
          break;
        case DescValueType.LARGEINTEGERTYPE:
          dst.putLargeInteger(k, src.getLargeInteger(k));
          break;
        case DescValueType.STRINGTYPE:
          dst.putString(k, src.getString(k));
          break;
        case DescValueType.UNITDOUBLE:
          dst.putUnitDouble(k, src.getUnitDoubleType(k), src.getUnitDoubleValue(k));
          break;
        case DescValueType.ENUMERATEDTYPE:
          dst.putEnumerated(k, src.getEnumerationType(k), src.getEnumerationValue(k));
          break;
        case DescValueType.OBJECTTYPE:
          dst.putObject(k, src.getObjectType(k), src.getObjectValue(k));
          break;
        case DescValueType.LISTTYPE:
          dst.putList(k, src.getList(k));
          break;
        case DescValueType.CLASSTYPE:
          dst.putClass(k, src.getClass(k));
          break;
        case DescValueType.ALIASTYPE:
          dst.putPath(k, src.getPath(k));
          break;
        case DescValueType.REFERENCETYPE:
          dst.putReference(k, src.getReference(k));
          break;
        case DescValueType.RAWTYPE:
          dst.putData(k, src.getData(k));
          break;
      }
    } catch (ignoreKey) {}
  }
}

function psqt_eraseKeyIfPresent(desc, keyId) {
  if (desc && desc.hasKey(keyId)) {
    try {
      desc.erase(keyId);
    } catch (ignore) {}
  }
}

function psqt_unitToPx(desc, keyId, docRes) {
  var uType = desc.getUnitDoubleType(keyId);
  var val = desc.getUnitDoubleValue(keyId);
  if (uType === psqt_c2t("#Pxl")) {
    return val;
  }
  if (uType === psqt_c2t("#Mlm")) {
    return (val / 25.4) * docRes;
  }
  return val * (docRes / 72.0);
}

function psqt_getTextTransformScales(textKeyDesc) {
  var trKey = psqt_s2t("transform");
  if (!textKeyDesc || !textKeyDesc.hasKey(trKey)) {
    return { sx: 1.0, sy: 1.0 };
  }
  try {
    var tr = textKeyDesc.getObjectValue(trKey);
    var xx = tr.hasKey(psqt_s2t("xx")) ? tr.getDouble(psqt_s2t("xx")) : 1.0;
    var xy = tr.hasKey(psqt_s2t("xy")) ? tr.getDouble(psqt_s2t("xy")) : 0.0;
    var yx = tr.hasKey(psqt_s2t("yx")) ? tr.getDouble(psqt_s2t("yx")) : 0.0;
    var yy = tr.hasKey(psqt_s2t("yy")) ? tr.getDouble(psqt_s2t("yy")) : 1.0;
    var sx = Math.sqrt(xx * xx + xy * xy);
    var sy = Math.sqrt(yx * yx + yy * yy);
    return {
      sx: sx > 0.0001 ? sx : 1.0,
      sy: sy > 0.0001 ? sy : 1.0
    };
  } catch (e) {
    return { sx: 1.0, sy: 1.0 };
  }
}

function psqt_pickPrimaryTextStyle(textKeyDesc) {
  var textRangeKey = psqt_s2t("textStyleRange");
  var textStyleKey = psqt_s2t("textStyle");
  if (!textKeyDesc || !textKeyDesc.hasKey(textRangeKey)) {
    return new ActionDescriptor();
  }
  var tList = textKeyDesc.getList(textRangeKey);
  if (tList.count === 0) {
    return new ActionDescriptor();
  }

  var fullText = textKeyDesc.hasKey(psqt_s2t("textKey"))
    ? textKeyDesc.getString(psqt_s2t("textKey"))
    : "";
  var fromKey = psqt_s2t("from");
  var toKey = psqt_s2t("to");

  var bestIdx = 0;
  var bestScore = -1;
  for (var i = 0; i < tList.count; i++) {
    var rItem = tList.getObjectValue(i);
    if (!rItem.hasKey(textStyleKey)) continue;
    var f = rItem.hasKey(fromKey) ? rItem.getInteger(fromKey) : 0;
    var t = rItem.hasKey(toKey) ? rItem.getInteger(toKey) : 0;
    var segLen = t > f ? t - f : 0;
    var score = segLen;
    if (fullText && f < fullText.length) {
      var seg = fullText.substring(f, Math.min(t, fullText.length));
      var nonWs = seg.replace(/[\s\r\n\u3000]+/g, "");
      if (nonWs.length > 0) {
        score = nonWs.length + 100000;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  var chosen = tList.getObjectValue(bestIdx);
  return chosen.hasKey(textStyleKey) ? chosen.getObjectValue(textStyleKey) : new ActionDescriptor();
}

function psqt_extractMetricPx(rawStyle, baseStyle, defaultStyle, impliedKey, rawKey, docRes, scaleY) {
  var layers = [rawStyle, baseStyle, defaultStyle];
  for (var i = 0; i < layers.length; i++) {
    var d = layers[i];
    if (!d) continue;
    // IMPORTANT: Never let a parent's impliedFontSize override a child's explicit size.
    if (d.hasKey(impliedKey)) {
      return { found: true, px: psqt_unitToPx(d, impliedKey, docRes) };
    }
    if (d.hasKey(rawKey)) {
      return { found: true, px: psqt_unitToPx(d, rawKey, docRes) * scaleY };
    }
  }
  return { found: false, px: 0 };
}

function psqt_readActiveTextVisualSizePx(doc) {
  try {
    var textKeyId = psqt_s2t("textKey");
    var ref = new ActionReference();
    ref.putProperty(psqt_c2t("Prpr"), textKeyId);
    ref.putEnumerated(psqt_c2t("Lyr "), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
    var desc = executeActionGet(ref);
    if (!desc.hasKey(textKeyId)) return 0;

    var tk = desc.getObjectValue(textKeyId);
    var docRes = doc.resolution || 72.0;
    var scales = psqt_getTextTransformScales(tk);
    var rawTextStyle = psqt_pickPrimaryTextStyle(tk);
    var baseStyle = rawTextStyle.hasKey(psqt_s2t("baseParentStyle"))
      ? rawTextStyle.getObjectValue(psqt_s2t("baseParentStyle"))
      : null;

    var defaultStyle = null;
    var paraRangeKey = psqt_s2t("paragraphStyleRange");
    if (tk.hasKey(paraRangeKey)) {
      var pList = tk.getList(paraRangeKey);
      if (pList.count > 0 && pList.getObjectValue(0).hasKey(psqt_s2t("paragraphStyle"))) {
        var ps = pList.getObjectValue(0).getObjectValue(psqt_s2t("paragraphStyle"));
        if (ps.hasKey(psqt_s2t("defaultStyle"))) {
          defaultStyle = ps.getObjectValue(psqt_s2t("defaultStyle"));
        }
      }
    }

    var metric = psqt_extractMetricPx(
      rawTextStyle,
      baseStyle,
      defaultStyle,
      psqt_s2t("impliedFontSize"),
      psqt_s2t("size"),
      docRes,
      scales.sy
    );
    return metric.found ? metric.px : 0;
  } catch (e) {
    return 0;
  }
}

function psqt_resolveAlignString(paraDesc) {
  var alignKey = psqt_s2t("align");
  if (!paraDesc || !paraDesc.hasKey(alignKey)) return "left";
  var alignVal = paraDesc.getEnumerationValue(alignKey);
  if (alignVal === psqt_c2t("Cntr") || app.typeIDToCharID(alignVal) === "Cntr") {
    return "center";
  }
  if (alignVal === psqt_c2t("Rght") || app.typeIDToCharID(alignVal) === "Rght") {
    return "right";
  }
  if (alignVal === psqt_c2t("Left") || app.typeIDToCharID(alignVal) === "Left") {
    return "left";
  }
  var alignStr = app.typeIDToStringID(alignVal);
  if (alignStr === "center" || alignStr === "alignCenter" || alignStr === "contrast") {
    return "center";
  }
  if (alignStr === "right" || alignStr === "alignRight") {
    return "right";
  }
  return "left";
}

function psqt_alignLabelZh(alignStr) {
  if (alignStr === "center") return "居中";
  if (alignStr === "right") return "右对齐";
  if (alignStr === "left") return "左对齐";
  return "两端对齐";
}

/**
 * 复制当前选中文字图层的完整字符与段落样式（字体、视觉字号、颜色、字间距、行距、缩放、对齐方式、消除锯齿等）。
 */
function psqt_copyTextStyle() {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  var textKeyId = psqt_s2t("textKey");
  var layerDesc;
  try {
    var ref = new ActionReference();
    ref.putProperty(psqt_c2t("Prpr"), textKeyId);
    ref.putEnumerated(psqt_c2t("Lyr "), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
    layerDesc = executeActionGet(ref);
  } catch (e) {
    return psqt_result(false, "无法读取当前图层，请先选中一个文字图层。");
  }

  if (!layerDesc || !layerDesc.hasKey(textKeyId)) {
    return psqt_result(false, "当前选中的不是文字图层，请先选中源文字图层。");
  }

  try {
    var textKeyDesc = layerDesc.getObjectValue(textKeyId);
    var docRes = doc.resolution || 72.0;
    var srcScales = psqt_getTextTransformScales(textKeyDesc);
    var srcScaleX = srcScales.sx;
    var srcScaleY = srcScales.sy;

    var rawParaStyle = new ActionDescriptor();
    var paraRangeKey = psqt_s2t("paragraphStyleRange");
    if (textKeyDesc.hasKey(paraRangeKey)) {
      var pList = textKeyDesc.getList(paraRangeKey);
      if (pList.count > 0) {
        var pRange0 = pList.getObjectValue(0);
        if (pRange0.hasKey(psqt_s2t("paragraphStyle"))) {
          rawParaStyle = pRange0.getObjectValue(psqt_s2t("paragraphStyle"));
        }
      }
    }

    var rawTextStyle = psqt_pickPrimaryTextStyle(textKeyDesc);
    var defaultStyle = rawParaStyle.hasKey(psqt_s2t("defaultStyle"))
      ? rawParaStyle.getObjectValue(psqt_s2t("defaultStyle"))
      : null;
    var baseStyle = rawTextStyle.hasKey(psqt_s2t("baseParentStyle"))
      ? rawTextStyle.getObjectValue(psqt_s2t("baseParentStyle"))
      : null;

    // Merge inheritance chain: defaultStyle -> baseParentStyle -> explicit textStyle
    var mergedTextStyle = new ActionDescriptor();
    if (defaultStyle) {
      psqt_copyDescriptorKeys(defaultStyle, mergedTextStyle);
    }
    if (baseStyle) {
      psqt_copyDescriptorKeys(baseStyle, mergedTextStyle);
    }
    psqt_copyDescriptorKeys(rawTextStyle, mergedTextStyle);

    // Compute true visual pixel metrics WITHOUT letting parent impliedFontSize shadow child size!
    var impliedSizeKey = psqt_s2t("impliedFontSize");
    var sizeKey = psqt_s2t("size");
    var sizeMetric = psqt_extractMetricPx(
      rawTextStyle,
      baseStyle,
      defaultStyle,
      impliedSizeKey,
      sizeKey,
      docRes,
      srcScaleY
    );
    var effectiveSizePx = sizeMetric.found ? sizeMetric.px : 24.0;

    var autoLeadKey = psqt_s2t("autoLeading");
    var isAutoLeading = mergedTextStyle.hasKey(autoLeadKey)
      ? mergedTextStyle.getBoolean(autoLeadKey)
      : true;

    var impliedLeadKey = psqt_s2t("impliedLeading");
    var leadKey = psqt_s2t("leading");
    var leadMetric = !isAutoLeading
      ? psqt_extractMetricPx(
          rawTextStyle,
          baseStyle,
          defaultStyle,
          impliedLeadKey,
          leadKey,
          docRes,
          srcScaleY
        )
      : { found: false, px: 0 };
    var hasExplicitLeading = !isAutoLeading && leadMetric.found && leadMetric.px > 0;
    var effectiveLeadingPx = hasExplicitLeading ? leadMetric.px : 0.0;

    var impliedBaseKey = psqt_s2t("impliedBaselineShift");
    var baseShiftKey = psqt_s2t("baselineShift");
    var baseMetric = psqt_extractMetricPx(
      rawTextStyle,
      baseStyle,
      defaultStyle,
      impliedBaseKey,
      baseShiftKey,
      docRes,
      srcScaleY
    );
    var effectiveBaselineShiftPx = baseMetric.found ? baseMetric.px : 0.0;

    // Strip parent/implied keys and enforce explicit resettable defaults
    psqt_eraseKeyIfPresent(mergedTextStyle, psqt_s2t("baseParentStyle"));
    psqt_eraseKeyIfPresent(mergedTextStyle, impliedSizeKey);
    psqt_eraseKeyIfPresent(mergedTextStyle, impliedLeadKey);
    psqt_eraseKeyIfPresent(mergedTextStyle, impliedBaseKey);
    if (isAutoLeading) {
      psqt_eraseKeyIfPresent(mergedTextStyle, leadKey);
    }

    mergedTextStyle.putBoolean(autoLeadKey, isAutoLeading);
    if (!mergedTextStyle.hasKey(psqt_s2t("tracking"))) {
      mergedTextStyle.putInteger(psqt_s2t("tracking"), 0);
    }
    var srcHScale = mergedTextStyle.hasKey(psqt_s2t("horizontalScale"))
      ? mergedTextStyle.getDouble(psqt_s2t("horizontalScale"))
      : 100.0;
    var srcVScale = mergedTextStyle.hasKey(psqt_s2t("verticalScale"))
      ? mergedTextStyle.getDouble(psqt_s2t("verticalScale"))
      : 100.0;
    // Fold any non-uniform Ctrl+T horizontal stretch into effective horizontalScale
    var effectiveHScale = srcHScale * (srcScaleX / srcScaleY);
    mergedTextStyle.putDouble(psqt_s2t("horizontalScale"), effectiveHScale);
    mergedTextStyle.putDouble(psqt_s2t("verticalScale"), srcVScale);

    if (!mergedTextStyle.hasKey(psqt_s2t("syntheticBold"))) {
      mergedTextStyle.putBoolean(psqt_s2t("syntheticBold"), false);
    }
    if (!mergedTextStyle.hasKey(psqt_s2t("syntheticItalic"))) {
      mergedTextStyle.putBoolean(psqt_s2t("syntheticItalic"), false);
    }

    var mergedParaStyle = new ActionDescriptor();
    psqt_copyDescriptorKeys(rawParaStyle, mergedParaStyle);
    psqt_eraseKeyIfPresent(mergedParaStyle, psqt_s2t("defaultStyle"));
    psqt_eraseKeyIfPresent(mergedParaStyle, psqt_s2t("textOverrideFeatureName"));

    var alignMode = psqt_readLayerDomAlignment(doc.activeLayer);
    if (!alignMode) {
      alignMode = psqt_resolveAlignString(rawParaStyle);
    }
    var alignCharCode =
      alignMode === "center" ? "Cntr" : alignMode === "right" ? "Rght" : "Left";
    mergedParaStyle.putEnumerated(
      psqt_s2t("align"),
      psqt_c2t("Alg "),
      psqt_c2t(alignCharCode)
    );

    var hasAntiAlias = textKeyDesc.hasKey(psqt_s2t("antiAlias"));
    var antiAliasType = hasAntiAlias
      ? textKeyDesc.getEnumerationType(psqt_s2t("antiAlias"))
      : 0;
    var antiAliasVal = hasAntiAlias
      ? textKeyDesc.getEnumerationValue(psqt_s2t("antiAlias"))
      : 0;

    var fontLabel = "字体";
    if (mergedTextStyle.hasKey(psqt_s2t("fontName"))) {
      fontLabel = mergedTextStyle.getString(psqt_s2t("fontName"));
      if (mergedTextStyle.hasKey(psqt_s2t("fontStyleName"))) {
        var stName = mergedTextStyle.getString(psqt_s2t("fontStyleName"));
        if (stName && stName !== "Regular") {
          fontLabel += " " + stName;
        }
      }
    } else if (mergedTextStyle.hasKey(psqt_s2t("fontPostScriptName"))) {
      fontLabel = mergedTextStyle.getString(psqt_s2t("fontPostScriptName"));
    }

    var sizeDisp = Math.round(effectiveSizePx * 10) / 10;
    var summary = fontLabel + " · " + sizeDisp + "px · " + psqt_alignLabelZh(alignMode);

    $.global.__psqt_textStyleClip = {
      textStyleStream: mergedTextStyle.toStream(),
      paraStyleStream: mergedParaStyle.toStream(),
      effectiveSizePx: effectiveSizePx,
      effectiveHScale: effectiveHScale,
      hasExplicitLeading: hasExplicitLeading,
      effectiveLeadingPx: effectiveLeadingPx,
      effectiveBaselineShiftPx: effectiveBaselineShiftPx,
      hasAntiAlias: hasAntiAlias,
      antiAliasType: antiAliasType,
      antiAliasVal: antiAliasVal,
      alignMode: alignMode,
      summary: summary
    };

    return psqt_result(true, "已复制文字样式：" + summary, {
      summary: summary
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  }
}

function psqt_getMaxRangeEnd(rangeList, fallbackLen) {
  var maxTo = 0;
  var toKey = psqt_s2t("to");
  if (rangeList) {
    for (var i = 0; i < rangeList.count; i++) {
      var item = rangeList.getObjectValue(i);
      if (item.hasKey(toKey)) {
        var val = item.getInteger(toKey);
        if (val > maxTo) maxTo = val;
      }
    }
  }
  return maxTo > 0 ? maxTo : fallbackLen;
}

/**
 * 将已复制的文字样式粘贴到当前选中的文字图层（支持多选文字图层，精确保持字号大小与画面位置不变）。
 */
function psqt_pasteTextStyle() {
  var clip = $.global.__psqt_textStyleClip;
  if (!clip || !clip.textStyleStream) {
    return psqt_result(false, "尚未复制文字样式，请先选中源文字图层点「字复制」。");
  }

  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  var selectedIds = psqt_getSelectedLayerIds();
  if (selectedIds.length === 0) {
    return psqt_result(false, "请先选中至少一个目标文字图层。");
  }

  var textLayerIds = [];
  for (var i = 0; i < selectedIds.length; i++) {
    if (psqt_isLayerTextById(selectedIds[i])) {
      textLayerIds.push(selectedIds[i]);
    }
  }

  if (textLayerIds.length === 0) {
    return psqt_result(false, "当前未选中文字图层，请先选择要粘贴样式的文字图层。");
  }

  var prevUnits = app.preferences.rulerUnits;
  app.preferences.rulerUnits = Units.PIXELS;

  var state = {
    count: 0
  };

  $.global.__psqt_runPasteTextStyle = function () {
    var dstRes = doc.resolution || 72.0;
    var pxToPt = 72.0 / dstRes;
    var textKeyId = psqt_s2t("textKey");
    var textRangeKey = psqt_s2t("textStyleRange");
    var paraRangeKey = psqt_s2t("paragraphStyleRange");

    for (var j = 0; j < textLayerIds.length; j++) {
      if (
        textLayerIds.length > 1 ||
        selectedIds.length > 1 ||
        !doc.activeLayer ||
        doc.activeLayer.id !== textLayerIds[j]
      ) {
        psqt_selectLayerById(textLayerIds[j]);
      }

      var layer = doc.activeLayer;
      if (layer.allLocked) {
        throw new Error("文字图层「" + layer.name + "」已锁定，请先解锁图层。");
      }

      var bBefore = psqt_getLayerBoundsPx(layer);
      var hasAreaBefore = bBefore[2] - bBefore[0] > 0 || bBefore[3] - bBefore[1] > 0;
      var cxBefore = (bBefore[0] + bBefore[2]) / 2;
      var cyBefore = (bBefore[1] + bBefore[3]) / 2;

      var ref = new ActionReference();
      ref.putProperty(psqt_c2t("Prpr"), textKeyId);
      ref.putEnumerated(psqt_c2t("Lyr "), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
      var targetLayerDesc = executeActionGet(ref);
      var targetTextKey = targetLayerDesc.getObjectValue(textKeyId);

      var targetScales = psqt_getTextTransformScales(targetTextKey);
      var targetScaleX = targetScales.sx;
      var targetScaleY = targetScales.sy;

      var targetTextStr = targetTextKey.hasKey(textKeyId)
        ? targetTextKey.getString(textKeyId)
        : "";
      var fallbackEnd = targetTextStr.length + 1;

      var maxTextTo = targetTextKey.hasKey(textRangeKey)
        ? psqt_getMaxRangeEnd(targetTextKey.getList(textRangeKey), fallbackEnd)
        : fallbackEnd;
      var maxParaTo = targetTextKey.hasKey(paraRangeKey)
        ? psqt_getMaxRangeEnd(targetTextKey.getList(paraRangeKey), fallbackEnd)
        : fallbackEnd;

      var applyWithScaleFactor = function (factor) {
        var pasteTextStyle = new ActionDescriptor();
        pasteTextStyle.fromStream(clip.textStyleStream);
        pasteTextStyle.putUnitDouble(
          psqt_s2t("size"),
          psqt_c2t("#Pnt"),
          ((clip.effectiveSizePx * pxToPt) / targetScaleY) * factor
        );
        if (clip.hasExplicitLeading) {
          pasteTextStyle.putUnitDouble(
            psqt_s2t("leading"),
            psqt_c2t("#Pnt"),
            ((clip.effectiveLeadingPx * pxToPt) / targetScaleY) * factor
          );
        }
        pasteTextStyle.putUnitDouble(
          psqt_s2t("baselineShift"),
          psqt_c2t("#Pnt"),
          ((clip.effectiveBaselineShiftPx * pxToPt) / targetScaleY) * factor
        );
        if (typeof clip.effectiveHScale === "number") {
          var targetAspect = targetScaleX / targetScaleY;
          if (targetAspect > 0.0001) {
            pasteTextStyle.putDouble(
              psqt_s2t("horizontalScale"),
              clip.effectiveHScale / targetAspect
            );
          }
        }

        var pasteParaStyle = new ActionDescriptor();
        pasteParaStyle.fromStream(clip.paraStyleStream);

        var newTextRangeList = new ActionList();
        var newTextRange = new ActionDescriptor();
        newTextRange.putInteger(psqt_s2t("from"), 0);
        newTextRange.putInteger(psqt_s2t("to"), maxTextTo);
        newTextRange.putObject(psqt_s2t("textStyle"), psqt_s2t("textStyle"), pasteTextStyle);
        newTextRangeList.putObject(textRangeKey, newTextRange);

        var newParaRangeList = new ActionList();
        var newParaRange = new ActionDescriptor();
        newParaRange.putInteger(psqt_s2t("from"), 0);
        newParaRange.putInteger(psqt_s2t("to"), maxParaTo);
        newParaRange.putObject(
          psqt_s2t("paragraphStyle"),
          psqt_s2t("paragraphStyle"),
          pasteParaStyle
        );
        newParaRangeList.putObject(paraRangeKey, newParaRange);

        var newTextKey = new ActionDescriptor();
        newTextKey.fromStream(targetTextKey.toStream());
        psqt_eraseKeyIfPresent(newTextKey, psqt_s2t("kerningRange"));
        if (clip.hasAntiAlias) {
          newTextKey.putEnumerated(
            psqt_s2t("antiAlias"),
            clip.antiAliasType,
            clip.antiAliasVal
          );
        }
        newTextKey.putList(textRangeKey, newTextRangeList);
        newTextKey.putList(paraRangeKey, newParaRangeList);

        var setDesc = new ActionDescriptor();
        var setRef = new ActionReference();
        setRef.putEnumerated(psqt_c2t("TxLr"), psqt_c2t("Ordn"), psqt_c2t("Trgt"));
        setDesc.putReference(psqt_c2t("null"), setRef);
        setDesc.putObject(psqt_c2t("T   "), psqt_c2t("TxLr"), newTextKey);
        executeAction(psqt_c2t("setd"), setDesc, DialogModes.NO);
      };

      applyWithScaleFactor(1.0);

      // Post-paste visual size self-check (guards against DPI / #Pnt / transform discrepancies)
      var actualSizePx = psqt_readActiveTextVisualSizePx(doc);
      if (actualSizePx > 0.1 && clip.effectiveSizePx > 0.1) {
        var sizeRatio = clip.effectiveSizePx / actualSizePx;
        if (Math.abs(sizeRatio - 1.0) > 0.02 && sizeRatio > 0.05 && sizeRatio < 20.0) {
          applyWithScaleFactor(sizeRatio);
        }
      }

      // Ensure paragraph alignment took effect accurately
      if (
        clip.alignMode === "left" ||
        clip.alignMode === "center" ||
        clip.alignMode === "right"
      ) {
        var curAlign = psqt_readLayerDomAlignment(layer);
        if (curAlign !== clip.alignMode) {
          var pJust =
            clip.alignMode === "center"
              ? Justification.CENTER
              : clip.alignMode === "right"
                ? Justification.RIGHT
                : Justification.LEFT;
          var pChar =
            clip.alignMode === "center"
              ? "Cntr"
              : clip.alignMode === "right"
                ? "Rght"
                : "Left";
          psqt_applySingleLayerJustification(layer, pJust, pChar, clip.alignMode);
        }
      }

      // Always keep the text anchored at its previous visual center on the canvas
      if (hasAreaBefore && !layer.positionLocked) {
        var bAfter = psqt_getLayerBoundsPx(layer);
        var dx = cxBefore - (bAfter[0] + bAfter[2]) / 2;
        var dy = cyBefore - (bAfter[1] + bAfter[3]) / 2;
        if (Math.abs(dx) >= 0.01 || Math.abs(dy) >= 0.01) {
          layer.translate(UnitValue(dx, "px"), UnitValue(dy, "px"));
        }
      }

      state.count++;
    }

    if (selectedIds.length > 1) {
      psqt_selectMultipleLayersByIds(selectedIds);
    }
  };

  try {
    doc.suspendHistory("粘贴文字样式", "$.global.__psqt_runPasteTextStyle()");
    var suffix = state.count > 1 ? "（共 " + state.count + " 个文字图层）" : "";
    return psqt_result(true, "已粘贴样式：" + clip.summary + suffix, {
      count: state.count,
      textAlign: clip.alignMode
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runPasteTextStyle;
    app.preferences.rulerUnits = prevUnits;
  }
}

/**
 * 局部 AI 重绘第 1 步：合并拷贝当前选区（无选区则拷贝当前图层范围）的原画质图像到剪贴板，
 * 同时按当前文档 ID 记住该区域的精确画布坐标和宽高。
 */
function psqt_repaintCapture() {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  var prevUnits = app.preferences.rulerUnits;
  app.preferences.rulerUnits = Units.PIXELS;

  try {
    var docW = doc.width.as("px");
    var docH = doc.height.as("px");
    var hasSelection = false;
    var left = 0;
    var top = 0;
    var right = 0;
    var bottom = 0;

    try {
      var sb = doc.selection.bounds;
      var sl = sb[0].as("px");
      var st = sb[1].as("px");
      var sr = sb[2].as("px");
      var sbttm = sb[3].as("px");
      if (sr - sl > 0 && sbttm - st > 0) {
        hasSelection = true;
        left = Math.max(0, Math.min(docW, sl));
        top = Math.max(0, Math.min(docH, st));
        right = Math.max(0, Math.min(docW, sr));
        bottom = Math.max(0, Math.min(docH, sbttm));
      }
    } catch (ignoreNoSel) {}

    var usedTempSelection = false;
    if (!hasSelection) {
      var activeLayer = doc.activeLayer;
      if (activeLayer) {
        var lb = psqt_getLayerBoundsPx(activeLayer);
        var ll = Math.max(0, Math.min(docW, lb[0]));
        var lt = Math.max(0, Math.min(docH, lb[1]));
        var lr = Math.max(0, Math.min(docW, lb[2]));
        var lbttm = Math.max(0, Math.min(docH, lb[3]));
        if (lr - ll > 0 && lbttm - lt > 0) {
          left = ll;
          top = lt;
          right = lr;
          bottom = lbttm;
          doc.selection.select([
            [left, top],
            [right, top],
            [right, bottom],
            [left, bottom]
          ]);
          usedTempSelection = true;
          hasSelection = true;
        }
      }
    }

    if (!hasSelection || right - left < 1 || bottom - top < 1) {
      return psqt_result(false, "请先用选框工具（M）框出需要重绘的区域，再点「框选送修」。");
    }

    try {
      doc.selection.copy(true);
    } catch (copyErr) {
      if (usedTempSelection) {
        try {
          doc.selection.deselect();
        } catch (eDesel) {}
      }
      return psqt_result(false, "所选区域为空或不可拷贝，请确认选区内有可见画面。");
    }

    if (usedTempSelection) {
      try {
        doc.selection.deselect();
      } catch (eDesel2) {}
    }

    var boxW = right - left;
    var boxH = bottom - top;
    var summary = Math.round(boxW) + "×" + Math.round(boxH) + " px";

    if (!$.global.__psqt_repaintBoxes) {
      $.global.__psqt_repaintBoxes = {};
    }
    var docKey = String(doc.id);
    $.global.__psqt_repaintBoxes[docKey] = {
      left: left,
      top: top,
      right: right,
      bottom: bottom,
      width: boxW,
      height: boxH,
      cx: (left + right) / 2,
      cy: (top + bottom) / 2,
      summary: summary
    };

    var hasPending = Boolean(
      $.global.__psqt_repaintPending && $.global.__psqt_repaintPending[docKey]
    );
    return psqt_result(
      true,
      "已复制原图（" + summary + "），去 AI 里 Ctrl+V 粘贴重绘，完事点「原位贴回」",
      {
        repaintBoxSummary: summary,
        repaintPending: hasPending
      }
    );
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    app.preferences.rulerUnits = prevUnits;
  }
}

/**
 * 局部 AI 重绘第 2 步：从剪贴板粘贴重绘好的图片，转为智能对象并自动缩放对齐回刚才记住的选区原位，
 * 设为 50% 半透明（或在设置中改用「差值」模式）并切到移动工具，方便肉眼核对与方向键微调。
 */
function psqt_repaintPaste(useDiffMode) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var doc = app.activeDocument;
  var docKey = String(doc.id);
  var box =
    $.global.__psqt_repaintBoxes && $.global.__psqt_repaintBoxes[docKey]
      ? $.global.__psqt_repaintBoxes[docKey]
      : null;

  var prevUnits = app.preferences.rulerUnits;
  app.preferences.rulerUnits = Units.PIXELS;

  var state = {
    aligned: false,
    pastedId: 0
  };

  $.global.__psqt_runRepaintPaste = function () {
    try {
      doc.selection.deselect();
    } catch (ignoreDesel) {}

    try {
      doc.paste();
    } catch (pasteErr) {
      throw new Error("剪贴板里没有检测到图片，请先在 AI 工具里复制重绘好的图后再点「原位贴回」。");
    }

    var pasted = doc.activeLayer;
    if (!pasted) {
      throw new Error("未能获取刚刚粘贴的图层，请重试。");
    }

    var now = new Date();
    try {
      pasted.name =
        "局部重绘_" +
        psqt_pad2(now.getHours()) +
        psqt_pad2(now.getMinutes()) +
        psqt_pad2(now.getSeconds());
    } catch (ignoreRename) {}

    // Convert to Smart Object before scaling so subsequent Ctrl+T nudges stay lossless.
    try {
      executeAction(psqt_s2t("newPlacedLayer"), new ActionDescriptor(), DialogModes.NO);
      pasted = doc.activeLayer;
    } catch (ignoreSO) {}

    if (box && box.width > 0 && box.height > 0) {
      var b0 = psqt_getLayerBoundsPx(pasted);
      var pW = b0[2] - b0[0];
      var pH = b0[3] - b0[1];

      if (pW > 0 && pH > 0) {
        var scaleX = (box.width / pW) * 100.0;
        var scaleY = (box.height / pH) * 100.0;
        var aspectDiff = Math.abs(scaleX / scaleY - 1.0);

        if (aspectDiff <= 0.025) {
          if (Math.abs(scaleX - 100.0) >= 0.05 || Math.abs(scaleY - 100.0) >= 0.05) {
            pasted.resize(scaleX, scaleY, AnchorPosition.MIDDLECENTER);
          }
        } else {
          var coverScale = Math.max(scaleX, scaleY);
          if (Math.abs(coverScale - 100.0) >= 0.05) {
            pasted.resize(coverScale, coverScale, AnchorPosition.MIDDLECENTER);
          }
        }

        var b1 = psqt_getLayerBoundsPx(pasted);
        var dx = box.cx - (b1[0] + b1[2]) / 2;
        var dy = box.cy - (b1[1] + b1[3]) / 2;
        if (Math.abs(dx) >= 0.01 || Math.abs(dy) >= 0.01) {
          pasted.translate(UnitValue(dx, "px"), UnitValue(dy, "px"));
        }
        state.aligned = true;
      }
    }

    if (useDiffMode) {
      pasted.opacity = 100;
      pasted.blendMode = BlendMode.DIFFERENCE;
    } else {
      pasted.opacity = 50;
      pasted.blendMode = BlendMode.NORMAL;
    }

    state.pastedId = pasted.id;
  };

  try {
    doc.suspendHistory("局部重绘原位贴回", "$.global.__psqt_runRepaintPaste()");
    try {
      psqt_selectTool("moveTool");
    } catch (ignoreTool) {}

    if (!$.global.__psqt_repaintPending) {
      $.global.__psqt_repaintPending = {};
    }
    $.global.__psqt_repaintPending[docKey] = state.pastedId;

    var modeTip = useDiffMode ? "「差值」对位（对齐处变黑）" : "50% 半透明";
    var msg = state.aligned
      ? "已对齐回原位并设为 " + modeTip + "，微调满意后点「完工」即可开涂"
      : "已粘贴并设为 " + modeTip + "（未检测到框选记录，请手动对位后点「完工」）";

    return psqt_result(true, msg, {
      repaintBoxSummary: box ? box.summary : "",
      repaintPending: true
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runRepaintPaste;
    app.preferences.rulerUnits = prevUnits;
  }
}

/**
 * 局部 AI 重绘第 3 步（完工）：将当前重绘图层恢复 100% 不透明度与正常混合模式，
 * 自动添加黑色蒙版（隐藏全部），并切换到白色画笔直接涂出重绘部分。
 */
function psqt_repaintFinish() {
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
    return psqt_result(false, "请先选中刚刚贴回的重绘图层。");
  }

  if (!targetLayer.isBackgroundLayer && targetLayer.allLocked) {
    return psqt_result(false, "当前图层已完全锁定，请先解锁后再点「完工」。");
  }

  $.global.__psqt_runRepaintFinish = function () {
    var layer = doc.activeLayer;
    if (layer.isBackgroundLayer) {
      layer.isBackgroundLayer = false;
    }

    layer.opacity = 100;
    layer.blendMode = BlendMode.NORMAL;

    if (psqt_activeLayerHasUserMask()) {
      psqt_selectActiveLayerMaskChannel();
      psqt_fillActiveTargetBlack();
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
    doc.suspendHistory("局部重绘完工（黑蒙版+白画笔）", "$.global.__psqt_runRepaintFinish()");
    try {
      psqt_selectBrushTool();
      psqt_setForegroundWhite();
    } catch (ignoreTool) {}

    var docKey = String(doc.id);
    if ($.global.__psqt_repaintPending && $.global.__psqt_repaintPending[docKey]) {
      delete $.global.__psqt_repaintPending[docKey];
    }
    var box =
      $.global.__psqt_repaintBoxes && $.global.__psqt_repaintBoxes[docKey]
        ? $.global.__psqt_repaintBoxes[docKey]
        : null;

    return psqt_result(true, "已恢复 100% 并加黑蒙版，可直接用白色画笔涂出重绘部分", {
      repaintBoxSummary: box ? box.summary : "",
      repaintPending: false
    });
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    delete $.global.__psqt_runRepaintFinish;
  }
}

function psqt_padSliceIndex(num, digits) {
  var s = String(num);
  while (s.length < digits) {
    s = "0" + s;
  }
  return s;
}

/**
 * 超长详情页分段切图（彻底突破 Photoshop 30000px JPG / 8192px Web 导出上限）：
 * - 若当前文档存在水平参考线，优先按水平参考线精准切分（单段超 28000px 时自动细分防止超限）；
 * - 若无水平参考线，则按固定高度 sliceHeightPx 从上到下等分切图；
 * - 后台只合并复制 1 次临时平面图，逐段抠出并导出 JPG 后立即释放内存，不修改原分层文件。
 */
function psqt_sliceLongImage(targetDir, sliceHeightPx, quality) {
  if (app.documents.length === 0) {
    return psqt_result(false, "请先在 Photoshop 中打开一个文档。");
  }

  var outFolder = targetDir ? new Folder(targetDir) : null;
  if (!outFolder || !outFolder.exists) {
    return psqt_result(false, "保存文件夹无效或不存在，请重新选择目录。");
  }

  var srcDoc = app.activeDocument;
  var prevUnits = app.preferences.rulerUnits;
  var prevDialogs = app.displayDialogs;
  app.preferences.rulerUnits = Units.PIXELS;
  app.displayDialogs = DialogModes.NO;

  var flatDoc = null;
  var sliceDoc = null;

  try {
    var docW = Math.round(srcDoc.width.as("px"));
    var docH = Math.round(srcDoc.height.as("px"));
    var docRes = srcDoc.resolution || 72.0;

    if (docW < 1 || docH < 1) {
      return psqt_result(false, "当前文档尺寸异常，无法切图。");
    }
    if (docW > 30000) {
      return psqt_result(false, "当前文档宽度超过 30000px，JPG 格式不支持，请先缩小宽度。");
    }

    var maxSafeH = 28000;
    var stepH = parseInt(sliceHeightPx, 10);
    if (isNaN(stepH) || stepH < 200) stepH = 1500;
    if (stepH > maxSafeH) stepH = maxSafeH;

    var q = parseInt(quality, 10);
    if (isNaN(q) || q < 1 || q > 12) q = 12;

    // 1. Collect valid horizontal guides inside (0, docH)
    var hGuides = [];
    try {
      var guides = srcDoc.guides;
      for (var i = 0; i < guides.length; i++) {
        if (guides[i].direction === Direction.HORIZONTAL) {
          var gy = Math.round(guides[i].coordinate.as("px"));
          if (gy > 0 && gy < docH) {
            hGuides.push(gy);
          }
        }
      }
    } catch (ignoreGuides) {}

    hGuides.sort(function (a, b) {
      return a - b;
    });

    var uniqueGuides = [];
    for (var u = 0; u < hGuides.length; u++) {
      if (uniqueGuides.length === 0 || hGuides[u] !== uniqueGuides[uniqueGuides.length - 1]) {
        uniqueGuides.push(hGuides[u]);
      }
    }

    var usedGuides = uniqueGuides.length > 0;
    var segments = [];
    if (usedGuides) {
      var cuts = [0];
      for (var g = 0; g < uniqueGuides.length; g++) {
        cuts.push(uniqueGuides[g]);
      }
      cuts.push(docH);

      for (var c = 0; c < cuts.length - 1; c++) {
        var segStart = cuts[c];
        var segEnd = cuts[c + 1];
        if (segEnd - segStart <= maxSafeH) {
          segments.push({ top: segStart, bottom: segEnd });
        } else {
          var subY = segStart;
          while (subY < segEnd) {
            var subEnd = Math.min(segEnd, subY + stepH);
            segments.push({ top: subY, bottom: subEnd });
            subY = subEnd;
          }
        }
      }
    } else {
      var curY = 0;
      while (curY < docH) {
        var nextY = Math.min(docH, curY + stepH);
        segments.push({ top: curY, bottom: nextY });
        curY = nextY;
      }
    }

    if (segments.length === 0) {
      return psqt_result(false, "未能生成有效切片区域。");
    }

    // 2. Duplicate merged once (zero modification to original layered PSB/PSD)
    flatDoc = srcDoc.duplicate("__psqt_slice_flat__", true);
    app.activeDocument = flatDoc;

    if (flatDoc.bitsPerChannel !== BitsPerChannelType.EIGHT) {
      flatDoc.bitsPerChannel = BitsPerChannelType.EIGHT;
    }
    if (
      flatDoc.mode === DocumentMode.INDEXEDCOLOR ||
      flatDoc.mode === DocumentMode.BITMAP ||
      flatDoc.mode === DocumentMode.LAB ||
      flatDoc.mode === DocumentMode.MULTICHANNEL
    ) {
      flatDoc.changeMode(ChangeMode.RGB);
    }
    try {
      flatDoc.flatten();
    } catch (ignoreFlat) {}

    var jpgOpts = new JPEGSaveOptions();
    jpgOpts.quality = q;
    jpgOpts.embedColorProfile = true;
    jpgOpts.formatOptions = FormatOptions.STANDARDBASELINE;
    jpgOpts.matte = MatteType.WHITE;

    var digits = segments.length >= 100 ? 3 : 2;
    var exportedCount = 0;
    var baseHistory = flatDoc.activeHistoryState;

    // 3. Crop directly on flatDoc & restore single baseHistory state (zero clipboard usage, zero RAM spike)
    for (var s = 0; s < segments.length; s++) {
      var segTop = segments[s].top;
      var segBottom = segments[s].bottom;
      if (segBottom - segTop < 1) continue;

      flatDoc.crop([
        UnitValue(0, "px"),
        UnitValue(segTop, "px"),
        UnitValue(docW, "px"),
        UnitValue(segBottom, "px")
      ]);

      var fileName = psqt_padSliceIndex(s + 1, digits) + ".jpg";
      var outFile = new File(outFolder.fsName + "/" + fileName);
      flatDoc.saveAs(outFile, jpgOpts, true, Extension.LOWERCASE);

      flatDoc.activeHistoryState = baseHistory;
      exportedCount++;
    }

    flatDoc.close(SaveOptions.DONOTSAVECHANGES);
    flatDoc = null;
    app.activeDocument = srcDoc;

    var modeDesc = usedGuides
      ? "按参考线"
      : "按 " + stepH + "px 等分";
    return psqt_result(
      true,
      "超长切图完成（" + modeDesc + "）：共导出 " + exportedCount + " 张 JPG（原图 " + docW + "×" + docH + " px）",
      {
        count: exportedCount,
        folder: outFolder.fsName
      }
    );
  } catch (err) {
    return psqt_result(false, err && err.message ? err.message : String(err));
  } finally {
    if (sliceDoc) {
      try {
        sliceDoc.close(SaveOptions.DONOTSAVECHANGES);
      } catch (e1) {}
    }
    if (flatDoc) {
      try {
        flatDoc.close(SaveOptions.DONOTSAVECHANGES);
      } catch (e2) {}
    }
    try {
      app.activeDocument = srcDoc;
    } catch (e3) {}
    app.preferences.rulerUnits = prevUnits;
    app.displayDialogs = prevDialogs;
  }
}
