# 第三方组件声明

Honhsi PDF 在运行时随扩展分发以下第三方组件。它们的许可证文件也保存在 `dist/` 对应目录中。

## PDF.js

- 组件：`pdfjs-dist` **6.5.438**（`legacy` 构建及 Worker）
- 用途：解析、渲染 PDF，文字选择层，CMap、标准字体、WASM 解码器与 ICC 色彩配置
- 版权：Copyright © 2012 Mozilla Foundation
- 许可证：Apache License 2.0
- 完整文本：[licenses/pdfjs-LICENSE.txt](licenses/pdfjs-LICENSE.txt)
- 项目地址：<https://github.com/mozilla/pdf.js>

打包文件：`dist/webview.js`、`dist/pdf.worker.min.mjs`、`dist/cmaps/`、`dist/standard_fonts/`、`dist/wasm/`、`dist/iccs/`。

## PDF.js 资源附带的组件

下列组件包含在 PDF.js 的资源目录中，随对应的 CMap / 字体 / WASM 解码器一起分发；完整许可证文本位于各自所在目录：

| 目录 | 文件 | 说明 |
| --- | --- | --- |
| `dist/cmaps/` | `LICENSE` | Adobe CMap 资源 |
| `dist/standard_fonts/` | `LICENSE_FOXIT`、`LICENSE_LIBERATION` | Foxit 与 Liberation 标准字体 |
| `dist/wasm/` | `LICENSE_JBIG2`、`LICENSE_OPENJPEG`、`LICENSE_QCMS`、`LICENSE_QUICKJS`、`LICENSE_PDFJS_*` | JBIG2、OpenJPEG、qcms、QuickJS 等 WASM 组件 |
| `dist/iccs/` | `LICENSE` | ICC 色彩配置 |

## 构建与测试工具（不随 VSIX 分发）

`esbuild`、`TypeScript`、`Vitest`、`@vscode/vsce`、`playwright-core` 仅作为开发依赖使用；`node_modules/` 不包含在发布的 VSIX 中。它们各自的许可证可在对应 npm 包内查阅。
