# AGENTS.md — AI 交接与开发速览指南

本文件面向后续接手此项目的 AI 助手，帮助你快速理解项目架构、设计约束、已踩过的坑与开发规范。

---

## 1. 项目定位与运行环境

- **目标宿主**：Windows 版 **Adobe Photoshop 2022**（`23.x`，实际部署环境曾检测到 `23.3.1`），同时兼容 CC 2019 ~ 2024+。
- **插件架构**：**Adobe CEP（Common Extensibility Platform）扩展面板**，安装于 `%APPDATA%\Adobe\CEP\extensions\PS_QuickTools`。
- **核心前提（严禁破坏）**：
  - **禁止改为需要启动或登录 Adobe Creative Cloud 的方案**（不要改回 `.ccx` + `UnifiedPluginInstallerAgent.exe`）。
  - 用户通过根目录 **[安装插件.bat](file:///d:/Gemini/ps_pugin/安装插件.bat)** 和 **[卸载插件.bat](file:///d:/Gemini/ps_pugin/卸载插件.bat)** 实现纯本地秒装秒卸（复制文件 + 设置 `HKCU\Software\Adobe\CSXS.9~12\PlayerDebugMode = 1`）。
- **界面形态**：横条悬浮工具栏，主栏按钮带 inline SVG 图标，所有配置项收拢在可折叠的「设置」抽屉中，状态持久化在面板 `localStorage`（`psqt_*` 键名不要随意改名，以免覆盖用户已保存的目录和软件列表）。

---

## 2. 核心文件结构

| 文件 | 职责 |
| :--- | :--- |
| `CSXS/manifest.xml` | CEP 清单；开启了 `--enable-nodejs` 与 `--mixed-context`，默认几何尺寸 `1040×68` |
| `index.html` | 横条工具栏 UI、inline SVG 图标与可折叠设置面板 |
| `styles.css` | 自适应 PS 深色/浅色主题样式、状态指示灯、禁用按钮文字选中 |
| `index.js` | 面板交互、单次 IPC 桥接 `callHostJson`、内存状态缓存、懒渲染、Node 快速跳转 |
| `jsx/host.jsx` | Photoshop ExtendScript 宿主函数（全部以 `psqt_` 开头） |
| `bin/LaunchApp.cs` | 原生 Win32 窗口激活/启动器源码（自动解析 `.lnk`、`AttachThreadInput` 强制前台置顶） |
| `bin/launch-app.exe` | 安装时由 `csc.exe` 编译生成的 6KB 原生可执行文件（冷启动 ~55ms） |
| `bin/launch-app.ps1` | PowerShell 备用软件启动脚本（当 `.exe` 不存在时兜底） |
| `scripts/manage-plugin.ps1` | 编译 `launch-app.exe`、复制运行时文件到 CEP 目录并写入 `PlayerDebugMode` |

---

## 3. 已实现功能清单（共 11 项）

1. **色阶置入** (`psqt_addLevelsAndClip`)：新建色阶调整图层并剪贴到下方图层；支持自动解锁背景图层与多选分别添加。
2. **时间储存** (`psqt_saveAsWithTimestamp`)：调起 PS 原生「存储为」弹窗并预填 `YYYYMMDDHHmmss.psd`；优先当前文档目录或记住上次目录。
3. **对齐开关** (`psqt_getSnapState` / `psqt_toggleSnap`)：读取 `menuBarInfo` 中「视图 -> 对齐」真实勾选状态并切换；通过 `PhotoshopCallback` 事件 + `5s` 空闲兜底同步。
4. **宽1440** (`psqt_resizeWidth1440`)：图像宽度等比例调整为 `1440px`。
5. **黑蒙版** (`psqt_addBlackMask`)：添加黑色（隐藏全部）图层蒙版；若已有蒙版则选中通道填黑。
6. **铺满画布** (`psqt_fitLayerToCanvas`)：按 `boundsNoEffects` 缩放当前图层至画布大小并居中（默认等比铺满，设置中可切拉伸变形）。
7. **去透明边** (`psqt_trimTransparent`)：基于 `TrimType.TRANSPARENT` 裁切文档四边多余透明像素。
8. **导出JPG / 导出PNG** (`psqt_quickExport`)：各自记忆导出目录，使用 `saveAs(..., asCopy=true)` 静默导出（不触发 Save for Web 8192px 限制）；重名自动 `_1`、`_2`；PNG 支持可选导出时在合并副本上去透明边。
9. **目录1 / 目录2**：Node.js 直调 `explorer.exe` 打开配置目录（无 Node 时回退 `psqt_openFolder`）。
10. **跳软件**：配置多个 `.exe` / `.lnk`，优先通过 `bin/launch-app.exe` 激活已有窗口或启动程序。

---

## 4. 关键开发约束与避坑指南

1. **`jsx/host.jsx` 必须严格保持 ES3 语法**：
   - ExtendScript 不支持 `let`、`const`、箭头函数、`JSON.parse`、尾逗号（`[1, 2,]` / `{a: 1,}`）、`String.prototype.padStart`。
   - ActionID 使用 `psqt_c2t()` / `psqt_s2t()` 缓存；返回值统一用 `psqt_result(ok, message, extra)`（已处理 `\t` 及 `0x00~0x1F` 控制字符转义）。
   - 修改文档状态的指令必须用 `doc.suspendHistory(...)` 包裹以支持单步 `Ctrl+Z`，并在 `finally` 中恢复 `app.preferences.rulerUnits` / `app.displayDialogs`。
2. **修改 `jsx/host.jsx` 后必须同步递增版本号**：
   - 同时修改 `jsx/host.jsx` 中的 `PSQT_HOST_VERSION` 与 `index.js` 中的 `EXPECTED_HOST_VERSION`。这样即使用户未重启 Photoshop，面板也能通过 `callHostJson` 自动触发 `$.evalFile` 热重载新版脚本。
3. **修改按钮文字不要覆盖 `<svg>` 图标**：
   - 工具栏中带动态文本的按钮已将文字拆到 `<span class="btn-text">`（如 `folder1BtnText`、`appLauncherBtnText`、`settingsBtnText`），更新文本时只能改这些 `span` 的 `textContent`。
4. **Windows PowerShell 5.1 编码要求**：
   - `.ps1` 文件（`scripts/manage-plugin.ps1`、`bin/launch-app.ps1`）含中文输出时**必须保留 UTF-8 BOM**，否则 PowerShell 5.1 会按系统 ANSI 解析导致中文报错。
5. **每次修改完代码记得同步部署**：
   - 修改项目文件后，执行以下命令把最新代码同步到本机 Photoshop 扩展目录，再提示用户重启 Photoshop 2022（或重开面板）：
     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\manage-plugin.ps1" -Action install
     ```
6. **Git/GitHub 状态说明**：
   - 本机已安装 `git` 与 `gh` CLI 并登录 `jiangyongting0810`，已关联远程仓库 `https://github.com/jiangyongting0810/ps-quicktools`。推送前如遇网络超时可配合系统代理 `http://127.0.0.1:7897`。
