# Changelog

## v0.4.9 - 2026-12-27

### 优化

- 重构 MathJax

## v0.4.8 - 2026-12-27

### 优化

- 代码质量工具链重构：以 Oxlint 1.99 与 Oxfmt 0.84 替代 ESLint 10 + Prettier 3，新增 `.oxlintrc.json` 与 `.oxfmtrc.json` 统一规则与格式配置，CI `lint` job 增加 `Check formatting` 门禁
- Oxlint 启用 `correctness` 基线、React Compiler 规则、`import/no-cycle` 与 `tsrs` 类型感知，配置化 `reportUnusedDisableDirectives` 并要求抑制注释附带理由
- 新增 `.gitattributes` 固定 LF 行尾，`.oxfmtrc.json` 统一 `trailingComma: "all"`、`arrowParens: "always"`、内置 import 与 package.json 排序
- TypeScript 升级至 7.1.2（Go 原生编译器），`tsconfig.electron.json` 补 `"types": ["node"]` 以适配 TS 7 默认 `types: []`
- 移除旧配置 `eslint.config.mjs`、`.prettierrc` 与 `.eslintcache`；`npm run check` 聚合 lint、format:check 与 typecheck

### 修复

- 补齐 `src/renderer/assets/vendor/**` 生成物忽略边界，避免生成物被 lint/format 扫到
- 修复 Oxlint 类型感知与核心规则报错：主进程窗口加载、外部链接打开、启动流程与「关于」对话框补错误捕获；渲染层 fire-and-forget 渲染补 `void` 并修正 `doFullRenderRef` 类型；`waitForFonts` 复用 `withTimeout` 避免定时器悬挂与未处理 rejection；`footer.content` 去除被 `string` 覆盖的冗余联合；Mermaid/MathJax 序列化窄化为字符串以避免 `[object Object]`；删除 `LayoutDOMManager.sourceHash` 死字段
- 修正 `.oxfmtrc.json`：`sortImports.newlinesBetween: false` 解除与 `partitionByNewline` 的配置冲突，忽略含 `$$` 占位符的 `preview.css` 模板，并按配置统一格式化全仓 import 与行尾
- 将 `will-frame-navigate` 的 `@ts-expect-error` 移至参数行，修复格式化后 typecheck 报未使用指令的问题
- Playwright 测试稳定性治理：全局 `timeout` 提至 60s 以覆盖 Paged.js 完整渲染链路，移除 `beforeEach` 与模板预览用例中的 `networkidle` 等待、`page.goto` 统一 `domcontentloaded`，模板预览断言超时提至 30s，并为「should render multiple content pages」补 `.pagedjs_page` 等待以消除渲染竞态

## v0.4.4 - 2026-12-26

### 优化

- Mermaid 升级至 13（标准包、无可选插件）：采用 v13 新外观、DOM-free 懒加载与动态 import，清理旧版 113 个传递依赖
- Mermaid 预渲染改为 DOM 节点级处理，移除正则与字符串替换，消除 `$&` 等特殊字符展开问题
- Paged.js 兼容修补按 v13 SVG 结构重写：移除 v12 的外部 `<style>` 复制与 `data-id→id` 根修补，收窄 `[data-id]→id` 恢复范围以避免污染文档 id 空间
- 抽出公共超时工具供 MathJax/Mermaid 复用；`typecheck` 改为 CI 阻断门禁

### 修复

- Mermaid 配置 no-op：改为不可变配置与一次性初始化，删除 6 个未调用导出
- Mermaid 预渲染增加单图 8s / 模块加载 15s / 全文 30s 超时，失败或超时仅影响当前图表并展示本地化错误摘要
- DOMPurify 净化失败改为 fail-closed 并抛出本地化错误码；封面日期与全局错误页 stack 增加转义

## v0.3.20 - 2026-12-19

### 修复

- TOC 跳转失效的根因与 nav 放行修复
- 两处 generateHtml 补传 locale 及其与目录渲染的关系
- 三处 lint 类型问题（isImageBlock 类型谓词、fonts.ready 回调、tex2svg 局部常量）

## v0.3.17 - 2026-12-19

### 优化

- 升级依赖项

## v0.3.16 - 2026-11-2

### 新增
- KBD 支持
- TOC 支持

## v0.3.13 - 2026-10-31

### 优化
- 内置「中文技术文档」示例正文改为独立 MD 文件，启动自动导入
- 帮助菜单新增「中文技术文档」项，可点击在软件内查看该文档
- 设置页移除 YAML Front Matter 说明，相关说明移至预设模板「中文技术文档」内详述
- 模板目录入口与「清除所有个人数据」从设置页迁移至模板面板的「数据与目录」分区

### 修复
- 帮助菜单「字体授权协议」更名为「GWM Sans 字体授权协议」
- 选中用户自存模板时正文重置为空白页（仅应用其排版设置）
- 修复 内置「中文技术文档」改为独立 MD 文件后，纯浏览器/测试环境下默认正文为空导致封面渲染失败（coverTitleMissing）的问题

## v0.3.11 - 2026-10-27

### 优化
- 设置页面UI样式

## v0.3.9 - 2026-10-27

### 新增
- 重构字体使用方式及安装目录

### 修复
- 修复 测试报错

## v0.3.7 - 2026-10-25

### 新增
- 重构菜单

### 优化
- 统一设置面板与预览正文的滚动条样式

## v0.3.5 - 2026-10-13

### 修复
- 修复 点击语言切换按钮后导入的文件重新渲染的问题
- 修复 构建报错

## v0.3.3 - 2026-10-09

### 修复
- 修复 CI 的 build 失败

## v0.3.2 - 2026-10-09

### 修复
- 修复 CI 的 测试 失败

## v0.3.1 - 2026-10-09

### 修复
- 修复 CI 的 eslint 检查失败

## v0.3.0 - 2026-10-09

### 新增
- 自定义模板改存到应用数据目录下的独立 JSON 文件（Windows `%APPDATA%\Aimtp\templates`、macOS `~/Library/Application Support/Aimtp/templates`、Linux `~/.config/Aimtp/templates`）
- Windows 安装包改为向导式 NSIS 安装

### 变更
- 预设模板收敛为唯一的「中文技术文档」
- 首次启动会把历史上存放在 `localStorage` 中的自定义模板一次性迁移到磁盘目录，迁移成功后清除旧副本；取不到主进程 API 时（如纯浏览器测试环境）仍退回 `localStorage` 读写，行为不变

## v0.2.45 - 2026-10-07

### 修复
- 修复「每格一张图片」的表格列宽错乱、图片被压小：图片块判定把 `<td><img></td>` 当成了独立的图片段落（它与正文里的 `<p><img></p>` 在判定上完全同构），于是 `separateAdjacentImageBlocks()` 在 `<tr>` 的两个 `<td>` 之间插入零高度 gap 元素。`<tr>` 只接受 `td`/`th` 子元素，多余的 `<div>` 会被浏览器包成匿名单元格，表格网格从 N 列变成 N+1 列（表头仍是 N 个 `th`），列宽随之重排。现在 `protectImageBlocks()` 与 `separateAdjacentImageBlocks()` 共用新的 `isStandaloneImageBlock()` 判定，一律排除表格上下文内的图片，与既有的 `tryFitImageBlockToPage()`（只认 P/DIV 父容器）保持一致；正文里连续相邻的 `<p><img></p>` 仍照旧补 gap，防止后续图片段落丢失。表格单元格专用的处理（零高度守卫、固有尺寸回填、图片 `max-height` 兜底）不受影响

## v0.2.44 - 2026-10-07

### 修复
- 修复打开软件时会渲染上次导入的文件：zustand `persist` 此前把正文 `markdown` 一并写入 localStorage（`aimtp-app-storage`），启动时 rehydrate 直接把旧正文恢复进 `PreviewPanel`。现在 `partialize` 不再持久化 `markdown` 与 `currentTemplate`，并在 `merge` 中显式重置为默认模板（空白文档），因此即使本机已存在历史数据也不会被浅合并恢复；locale、主题、页面、字体、扩展、封面、页眉页脚、预览等设置仍照旧持久化

## v0.2.43 - 2026-10-07

### 修复
- 修复表格单元格内图片上方多出一条空白行：为绕开 Paged.js `lastChildCheck()`（移除「带 `data-overflow-tagged` 且 `textContent` 为空」的元素），每个 `td`/`th` 最前面都会插入一个零宽空格文本节点；而 `<img>` 在 preview.css 下是 `display:block`，该文本节点会被包成匿名块并独占一个行盒，表现为图片上方多一条空白行。现在单元格的首个子节点是块级元素时改为插入零高度块级守卫（`height:0;line-height:0;overflow:hidden` + 内部 U+200B），`textContent` 仍非空、块依旧不会被删除，但单元格内不再产生行盒；纯文本与空单元格维持原样，不影响行内基线对齐

## v0.2.42 - 2026-10-06

### 修复
- 修复满页图片块被 Paged.js 整块删除：其 `lastChildCheck()` 会移除「带 `data-overflow-tagged` 且 `textContent` 为空」的元素，而图片块的 `textContent` 恒为空（`<img>` 不产生文本），一旦所在页触发溢出处理（后面只要跟正文就会触发），块连同图片一起被 `removeChild`，表现为图片从 DOM 中彻底消失、`img` 数量为 0。现在给整页图片块内追加一个含 U+200B 的零高度守卫子元素，使 `textContent` 非空、块不可删除
- 移除上一版的强制分页（`data-break-before="page"`）尝试：溢出处理无法回避，强制分页既没解决问题又有产生空白页的风险

## v0.2.41 - 2026-10-06

### 修复
- 满页图片块（约等于内容区高）改为强制从新页开始（`data-break-before="page"`，与 H1/H2 自动分页同一套机制），使其总是独占页顶、不再走 Paged.js 的溢出搬移/拆分路径 —— `<img>` 不可拆分，走那条路径会被清理掉，表现为图片当前页与下一页都不显示
- 满页图片块恢复为普通块级流结构（去掉固定高度容器与 flex），与非超长图同构；仅保留段边距归零与图片的精确高度上限，铺满效果不变

## v0.2.40 - 2026-10-06

### 修复
- 修复连续图片中「末位那张满页图」整块丢失：Paged.js 拆分溢出时，图片块没有后继兄弟节点会让 `data-overflow-tagged` 一路标记到页内容容器，容器与其克隆体随后被当作溢出残留清理，表现为当前页和下一页都不显示。现在给末位整页图片块补一个零高度哨兵，让标记停在图片块这一级（不占版面、不会多排空白页）

## v0.2.39 - 2026-10-06

### 优化
- 超长图在「内容区」（纸张减去所设页边距）内放大到理论最大尺寸：高度受限的图独占一页，图片块改为精确内容区高度的容器（段边距归零、图片居中），图片在其中等比最大化——不裁切、不变形、不出血、不拆成多张
- 图片高度上限由「内容区高 × 0.95」改为「内容区高 − 4px − 段边距」，纵向浪费由约 8% 降至约 0.4%；4px 用于兜住亚像素取整，避免重演 Paged.js 判定放不下导致图片整块消失

## v0.2.38 - 2026-10-05

### 优化
- 图片适配比例测试.

## v0.2.37 - 2026-10-05

### 优化
- 图片适配比例测试.

## v0.2.36 - 2026-10-05

### 优化
- 图片适配比例测试.

## v0.2.35 - 2026-10-05

### 优化
- 图片适配比例由 0.97 回调至 0.96.

## v0.2.34 - 2026-10-05

### 优化
- 图片适配比例由 0.98 回调至 0.97.

## v0.2.33 - 2026-10-05

### 优化
- 图片适配比例由 0.85 上调至 0.98，分页时图片更大（更接近原图尺寸）

## v0.2.32 - 2026-10-05

### 优化
- 图片适配比例由 0.85 上调至 0.95，分页时图片更大（更接近原图尺寸）

## v0.2.31 - 2026-10-04

### 工程
- 修复 ESLint 报错：移除 PreviewPanel 中多余的 eslint-disable 指令（未使用的禁用注释触发 `--report-unused-disable-directives` 错误）

## v0.2.30 - 2026-10-04

### 工程
- 修复 ESLint 警告：PreviewPanel 中 useCallback 的 renderNonce 未使用依赖（`exhaustive-deps`）

## v0.2.29 - 2026-10-04

### 修复
- 再次尝试修复图片跨页后整块消失-连续多张图只有第一张显示
- 修复导入文件后重新渲染

## v0.2.28 - 2026-10-04

### 修复
- 再次尝试修复图片跨页后整块消失-连续多张图只有第一张显示

## v0.2.27 - 2026-10-04

### 修复
- 再次尝试修复超高图片在分页后整块消失

## v0.2.26 - 2026-10-04

### 修复
- 修复控制台报警

## v0.2.25 - 2026-10-04

### 修复
- 修复图片跨页后整块消失-连续多张图只有第一张显示

## v0.2.24 - 2026-10-04

### 修复
- 修复超高图片在分页后整块消失

### 工程
- 依赖升级

## v0.2.23 - 2026-10-04

### 优化
- 移除 `src/renderer/index.html` 中 6 条字体 preload

### 修复
- 修复超高图片在分页后整块消失（当前页与下一页均找不到 `<img>`）

## v0.2.22 - 2026-10-03

### 工程
- 裁剪 `types/pagedjs.d.ts` 由 141 行至 20 行：运行时 pagedjs 经 `scripts/build-pagedjs-iife.mjs` 打成 IIFE 注入 iframe、不经由模块导入，故仅保留实际消费的 `Flow` 及其成员类型 `Page`，删除五个 `Previewer*` 事件接口、`Previewer` / `HandlerContext` / `Handler` / `Chunker` / `Polisher` 类与自定义 Handler 注册中心的残留声明（`registerHandlers` / `initializeHandlers` / `registeredHandlers`）；连带删除 `PagedJsAdapter.PagedJsBridge` 接口中 `Handler` / `Chunker` / `Polisher` 三个零引用字段。
- 收敛模块导出：`cssTemplate.ts` 的 `CssVariables` / `buildCssVariables` / `interpolate` 与 `CssVariableCategories.ts` 的三个 `*_VARIABLES` 列表去掉 `export` 改为模块内部使用，并删除零引用的 `CssVariableCategories` 接口。
- 删除 `CSS_VARIABLE_CATEGORIES` 常量及其 getter `SettingChangeClassifier.getVariableCategories()`：该常量的唯一使用点正是这个自身零调用的 getter，二者构成共同死簇，须一次清除（仅去掉 export 会因触发 `no-unused-vars` 导致 CI 的 `--max-warnings 0` 失败）；三个 `*_VARIABLES` 仍服务于 `VARIABLE_CATEGORY_MAP`
- 删除 `markdown.ts` 的 `resetMarkdownIt`（4 行）：它是 `createMarkdownIt` 的纯别名，且其 `reset` 命名具误导性 —— 既不清理缓存也不重置状态，缓存命中时直接返回既有实例；`htmlGenerator.ts` 改用 `createMarkdownIt`。
- 消除 `SettingChangeCategory` 类型重复定义：`useAppStore.ts` 保留唯一定义源，`SettingChangeClassifier.ts` 改为重导出（store 是三者中最底层的模块，反向做会引入 `store → orchestration` 的循环依赖）。

## v0.2.21 - 2026-10-03

### 工程
- 删除 `scripts/fix-crossorigin.mjs`（18 行）：其逻辑与 `vite.config.ts` 内联的 `fix-crossorigin` 插件逐字相同（均对构建产物 `index.html` 执行同一条 `crossorigin` 正则替换），属重复实现；连带删除仅用于触发它的 `build:vite` npm 脚本。经查证 `npm run dist` 链路（`dist → build → build:renderer`）从未包含该脚本，其唯一调用入口仅存在于 CI，因此**对打包安装包零影响**
- CI 收敛：删除 lint job 的 `Build Vite` 步骤，test job 构建命令由 `build:vite` 改为 `build:renderer` 并补 `NODE_OPTIONS: '--max-old-space-size=4096'`。Linux 构建由 2 次降为 1 次，每次 push 省约 1.5-3 分钟；同时修复「同一构建命令在 lint 有内存限制、在 test 却没有」的不一致
- 删除 `useAppStore` 中零读写的 `generatedHtml` / `setGeneratedHtml`（4 行）：全项目无任何读取或调用点，且从未写入 persist `partialize` 白名单，localStorage 无历史数据，无迁移影响
- 删除两份 logger（`src/main/logger.ts` 与 `src/renderer/utils/logger.ts`）中零调用的 `info()` 方法（各 5 行）：`log` / `warn` / `error` / `debug` 均有实际使用，仅 `info` 无人问津；两份文件仍各自保留（主进程读 `process.env.NODE_ENV`、渲染进程读 `import.meta.env.PROD`），维持「除首行外逐行相同」的既有对称性
- 删除 `scripts/build-pagedjs-iife.mjs` 注入的 `window.__pagedjs.createHandler`（3 行）：全项目无调用方，自定义 Paged.js Handler 机制已随早期版本移除；`createPreviewer` 保留，分页与预览行为零变化
- 删除 `PreviewPanel.tsx` 中未被使用的 default 导出（1 行）：唯一导入方 `App.tsx` 使用具名导入，删除后组件层导出方式统一为 named（`App.tsx` 作为应用根组件保留 default，属有意设计）
- 删除 `base.css` 与 `layout.css` 中失效的浏览器前缀 `-moz-user-select` / `-ms-user-select`（共 4 行）：应用唯一运行环境为 Electron（Chromium 内核），Gecko / Trident 前缀永不生效且被直接忽略；保留 `-webkit-user-select`、`::-webkit-scrollbar` 系列与 `-webkit-print-color-adjust`

## v0.2.20 - 2026-10-03

### 工程
- 删除todo文件

## v0.2.19 - 2026-10-03

### 工程
- 删除三条零调用方的主进程 IPC 通道：`generate-pdf`（约 65 行，导出统一走 `pdf:print-from-layout-html`，`usePDFExport` 中的 `exportPdf` 是同名本地函数，非 IPC 调用）、`select-file`（文件导入走 `useFileImport` 的 DOM `<input type=file>`）、`window-state-changed`（maximize / unmaximize 事件发送，渲染进程无订阅）；连带删除 `preload.ts` 的 `exportPdf` / `selectFile` / `onWindowStateChanged` 桥接及 `electron.d.ts` 中对应类型声明，preload 与类型声明同步收敛为一致的 `selectSavePath` / `savePdfToPath` / `printFromLayoutHtml` 三条在用通道
- 删除 `src/shared/i18n.ts` 中随 `select-file` 一并失去引用的 `file-read-error` key（zh / en）

## v0.2.18 - 2026-10-03

### 工程
- 删除 `useAppStore` 中四个零消费的迭代3状态：`exportProgress` / `setExportProgress`（无 set 调用、无读取，连带删除仅为其服务的 `ExportProgressState` 接口）、`lastExportPath` / `setLastExportPath`（无 set 调用，唯一"读取"是 persist `partialize` 的自我持久化）、`layoutDOM` / `setLayoutDOM`（3 处写入、0 处读取，读侧一律走 `layoutDOMManager.getCurrent()`）、`settingChangeCategory` / `setSettingChangeCategory`（3 处写入、0 处读取）；`SettingChangeCategory` 类型保留（`PreviewPanel` 的分类逻辑仍在使用），`ExportOrchestrator.onProgress()` 与 `ExportTypes.ExportProgress` 为同名独立实现，不受影响
- `layoutDOM` 移出 store 同时消除一处重复强引用：store 与 `layoutDOMManager` 各持有一份含 `Document` 的 LayoutDOM，前者阻止 GC，删除后内存收敛为单一持有者
- `lastExportPath` 移出 persist 白名单：旧 localStorage 中的冗余键在 rehydrate 时被自动忽略，无迁移影响
- `PreviewPanel` 移除 2 处 selector 与 6 处状态写入，同步清理 3 个副作用的依赖数组；初始化 `PreviewOrchestrator` 的 `useEffect` 依赖数组改为 `[]`（原依赖仅为两个已删除的 store setter，恒稳定）

## v0.2.17 - 2026-10-03

### 工程
- 删除 `LayoutDOMManager` 中三个零引用成员：`invalidate()`（全库无调用）、`extractMetadata()` 与 `buildProvenance()`（与 `PagedJsAdapter` 内私有同名实现重复且更弱：缺 `flow.total` 精确页数，`webContentsId` 参数化但实际无人传入）；元数据与来源信息统一由 `PagedJsAdapter` 产出
- 删除 `PreviewOrchestrator` 中 `forceRender()` / `getCurrentLayoutDOM()` / `getStats()` 三个无调用方方法，连带清理 `stats` 统计字段、`RenderPathStats` 接口、渲染耗时统计更新与只写不读的 `prevSettings`；`render-complete` 事件的 `durationMs` 保留
- 移除导出取消链路：删除 `ExportOrchestrator.cancel()`、`abortController`、4 处 `checkAborted()` 及 catch 中的 `AbortError` 分支（导出过程无取消入口，该链路恒空转）；进度回调 `onProgress()` 保留，供后续接进度条
- 删除 `src/shared/i18n.ts` 中零引用的 `select-file` / `pdf-filter` 两个 key（主进程 dialog filters 仍使用硬编码文案）
- 删除 `markdown.ts` 中空 `if (options.codeHighlight) {}` 块（代码高亮已在 highlight 回调中处理，行为不变）
- `PreviewPanel` 三处 `layoutDOMManager['hashContent']()` 方括号访问改为 `.hashContent()`

## v0.2.16 - 2026-10-03

### 工程
- 删除旧版模板 UI 遗留死 CSS（约 220 行）：components.css 的 template-dropdown / -menu / -item、弹窗式 template-selection-overlay / -panel / -header / close-btn、卡片式 template-grid / template-card（-header / -actions）、.panel-header 系列及 fadeIn / slideUp keyframes；layout.css 的 toolbar-title / toolbar-divider / .toolbar .btn-text / margin-inputs / .preview-panel.preview-full-width（保留在用类：template-selection-inline(-panel) / -content / template-section / template-card-icon / -desc / template-select-btn / -delete-btn）
- 移除 PreviewPanel 被忽略的 className prop：组件从不解构 props，App.tsx 传入的 preview-full-width 从未生效（选择器前缀 .preview-panel 无对应 DOM，根元素样式由 containerStyle 内联覆盖），同步删除调用参数与 PreviewPanelProps 类型声明

## v0.2.15 - 2026-10-03

### 工程
- 删除零引用类型声明文件 `src/renderer/types/woff2.d.ts`（`*.woff2?base64` 全库无 TS 导入，字体统一由 CSS `url()` 引用）
- 清理 `src/renderer/types/css.d.ts` 中 6 处死声明：`*.css` / `*.svg` / `*.woff` / `*.woff2` / `*.ttf` 五条资源通配声明（同等功能已由 vite/client 提供，全库资源类导入仅两处 `?raw`、一处 CSS 副作用导入），以及与 `pagedjs.d.ts` 重复的 `declare module 'pagedjs'` 副本（`import type { Flow }` 的类型来源统一为 `pagedjs.d.ts`）

## v0.2.14 - 2026-10-02

### 工程
- 删除 HandlerRegistry（全库无 register() 调用，getAllHandlerClasses() 恒返回空数组）及 PagedJsAdapter 中配套的 Handler 注册链路（registerHandler / clearHandlers / registeredHandlerConstructors 与 layout() 内的注册块）：运行时从未注册过任何 Paged.js Handler，分页与预览行为零变化
- AimtpHandler.ts 缩减为纯类型文件：移除无子类的抽象基类与 Handler 上下文，仅保留页眉页脚配置类型（HeaderFooterConfig / FrontMatter）

## v0.2.13 - 2026-10-02

### 工程
- 删除 useAppStore 中零引用的自动保存子系统（约 68 行死代码）：应用无编辑器场景、全库无 UI 调用入口，且与 zustand persist 形成双重持久化冗余；用户遗留的 localStorage 数据启动时被自动忽略，无迁移影响

## v0.2.12 - 2026-10-02

### 修复
- 修复中文长段落跨页时预览渲染崩溃（TypeError: Cannot read properties of undefined (reading 'ref')）：pagedjs 0.5.0-beta.2 发布的 dist 产物仍含旧版 indexOfTextNode，未防护溢出拆分文本节点的 previousSibling 为文本节点的场景；新增 IIFE 注入补丁 1.8 将非元素兄弟路由至按字计数路径

## v0.2.11 - 2026-10-02

### 工程
- 删除零引用死文件：HeaderFooterHandler、HeaderFooterMaterializer、CssArchitecture、PreviewPanel.css、exportHtmlGenerator 及 debug-layout.html（页眉页脚功能由 PagedJsAdapter 内联实现承担，不受影响）
- 移除 usePDFExport 中永不执行的旧版导出分支（含对已删 exportHtmlGenerator 的动态 import），导出统一走 ExportOrchestrator 管线
- 更新三处指向已删模块的过时注释

## v0.2.9 - 2026-10-01

### 工程
- markdown-it v15 升级收尾：移除过时的 @types/markdown-it 与 @types/markdown-it-footnote（连带 @types/linkify-it），footnote 类型改为本地声明并锚定 v15 内建类型

## v0.2.8 - 2026-10-01

### 工程
- CI 提速：移除 build-electron 与 test job 中的重复构建，每次 push 少 2 次全量 vite build
- 测试服务器由 npx serve 改为 npx vite preview，消除运行时隐式拉取未锁定依赖的供应链风险
- 移除本地向脚本（dev/dev:vite/dev:electron/preview/test:preview）与未用依赖 concurrently/wait-on

## v0.2.7 - 2026-10-01

### 优化
- 安装包深度瘦身：仅渲染进程使用的 16 个依赖（react/mermaid/mathjax/highlight.js 等）移至 devDependencies，不再重复打进安装包

## v0.2.6 - 2026-10-01

### 优化
- 安装包瘦身：移除 asar 内冗余字体副本（约 13.5MB），预览与 PDF 导出的字体加载路径不受影响

### 工程
- GitHub Release 页面开始展示版本变更说明（CHANGELOG.md 自动抽取）
