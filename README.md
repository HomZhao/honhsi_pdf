# Honhsi PDF · 沉浸式阅读

<p align="center">
  <img src="https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/icon.png" width="120" height="120" alt="Honhsi PDF 标志">
</p>

<p align="center">
  在 VS Code 里安静、专注地阅读 PDF。<br>
  记住重要的页面，把纸张调成此刻最舒服的颜色。
</p>

<p align="center">
  <a href="https://github.com/HomZhao/honhsi_pdf.git" title="在 GitHub 上查看 Honhsi PDF">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HomZhao/honhsi_pdf/master/docs/github-light.png">
      <img src="https://raw.githubusercontent.com/HomZhao/honhsi_pdf/master/docs/github.png" width="18" height="18" alt="GitHub 图标">
    </picture>
    <strong>GitHub</strong>
  </a>
</p>

![Honhsi PDF 在 VS Code 中跟随浅色主题，侧栏显示两个书签](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/vscode-light-auto.png)

> 上图来自真实的 VS Code 扩展开发宿主：浅色主题下选择「跟随 VS Code」，自动采用编辑器的底色与墨色；侧栏显示两枚书签，回到上次阅读的第 3 页。

## 为什么是 Honhsi PDF

Honhsi PDF 是一个完全在本地运行的 VS Code 自定义编辑器。它不依赖在线 PDF 服务，没有账号、遥测和网络请求：PDF.js 的渲染器、Worker、字体与 CMap 都已经打包进扩展，文档只在本机被读取、绘制和编辑。

它把阅读 PDF 最常用的几件事做在一起：

| 功能 | 你能做什么 |
| --- | --- |
| 舒适阅读 | 连续滚动、按宽度/整页/固定比例缩放、从 PDF 自带目录或一键生成的目录跳转、选中并复制文字（文本型 PDF） |
| 沉浸全屏 | 点击右上角全屏按钮或在阅读区按 `F`，隐藏 VS Code 的侧栏、活动栏、标签栏、状态栏与阅读器工具栏，让 PDF 铺满整个屏幕（仅保留窗口标题栏）；按 `Esc` 或浮动按钮退出，恢复原布局并保留当前页码与缩放方式 |
| 一键生成目录 | 在「目录」标签点击「一键生成目录」，根据文字层与字号层级自动识别标题并生成可点击跳转的目录；支持重新生成、清除并恢复内置目录，结果仅保存在本机 |
| 可点击链接 | 点击 PDF 中的外部链接在系统浏览器或邮件客户端打开；内部链接在当前文档内跳到目标页与目标位置 |
| 文档编辑 | 在「编辑」标签用高亮、画笔和文本为页面添加标注，也可以用「改文字」修改或删除 PDF 原有文字；支持颜色、粗细与字号、撤销/重做、删除和清空；按 `Ctrl+S` 保存后写入 PDF 文件，重新打开仍可看到编辑结果 |
| 页内书签 | 一键收藏当前页，自动从页面文字提取标题建议，在侧栏里重命名、跳转、删除并撤销误删；同一页只保留一枚书签 |
| 记住进度 | 重新打开同一份 PDF 时回到上次阅读的页码与缩放方式 |
| 文档主题 | 6 种纸张配色（素白、羊皮纸、晨杏、青笺、雾蓝、夜读）与「跟随 VS Code」；切换时页面正文、背景、彩色图表都会同步着色 |
| 多语言界面 | 默认跟随当前 VS Code / 系统语言自动显示简体中文、繁體中文、English、한국어 或 日本語；工具栏左侧的地球按钮也可随时手动切换并记住选择；编辑工具、提示、菜单与保存通知同样完整本地化 |
| 跟着编辑器走 | 「跟随 VS Code」读取当前编辑器主题的背景色与前景色，切换 VS Code 明暗主题时页面自动重绘，无需重开文档 |
| 密码文档 | 遇到加密 PDF 时在阅读器内提示输入密码；密码只用于本次解锁，不保存、不上传 |
| 小屏可用 | 窄窗口下工具栏自动收紧，侧栏改为可滑出的浮层，阅读区保持完整 |

## 界面预览

| 羊皮纸 + 书签 | 主题选择器 |
| --- | --- |
| ![羊皮纸主题与书签侧栏](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/hero-sepia.png) | ![主题选择器，包含跟随 VS Code 与六种纸色](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/theme-picker.png) |
| **夜读主题** | **窄屏浮层侧栏** |
| ![夜读主题，深色纸张配两枚书签](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/midnight-reading.png) | ![窄屏下的侧栏浮层](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/mobile-sidebar.png) |
| **一键生成目录** | **全屏阅读** |
| ![在目录标签中一键生成五个标题条目](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/generated-outline.png) | ![真实 VS Code 中的全屏阅读：PDF 铺满整个屏幕，仅保留窗口标题栏与退出全屏按钮](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/fullscreen-reading.png) |
| **界面语言菜单** | **English 界面** |
| ![工具栏地球按钮打开的界面语言菜单，包含跟随系统与五种语言](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/language-picker.png) | ![切换为 English 后的目录标签与提示](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/docs/screenshots/language-english.png) |

上面的预览来自阅读器本身（同一份真实 PDF 与同一份打包后的 Webview 代码），文档是随扩展提供的 [阅读示例.pdf](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/samples/阅读示例.pdf)；其中全屏阅读预览截自真实的 VS Code 扩展开发宿主。

## 安装

需要 **VS Code 1.90 或更高版本**。

### 方式一：安装 VSIX（推荐）

1. 取得项目根目录下的 `honhsi-pdf-0.0.3.vsix`。
2. 在 VS Code 中打开扩展视图，点击右上角 `…` → **Install from VSIX…**，选择该文件；或者执行：

   ```powershell
   code --install-extension .\honhsi-pdf-0.0.3.vsix
   ```

3. 安装后直接双击任意 `.pdf` 文件即可打开。如果 PDF 已经用其他编辑器打开，关闭该标签页后再打开，或右键标签页选择 **Reopen Editor With… → Honhsi PDF Reader**。

> 扩展为 `*.pdf` 提供了默认编辑器关联。如果你更习惯其他 PDF 编辑器，可以在「Reopen Editor With…」里改选，或在用户设置中修改 `workbench.editorAssociations`；Honhsi PDF 不会覆盖你已有的显式设置。
>
> 首次在一个全新的 VS Code 配置中安装后，建议在已打开的 VS Code 里重新打开一次 PDF。极少数「VS Code 尚未完成首次扩展扫描、就直接把 PDF 当作命令行文件参数冷启动」的场景会暂时显示 PDF 源码；关闭该标签页再打开，或右键标签页选择「Reopen Editor With… → Honhsi PDF Reader」即可。

### 方式二：从源码运行

```powershell
npm install
npm run build
```

用 VS Code 打开本目录，按 `F5` 启动 **Extension Development Host**，然后打开 [samples/阅读示例.pdf](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/samples/阅读示例.pdf) 即可体验。也可以运行 `npm run package` 重新生成 VSIX。

## 使用指南

### 打开 PDF

- 在资源管理器中双击 PDF；
- 或打开命令面板（`Ctrl+Shift+P`），运行 **Honhsi PDF: 打开 PDF 文件…**；
- 也可在 VS Code 的「Open File」对话框（`Ctrl+O`）里选择 PDF。

工具栏左侧显示全局面板开关、文件名与界面语言按钮；中间是翻页和缩放；右侧是书签开关、文档主题与全屏按钮。

### 全屏阅读

- 点击右上角的全屏按钮，或在阅读区按 `F`，进入全屏阅读：阅读器会请求 VS Code 切换到 Zen Mode 并进入全屏，同时隐藏侧栏、活动栏、状态栏、标签栏、面包屑与阅读器工具栏，PDF 页面铺满整个屏幕（仅保留窗口标题栏）。
- 全屏时页面会按当前的缩放方式（适合宽度 / 适合页面 / 固定比例）重新排版，并保持当前页码与阅读位置不变。
- 按 `Esc`（或再次按 `F`）退出全屏；也可以点击右上角浮动的 **退出全屏** 按钮。退出后会恢复 VS Code 原来的布局、侧栏开关状态与页码，并还原全屏期间临时调整的标签栏、面包屑与居中布局设置。
- 如果当前宿主无法执行 VS Code 的全屏/Zen Mode 命令（例如在普通浏览器中预览 Webview），阅读器仍会使用 Webview 内的沉浸布局与原生 Fullscreen API 作为回退。

### 书签

- 点击右上角的**书签图标**，或在阅读区按 `B`：为当前页添加书签；再次点击/按下则移除当前页书签。
- 新书签会自动取当前页面上方最醒目的一行文字作为标题（例如「色彩，是阅读的温度。」）；提不出文字时回退为「第 N 页」。
- 点击提示条里的 **重命名**，或侧栏里的铅笔按钮，可修改标题；`Enter` 保存，`Esc` 取消。
- 使用侧栏顶部的 **收藏当前页** 添加书签时，会直接进入标题编辑。
- 删除书签后，提示条提供 **撤销**，可以恢复原来的标题与页码。
- 书签按页码从前往后排好，当前页的书签会高亮；点击书签可立即跳转。
- 每份 PDF 的每个页面只保留一枚书签。

### 文档主题

点击右上角的调色板按钮，选择：

| 主题 | 纸张 | 墨色 | 适合 |
| --- | --- | --- | --- |
| 跟随 VS Code | 当前编辑器的背景色 | 当前编辑器的前景色 | 希望阅读器和编辑器融为一体 |
| 素白 | `#fffdf8` | `#27241f` | 清爽、接近原稿的阅读 |
| 羊皮纸 | `#f4ecd8` | `#3e3124` | 长时间阅读、温暖的书页感 |
| 晨杏 | `#fdf0dd` | `#4a3124` | 柔和的暖色纸张 |
| 青笺 | `#e2ede3` | `#253b2f` | 低饱和青绿，舒缓双眼 |
| 雾蓝 | `#e7eff4` | `#243442` | 冷静的蓝灰色纸张 |
| 夜读 | `#14181e` | `#d3d9e2` | 夜间或低光环境 |

主题按钮左侧的圆点显示当前主题的主色：选择「跟随 VS Code」时，它读取 VS Code 的按钮/强调色（`--vscode-button-background`，读取不到时回退到 VS Code 默认蓝 `#0078d4`）；选择预设主题时，它显示该主题的纸张主色。切换编辑器主题或文档主题时，圆点会同步更新。

「跟随 VS Code」是真正的动态模式：它读取 `--vscode-editor-background` 与 `--vscode-editor-foreground`，并在编辑器主题变更时自动更新页面和调色板里的预览色块。你也可以在 VS Code 设置里直接修改 `honhsiPdf.theme`。

主题不只给白纸盖一层颜色：渲染完成后会把每个像素的亮度映射到「墨色 ↔ 纸张」之间，并保留约 30% 的原始色度，因此有底色的页面、插图、色块和图表会随纸色一起变化，而不是被一层纯色蒙版遮住。对色彩还原要求很高的校样场景，建议使用浅色主题或「跟随 VS Code」。

### 界面语言

- 默认使用 **跟随系统**：尚未手动指定语言时，阅读器会自动匹配当前 VS Code / 系统语言——简体中文（`zh-CN` / `zh-Hans` / `zh-SG`）显示简体中文，繁體中文（`zh-TW` / `zh-HK` / `zh-MO` / `zh-Hant`）显示繁體中文，韩语（`ko-*`）显示 한국어，日语（`ja-*`）显示 日本語，英语及其他不支持的系统语言回退为 English。
- 点击工具栏左侧的地球按钮打开语言菜单，可选择 **跟随系统**、**简体中文**、**繁體中文**、**English**、**한국어** 与 **日本語**。选择某个具体语言会固定为该语言；选择「跟随系统」会恢复自动匹配。
- 切换会立即生效：工具栏提示、按钮与菜单、空状态、加载/错误/密码提示、Toast、书签操作、日期显示以及目录摘要等界面文案都会同步更新。
- 语言选择写入用户设置 `honhsiPdf.language`（默认 `auto`，即跟随系统）；重新打开 PDF 或重启 VS Code 后会继续使用上次选择的语言。
- 语言选择也会先保存在扩展的本地状态中：刚安装或升级扩展、当前 VS Code 窗口尚未加载新的 `honhsiPdf.language` 配置清单时，切换依然会立即生效并在重载后保留；配置清单可用后会自动同步回用户设置。
- 界面语言只改变阅读器自身的文案，不会翻译 PDF 页面内容、书签标题或生成的目录标题。

### 翻页、目录与缩放

- 上一页 / 下一页按钮，或 `Alt+←` / `Alt+→`（焦点在阅读区且不在输入框时）。
- 在页码输入框输入数字后按 `Enter` 跳转；输入非数字会被过滤，超出范围的页码会给出提示并恢复为当前页。
- 侧栏切换到 **目录** 标签可查看 PDF 内置大纲，支持多级缩进；点击条目跳转到对应页面。没有内置目录时会显示空状态提示。
- 点击缩放百分比标签（如「适合宽度」）打开缩放菜单：**适合宽度**、**适合页面**，或 `50% / 75% / 100% / 125% / 150% / 200% / 300% / 400%`。
- `+` / `−` 按钮按固定档位放大、缩小；在阅读区按住 `Ctrl`（macOS 为 `Cmd`）滚动滚轮也能缩放。
- 调整缩放或开关侧栏时，阅读区会尽量保持当前阅读位置不跳动；PDF 页面为双语/混合尺寸时会按实际页面比例排版。

### 一键生成目录

- 打开侧栏的 **目录** 标签，点击顶部的 **一键生成目录**。阅读器会扫描所有页面的文字层与字号，把明显大于正文的标题按字号层级整理成目录；点击条目即可跳转到对应页面。
- 识别时会尽量忽略页眉页脚、页码、图表标题、点线和引文等非标题内容，并把自动换行的多行标题合并为一个条目。
- 没有可区分的标题字号时，会先把书签按页码整理成目录；没有书签时退而按每页最醒目的文字生成“一页一条”的目录。空白页、纯扫描件等既没有文字也没有书签的文档会提示无法生成。
- 生成的目录会显示在「目录」标签中，并保存在本机，重新打开同一份 PDF 时仍然可用。点击 **重新生成目录** 可以按当前文档内容更新。
- 如果文档本来有内置目录，生成后会提供 **恢复内置目录**；点击即可清除生成结果并回到 PDF 自带目录（没有内置目录时按钮显示为 **清除目录**）。生成的目录只保存在本机，不会写回 PDF 文件本身。
- 扫描版 PDF 没有文字层，可以先用书签收藏关键页并命名，再点击「一键生成目录」，把书签整理成目录。

### 文档中的链接

- PDF 里的链接标注会变成可点击的热点：鼠标移上去有高亮提示，也可以按 `Tab` 聚焦后按 `Enter` 打开。
- `http` / `https` 链接交由系统默认浏览器打开，`mailto:` 链接交由系统邮件客户端；阅读器本身不会跳转到网页。
- 指向文档内部页面的链接（包括命名目标和 `FirstPage` / `LastPage` / `NextPage` / `PrevPage` 命名动作）直接在当前标签页内跳转；目标带有纵向坐标时会定位到对应位置。
- 缩放或重排后链接热点会自动跟随页面重新对齐；切换页面离开视口后会随页面一起释放。
- 链接热点只在阅读器内响应点击或 `Enter`，不会携带可导航的原生链接地址；外部链接统一交给扩展宿主打开一次，不会被 VS Code Webview 再打开第二次。
- 出于安全考虑，`javascript:`、`file:`、`data:` 等不属于 `http` / `https` / `mailto` 的目标会被忽略，失效的目标也不会生成可点击区域。

### 编辑 PDF

- 点击侧栏顶部的 **编辑** 标签打开编辑面板。工具包括 **浏览**（正常阅读与点击链接）、**高亮**、**画笔**、**文本** 和 **改文字**；再次切换回浏览或离开编辑标签即可停止绘制。
- **高亮**：在页面上按住并拖动，生成一块半透明高亮。可选黄、绿、粉三种颜色，透明度在写入 PDF 时保持为半透明叠色。
- **画笔**：按住鼠标、触控板或触控笔在页面上自由绘制，可选红、蓝、黑三色以及细 / 中 / 粗三档线宽。
- **文本**：点击页面放置文本框，输入内容后点击 **添加文本** 或按 `Ctrl+Enter`；`Esc` 取消。文本支持多行、自动换行、12 / 16 / 20 / 24 字号与黑 / 红 / 蓝三色。
- **改文字**：选择 **改文字** 工具后点击页面中已有的文字，输入框会预填原文；修改后点击 **替换文字** 或按 `Ctrl+Enter`，`Esc` 取消。保存时会在页面内容流中移除对应的原始文字绘制指令，并按原字号与原基线写入新文字；把输入框内容清空后确认可以删除这段原文。
- 替换文字会用随扩展提供的 Noto Sans 字体近似原有字号与位置，不保留原 PDF 的具体字体和字重；页面旋转、倾斜文字以及无法在页面内容流中定位的复杂文字（例如部分位于 Form XObject 内的文字）会退回到白色底块覆盖后叠加新文字，可能仍保留底层可搜索的旧文字。
- 文本输入与预览使用随扩展打包的 **Noto Sans SC / KR** 字体：English、简体中文、繁體中文、日本語（汉字与假名）、한국어（韩文）都可以正常显示并写入 PDF；不支持的字符（例如 emoji）保存时会替换为 `?`。
- 面板里的编辑列表会显示每一条草稿，点击可跳到所在页，垃圾桶按钮可删除。**撤销 / 重做** 支持按钮与 `Ctrl+Z`、`Ctrl+Shift+Z` / `Ctrl+Y`；**清除全部** 后还可以用提示条里的撤销恢复。编辑热点会跟随缩放与重排重新对齐。
- 点击 **保存** 或在阅读区按 `Ctrl+S`，通过 VS Code 的保存流程把草稿写入当前 PDF 文件。保存成功后阅读器会重新载入文档，编辑内容已成为页面内容的一部分，并在任何 PDF 阅读器中可见；VS Code 标签页的未保存圆点会在保存后消失，也支持「另存为」与「还原文件」。
- 编辑直接绘制到页面内容流（扁平化写入）：高亮、墨迹和文本会成为 PDF 内容的一部分，而不是可继续在别的软件里逐条拆分的批注对象。保存后的内容在重新打开时不能再单独撤销或编辑，保存前的草稿撤销历史会在保存后清空。
- 受密码保护（加密）的 PDF 暂不支持保存编辑；保存时会提示并保留当前草稿。页面旋转不为 0 时仍可使用高亮和画笔，但暂不能放置或替换文字。

### 阅读进度与恢复

Honhsi PDF 会记住每份 PDF 上次所在的页码、缩放方式和缩放百分比；关闭标签页或重启窗口后重新打开同一份文档，会回到上次的位置。可以通过 `honhsiPdf.restoreLastPage` 关闭页码恢复。

### 加密 PDF

打开受密码保护的 PDF 时，阅读区会被一张本地解锁卡片接管：输入密码后解锁，密码错误会提示重试，也可以切换显示/隐藏密码。密码仅传给当前 PDF.js 实例，不会写入设置、书签或日志；关闭文档后即失效。

### 快捷键速查

| 操作 | 快捷键 / 手势 |
| --- | --- |
| 添加或移除当前页书签 | `B`（不在输入框内时） |
| 上一页 / 下一页 | `Alt+←` / `Alt+→` |
| 进入 / 退出全屏 | `F`（阅读区内），或右上角全屏按钮；按 `Esc` 退出 |
| 一键生成目录 | 「目录」标签顶部的「一键生成目录」按钮 |
| 保存 PDF 编辑 | `Ctrl+S`（macOS 为 `Cmd+S`），或编辑面板里的「保存」按钮 |
| 撤销 / 重做编辑 | `Ctrl+Z` / `Ctrl+Shift+Z`（或 `Ctrl+Y`） |
| 添加文本标注 / 替换原文 | 在文本输入框中按 `Ctrl+Enter`；`Esc` 取消 |
| 停止绘制工具 | `Esc`，或切回「浏览」工具 / 离开「编辑」标签 |
| 跳转页码 | 输入页码后 `Enter` |
| 取消页码输入或书签编辑 | `Esc` |
| 保存书签标题 | `Enter` |
| 缩放 | 工具栏 `−` / `+`，或 `Ctrl` + 滚轮 |
| 关闭弹出菜单 | `Esc` |
| 关闭窄屏浮层侧栏 | `Esc` 或点击遮罩 |

## 设置

在 VS Code 设置中搜索「Honhsi PDF」，或编辑 `settings.json`：

```json
{
  "honhsiPdf.theme": "auto",
  "honhsiPdf.language": "auto",
  "honhsiPdf.defaultZoom": "fit-width",
  "honhsiPdf.restoreLastPage": true
}
```

| 设置 | 可选值 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `honhsiPdf.theme` | `auto`、`paper`、`sepia`、`warm`、`sage`、`mist`、`midnight` | `auto` | 文档的纸张与墨色。在阅读器里切换主题会写回用户设置。 |
| `honhsiPdf.language` | `auto`、`zh-CN`、`zh-TW`、`en`、`ko`、`ja` | `auto` | 阅读器界面语言。默认 `auto` 跟随当前 VS Code / 系统语言，自动匹配简体中文、繁體中文、English、한국어、日本語（其他语言回退 English）；在阅读器里切换语言会写回用户设置。 |
| `honhsiPdf.defaultZoom` | `fit-width`、`fit-page` | `fit-width` | 尚未保存过阅读状态的文档首次打开时的缩放方式。 |
| `honhsiPdf.restoreLastPage` | `true`、`false` | `true` | 重新打开 PDF 时是否回到上次的页码。关闭后仍会记住缩放方式。 |

> 在单份文档里手动改过的缩放会覆盖 `defaultZoom`，并在之后记住；`defaultZoom` 只影响还没有阅读记录的新文档。

## 数据与隐私

- **PDF 内容不离开本机。** 渲染使用随扩展打包的 PDF.js Worker、CMap、标准字体、WASM 解码器与 ICC 配置；Webview 的 CSP 只允许加载扩展本地资源与当前打开的文档，不会请求 CDN 或远程服务。
- **书签、阅读进度与生成的目录保存在本机 VS Code 配置目录。** 它们通过 `globalState` 保存，以文档的绝对 URI 为键：无论是否打开文件夹，书签与生成目录都跟着这份 PDF 走。它们不会写入 PDF 文件本身，也不会自动同步到其他设备。
- **PDF 编辑只在你主动保存时写入当前文件。** 保存前的草稿只存在于当前 Webview 内存中；VS Code 热退出时会把草稿作为本地备份写到扩展存储目录，恢复或保存后由 VS Code 清理。编辑字体随扩展本地打包，不联网加载。
- **主题与界面语言偏好写入用户设置** `honhsiPdf.theme` 与 `honhsiPdf.language`（即 `settings.json`）。如果你启用了 VS Code Settings Sync，它们会按 VS Code 的规则同步；界面语言还额外保存在扩展本地状态中作为容错。书签与进度不参与同步。
- **密码不落盘。** 解锁密码只存在于当前 Webview 的内存中，不记录、不保存。
- **没有遥测、账号或网络调用。**

如果需要彻底清除数据，可在命令面板运行 **Developer: Open User Data Folder**，关闭 VS Code 后删除扩展的本地状态（或直接卸载扩展）；删除后书签无法恢复。

## 已知边界

- 书签与阅读进度以文件 URI 为键：**移动或重命名 PDF 后，原书签不会跟随**；重新收藏即可。
- 极少数冷启动场景（全新的 VS Code 配置尚未扫描扩展时，直接把 PDF 作为命令行参数传入）可能先以纯文本编辑器打开；重新打开文件即可，后续启动会直接使用 Honhsi PDF Reader。
- 暂不支持 PDF 搜索、编辑已有批注、表单填写、页面重排 / 删除、数字签名验证、OCR 与云同步。
- 编辑功能提供高亮、手绘墨迹、文本标注与原有文字替换，直接写入页面内容流，不支持独立批注对象、嵌入附件或线条 / 形状工具。受密码保护的 PDF 暂不支持保存编辑；旋转页面暂不支持放置或替换文字。
- 「改文字」目前针对页面内容流中可定位的水平文字：会按原字号与基线用 Noto Sans 重写替换文字，原字体与字重不会保留；倾斜文字、部分 Form XObject 内的文字或复杂排版无法移除原文字绘制指令时会退回白底覆盖，底层旧文字仍可能存在并可搜索。多行替换、跨多个文字层的整段替换与真正的版式重排不在此功能范围内；扫描图片中的文字需要 OCR，不能直接改字。
- 已保存的编辑会扁平化为页面内容，重新打开后不能逐条撤销或修改；保存后文本编辑会嵌入 Noto Sans 字体，文件通常会增大约几 MB。修改带数字签名的 PDF 会使原有签名失效，请先另存副本。
- 链接功能只处理 PDF 内嵌的 Link 标注；仅支持 `http` / `https` / `mailto` 外部链接、文档内跳转与常见命名动作，其他动作、附件与脚本会被忽略。不是链接标注的普通文字不会被自动识别为链接。
- 扫描版 PDF 会按图像显示和着色，但其中没有可选取的文字。
- 主题着色会改变整页的明暗与色相，不等同于原稿色彩管理；对色彩准确度敏感的审阅，请使用浅色预设或「跟随 VS Code」并在需要时切回其他编辑器核对原色。
- 超大文档的页尺寸会先批量解析，再按视口附近懒渲染；数百页的复杂图纸可能需要更长首屏时间。
- 书签仅支持单页粒度，不支持跨页选区或页内坐标。
- 一键生成目录依赖 PDF 的文字层与字号启发式：标题与正文字号相近时可能识别不到，并自动回退到书签或页面标题；少数版式特殊的文档也可能把引文、装饰文字误判为标题。生成目录不会写回 PDF，也不会更新 PDF 自带大纲。
- 全屏阅读通过 VS Code 的 Zen Mode / 全屏命令实现，并在全屏期间临时关闭居中布局、隐藏标签栏与面包屑以获得最大阅读区域；退出或关闭标签页时会恢复原来的布局与设置。若宿主的全屏命令不可用，会退回阅读器内的沉浸布局。
- 界面语言仅覆盖扩展自身的界面文案；PDF 正文、文档内置大纲以及已经保存的书签/生成目录标题保持原样。`auto` 模式会优先匹配 VS Code 显示语言，其次匹配系统区域设置；不支持的系统语言会回退为 English。

## 开发与测试

### 工程结构

```text
src/
  extension/              扩展宿主：自定义编辑器、消息协议校验、持久化、打开文件命令
    editorProvider.ts
    pdfEditor.ts           PDF 编辑写入：高亮、墨迹、Unicode 文本排版与字体嵌入
    pdfTextRemoval.ts      定位并移除页面内容流中对应原文的文字绘制指令
    stateStore.ts          书签 / 阅读位置状态机（纯逻辑，可单测）
    webviewHtml.ts         CSP 锁定的 Webview 外壳
    extension.ts
  shared/
    protocol.ts            扩展宿主与 Webview 共享的消息和类型
    links.ts               链接协议校验、目标解析与命名动作（纯逻辑，可单测）
    outline.ts             一键生成目录：字号识别、层级整理、回退与防御式校验（纯逻辑，可单测）
    edits.ts               编辑草稿类型、调色板、限制与防御式校验（纯逻辑，可单测）
    i18n.ts                五种界面语言的文案目录、日期与缩放标签本地化（纯逻辑，可单测）
  webview/                浏览器端阅读器
    main.ts                应用状态、渲染调度、交互与无障碍
    theme.ts               纸色解析、对比度、逐像素双色调映射
    readerUtils.ts         缩放档位、书签标题启发式、日期显示
    icons.ts / dom.ts
    styles.css             VS Code 变量驱动的界面样式、PDF.js 文字层、响应式布局
dist/                      构建产物（随 VSIX 发布）：扩展、Webview、Worker、CMap、字体、WASM
src/assets/fonts/          Noto Sans SC / KR 字体子集与 OFL 许可证（用于编辑文本预览与 PDF 嵌入）
samples/                   可直接打开的示例 PDF
tests/                     104 个单元测试、23 组浏览器端到端场景、测试夹具
scripts/                   示例 PDF 与图标生成工具
docs/screenshots/          README 使用的产品截图
```

### 常用命令

```powershell
npm install              # 安装开发依赖
npm run build            # esbuild：扩展 + Webview + CSS + PDF.js 运行时资源
npm run typecheck        # 分别检查扩展宿主与 Webview（含严格模式）
npm test                 # Vitest：104 个单元测试（状态存储、主题映射、工具函数、链接、目录生成、多语言、PDF 编辑）
npm run test:e2e         # Playwright 驱动本机 Edge 跑 23 组真实浏览器场景
npm run check            # typecheck + unit tests + build
npm run package          # 构建并生成 honhsi-pdf-0.0.3.vsix
```

端到端测试需要本机有 Microsoft Edge（Chromium）；也可用 `HONHSI_EDGE` 指向其他 Chromium 浏览器的可执行文件。测试脚本会在本机临时端口启动一个静态服务器，并直接加载 `dist/` 与真实 PDF 夹具，覆盖：

1. PDF 加载、画布渲染、可选择文字层与无障碍工具栏状态；
2. 按钮、页码输入、非法输入与键盘翻页；
3. 书签的添加、自动标题、行内重命名、取消编辑、重载持久化、跳转、删除与撤销；
4. 纸色切换后的像素结果、彩色内容保留、跟随宿主主题变化与显式主题持久化；
5. 适合宽度 / 适合页面 / 固定比例 / `Ctrl+滚轮`、侧栏伸缩时的锚点保持与缩放持久化；
6. 嵌套 PDF 目录的加载与跳转；
7. 加密 PDF 的错误密码、正确密码解锁与密码不残留；
8. 损坏 PDF 的错误态、重试与「选择其他文件」；
9. 无目录单页 PDF 的空状态与单页保护；
10. 480px 窄屏布局无溢出、浮层侧栏与 `Esc` 关闭。
11. PDF 链接标注的安全协议过滤、热点对齐与缩放重建、外部链接交给宿主打开、内部目标与命名动作跳转。
12. 全屏阅读的进入 / 退出、工具栏与侧栏隐藏、按宽度重排以及阅读位置保持。
13. 一键生成目录的标题识别与换行合并、条目跳转、本地持久化、清除并恢复内置目录，以及无可识别文字时的提示。
14. 五种界面语言的菜单切换、静态与动态文案翻译、Toast / 菜单本地化、重载持久化与恢复简体中文。
15. 无偏好时按系统语言（简体、繁體、English、한국어、日本語及不支持语言回退 English）自动显示，以及「跟随系统」模式的重载保持。
16. 编辑面板在五种界面语言下的工具、提示、空状态、选项与输入框文案，以及运行时切换语言；
17. 高亮拖动与自由手绘的坐标、颜色、粗细、DOM 预览、撤销 / 重做、删除 / 撤销删除、清空、缩放对齐与离开编辑标签后的只读恢复；
18. 多语言文字（English / 简体中文 / 日本語 / 한국어 / 繁體中文）的输入框、`Ctrl+Enter` / `Esc` 快捷键、字体加载预览与删除；
19. 保存按钮与 `Ctrl+S` 把草稿发送给扩展宿主、保存后清空草稿并重新载入文档。
20. 「改文字」工具对原文的预填、多语言替换、清空删除、取消、撤销 / 重做、原位置覆盖预览，以及可点击链接文字下方的文字替换。

端到端场景可按名称筛选，例如只运行新增的编辑场景：

```powershell
$env:HONHSI_E2E_FILTER = 'PDF editing:'
npm run test:e2e
```

### 实现要点

- **自定义编辑器**：`CustomEditorProvider` 为 `*.pdf` 提供 `honhsiPdf.reader`；Webview 只发送意图消息（如 `addBookmark`、`setTheme`、`saveView`、`updateEdits`、`requestSave`），所有校验、持久化与配置写入都由扩展宿主完成。编辑时宿主通过 `onDidChangeCustomDocument` 标记标签页为未保存，并实现保存、另存为、还原与热退出备份。
- **共享协议**：`src/shared/protocol.ts` 中的判别联合约束两端消息；扩展宿主对未知/畸形消息做防御式校验，状态存储对损坏的持久化数据做清洗。
- **按序持久化**：`ReaderStateStore` 在内存中同步变更、将快照按顺序排队写入 `Memento`；一次磁盘写入失败不会阻塞后续写入。
- **本地渲染与懒加载**：每个页容器先以正确宽高占位；`IntersectionObserver` 只栅格化视口前后 900px 内的页面，取消过期渲染任务，离开视口的页面释放画布与文字层。
- **PDF.js 6.5**（`pdfjs-dist` 6.5.438）：使用 `legacy` 构建；打包 Worker、169 个 CMap、标准字体、WASM 解码器与 ICC 文件，字体/中文映射/特殊图像均无需联网。
- **主题映射**：先用白底绘制页面，再对整页 RGBA 做亮度到「墨色 ↔ 纸张」的插值；保留 30% 原色度，使图表与高亮在深浅主题中都可辨认。
- **无障碍**：语义化工具栏与标签页、`aria-pressed` / `aria-checked` / `aria-current` 状态、焦点可见样式、菜单方向键导航、`prefers-reduced-motion` 支持；正文保留 PDF.js 文字层，支持原生选择和复制。
- **可点击链接**：渲染每页时读取 PDF.js 的 Link 标注，在文字层上方按页面视口坐标生成透明的语义化 `<a role="link">` 热点；热点不带 `href` / `target`，由阅读器处理点击与 `Enter` 后统一走消息协议，避免宿主把原生锚点再打开一次。内部目标由阅读器解析并滚动到目标位置，外部 URL 经 Webview 与扩展宿主双重协议校验后，由扩展宿主调用 `vscode.env.openExternal` 打开。
- **全屏阅读**：阅读器在 Webview 内切换到全屏沉浸布局（隐藏工具栏、侧栏与遮罩），并渐进增强地调用 Fullscreen API；`Esc`、`F`、全屏按钮和原生 `fullscreenchange` 都会同步退出状态，尺寸变化通过 `ResizeObserver` 触发适合宽度 / 适合页面重排并保持阅读锚点。
- **整屏全屏**：点击全屏后 Webview 通过 `setWindowFullscreen` 消息请扩展宿主执行 VS Code 的 Zen Mode 与全屏命令（带 `workbench.action.toggleCenteredLayout`、`zenMode.showTabs`、`breadcrumbs.enabled` 临时调整与恢复），把 VS Code 侧栏、活动栏、标签栏、状态栏和面包屑一并隐藏，使 PDF 铺满整个屏幕；退出、按 `Esc`、关闭标签页或原生全屏退出时都会恢复布局与设置。
- **一键生成目录**：`src/shared/outline.ts` 中的纯函数把文字项按基线和列间距聚合成行，以字符数为权重估计正文字号，筛掉页眉页脚、页码、图表标题、点线与引文，按字号层级建树并合并换行标题；识别不到标题时回退到书签或页面首行标题。生成的目录经协议校验后存入 `ReaderStateStore`，并随 `init` 消息恢复。
- **多语言界面**：`src/shared/i18n.ts` 提供 `zh-CN` / `zh-TW` / `en` / `ko` / `ja` 五份完整文案目录、语言原生名称、书签相对日期、缩放标签本地化与系统区域匹配（`matchSystemLanguage` / `resolveSystemLanguage`）；扩展宿主从 `vscode.env.language` 与系统区域解析默认语言，`auto` 模式经 `setLanguage` / `languageChanged` 消息在两端同步，阅读器切换语言时无需重载页面。
- **PDF 编辑**：`src/shared/edits.ts` 对 Webview 发来的草稿做严格校验并限制数量、坐标、墨点与文本长度；`src/extension/pdfEditor.ts` 用 pdf-lib 在原始 PDF 的干净基线上重绘所有草稿并写回，保证撤销后重建的文件不残留旧编辑。高亮用半透明矩形，画笔用圆头线段，文本按字符逐个选取 Noto Sans SC / KR 字形、自动换行并用 PDF 文本算子写入。字体在扩展宿主侧嵌入，Webview 使用同名字体的 WOFF2 子集做所见即所得预览。
- **原有文字替换**：阅读时缓存 PDF.js 文本项的变换矩阵、宽度与字号，并把每个文本层 `span` 与文本项对应起来；「改文字」点击后按原字号和基线预填原文。保存时 `src/extension/pdfTextRemoval.ts` 对页面内容流做轻量词法分析，追踪 `q/Q`、`cm`、`BT/ET`、`Tm/Td/TD/T*/TL/Ts` 等图形与文本状态，计算每个 `Tj/TJ/'/"` 的文字起点，空白化落在目标矩形内的文字绘制指令，再由 `pdfEditor.ts` 用内嵌字体写入替换文字；无法定位时用背景矩形兜底。

## 许可

本扩展的源代码以 [MIT License](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/LICENSE) 发布。阅读器内置的 [PDF.js](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/licenses/pdfjs-LICENSE.txt)（Apache License 2.0）及其随附的 CMap、字体、WASM 解码器、ICC 配置受各自许可证保护，许可证文件随 `dist/` 一并分发。详见 [THIRD_PARTY_NOTICES.md](https://raw.githubusercontent.com/homzhao/honhsi_pdf/master/THIRD_PARTY_NOTICES.md)。
