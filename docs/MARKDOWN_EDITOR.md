# Markdown 编辑器：设计、设置与验收

更新：2026-10-20。本文记录本轮实现方向和验收约定，不代表桌面安装包或真实 WebView 已通过验收。

## 本轮选择

在现有 source-first 正文链路上增量扩展 `RichImageBody`，保留 Pretext 的图片／表格自由绕排、图层、拖动和缩放。Markdown 字符串继续是正文唯一事实来源；显示出来的文字、格式标记、短对象名和 DOM 都是它的投影。格式化操作修改选区对应的源文范围，禁止用全文 HTML／富文本 AST 序列化替换原文。

编辑时，在当前逻辑行显示真实 Markdown 标记，例如 `**粗体**`，内容继续保持粗体；离开后隐藏标记。粗斜体等语义样式与标记显隐独立计算。逻辑行按源文换行划分，Pretext 的自动折行不产生新的逻辑行。使用本项目现有语法，包括 `*…*` 斜体和 `_…_` 下标，不能因更换解析器静默改变已有含义。

图片和表格始终作为对象处理：`<image_x>`／`<table_x>` 是短名称，背后保留完整受控标签和属性；选区、复制、剪切、删除以整个对象为单位。光标或选区经过对象时不展开标签。只有用户主动点击现有源码按钮才进入完整源码编辑。对象的数据和排版规则见 [图片与扩展 Markdown](IMAGE_MARKDOWN.md)。

本轮不迁移到 CodeMirror 6，也不新增编辑器引擎依赖。CodeMirror 6 是后续引擎候选，须先通过自由绕排、IME 和多窗口 PoC。

## 设置 → Markdown 编辑器

设置放在独立的“Markdown 编辑器”分组。这些是本地编辑偏好，不写入卡片正文、分享包或协作操作记录。活动行、光标和选区仍由各窗口独立维护。程序标签、说明和无障碍文案统一接入 [多语言配置表](../KankanBan/src/i18n/README.md)。

| 字段 | 默认值 | 行为 |
| --- | --- | --- |
| `revealScope` | `line` | `line` 显示当前源文逻辑行的标记；`block` 显示当前文本块；`all` 显示全部普通文字标记；`none` 始终隐藏 Markdown 标记。 |
| `markerStyle` | `muted` | `muted` 使用次要文字色；`accent` 使用主题强调色。只改变标记颜色，不改变内容格式。 |
| `revealSelection` | `true` | 在 `line`／`block` 下，也显示非空选区涉及的所有源文行的标记；`all` 无需该开关，`none` 不展开。 |
| `revealCodeFences` | `true` | 编辑代码块时显示整个代码块的源码，包括起止围栏；独立于普通标记范围，允许定位围栏后继续输入。关闭后恢复普通显示范围规则。 |
| `autoCloseCodeFences` | `true` | 在空白行连续键入第三个反引号时补齐结束围栏，光标进入中间空行；排版和源码模式共用，粘贴和输入法组合不触发。 |
| `followCaret` | `true` | 输入、回车、删除及本地撤销后，按光标的新位置最小限度滚动正文。不会因单纯改设置或后台同步抢走视图；离开编辑器即取消排队的滚动。 |
| `formatShortcuts` | `true` | 启用 Ctrl/Cmd+B 粗体、Ctrl/Cmd+I 斜体、Ctrl/Cmd+Shift+X 删除线；快捷键通过源文编辑并进入本地正文撤销。 |
| `spellcheck` | `true` | 向原生编辑区域声明拼写检查偏好；实际语言和检查效果取决于系统及 WebView。 |
| `copyFormat` | `markdown` | 排版编辑对外复制时，`markdown` 保留选区对应的 Markdown；`plain` 复制可见文字，对象保留短名称。源码模式对外始终复制原文；应用内部通过自有剪贴板格式保留 Markdown 与对象。 |

`revealScope=none` 的优先级高于选区显示：即使 `revealSelection=true`，选中文本也不展开普通标记，仍可按复制格式取得原文。`revealCodeFences` 是独立的代码块例外；需要全部隐藏时同时关闭它。任何组合都不自动展开对象标签。显隐、配色、选区和设置变化不得触发正文保存、增加正文撤销项或改写对象属性；恢复默认值同样如此。

正文的连续空格在阅读和编辑时均按原文保留，自由绕排也使用对应的空白宽度参与测量；不将原文替换为不换行空格或实体。代码块原有缩进与空白继续保持。

## 实现边界

- **源文坐标贯穿链路。** 复用现有 `data-source-start/end/map` 和源文选区映射；隐藏标记不能丢失源文长度，显示标记不能伪造字符。对象、转义、嵌套格式及 Pretext 切片均需映射到原文。局部编辑外的文字、标签属性顺序、空白和换行保持原样。
- **保留原生输入过程。** 输入法组合期间避免重建正在输入的 DOM、切换临近标记或抢占选区；组合结束后再恢复视图计算。格式快捷键、对象插入和程序设置选区必须尊重组合状态。
- **共享正文，分离视图。** 各窗口只传播真实内容修改；不能把本窗口显隐结果保存回正文，不能用旧渲染结果覆盖另一窗口的新内容。外部正文更新后的光标与撤销策略必须有回归覆盖。
- **保留排版坐标。** 标记参与当前文字测量和排版，但不改变对象的坐标原点、存储尺寸和图层。显隐造成的文本宽度变化不得被解释为拖动或对象排版修改。
- **保守解释语法。** 代码、转义和不完整结构保留字面内容；受控对象解析继续遵循既有路径与属性校验。标记显隐不启用任意 HTML。

现有主要入口为 `KankanBan/src/webview/RichImageBody.tsx`、`markdown-editor-model.ts`、`MarkdownEditor.tsx` 和 `src/core/markdown-editor-options.ts`。本轮在这些边界上扩展，不以“支持 live preview”推导出已经具备完整编辑器引擎的 IME、bidi 或移动端保证。

代码块、空格与光标跟随的改动分布：

- `markdown-syntax-reveal.ts`、`RichImageBody.tsx`、`markdown-syntax-reveal.css`：活动代码块源码显示、连续空格的渲染与测量、空代码行的源文映射；对象属性不参与围栏识别。
- `markdown-code-fence.ts`、`VisualBodyEditor.tsx`、`MarkdownEditor.tsx`：两种编辑模式共用围栏补全，保留源文坐标和本地撤销；输入法组合、粘贴与已有围栏受到保护。
- `editor-caret-visibility.ts`：合并同一帧的跟随请求，只滚动卡片正文内的滚动容器；按照选区活动端测量，失焦、禁用和卸载后取消，不移动系统窗口或页面。
- `markdown-editor-options.ts`、`MarkdownEditorSettings.tsx`、`WorkspaceApp.tsx`、`zh-CN.json`：新增三个默认开启的偏好及设置文案，继续使用本地视图状态保存。

## 参考方案与许可证

以下是调研依据，取舍针对本项目。许可证以链接所示上游文件为准；本轮未复制这些项目的实现代码。

| 方案 | 可借鉴机制 | 本项目取舍／许可证 |
| --- | --- | --- |
| [HyperMD](https://github.com/laobubu/HyperMD/blob/master/src/addon/hide-token.ts) | 根据 token 与选区交集显示／隐藏语法，显隐是视图状态。 | 基于 CodeMirror 5，并访问其内部布局接口；参考交互，不作为新引擎。[MIT](https://github.com/laobubu/HyperMD/blob/master/LICENSE)。 |
| [Zettlr](https://github.com/Zettlr/Zettlr/blob/develop/source/common/modules/markdown-editor/renderers/render-emphasis.ts) | CM6／Lezer 找到强调节点，只替换分隔符；选区接触节点时恢复标记。 | 参考 source-first 架构和可配置显隐，不直接移植源码。[GPL-3.0](https://github.com/Zettlr/Zettlr/blob/develop/LICENSE)。 |
| [Vditor IR](https://github.com/Vanessa219/vditor/blob/master/src/ts/ir/expandMarker.ts) | 编辑当前结构时展开标记，并为 composition 设置保护。 | IR 通过 DOM 与 Markdown 转换，不能直接保证原文逐字符保留；不替换当前存储链路。[MIT](https://github.com/Vanessa219/vditor/blob/master/LICENSE)。 |
| [CodeMirror 6](https://codemirror.net/examples/decoration/) | 源文文档、语法树、装饰、原子范围和事务映射分离，适合实现标记显隐。 | 后续引擎候选；不是现成的 Markdown live-preview 开关。[MIT](https://github.com/codemirror/dev/blob/main/LICENSE)。 |

### 后续 CodeMirror 6 PoC 必须证明什么

推荐用 `syntaxTree` 识别真实语法范围，`Decoration.mark`／高亮保留粗斜体，`Decoration.replace` 仅隐藏非活动区的标记；不要删除 source。块 widget 或跨换行 replace 必须由 `StateField` 直接提供，不能通过依赖 viewport 的装饰回调改变垂直布局。[官方装饰机制](https://codemirror.net/examples/decoration/)、[源码约束](https://github.com/codemirror/view/blob/main/src/editorview.ts#L971)。

`atomicRanges` 约束光标命令，但不阻止程序直接设置到 token 内部；仍需保护插入、粘贴、拖放和跳转。CM6 widget 位于正文流中，不能直接代替 Pretext 的任意矩形绕排。配置切换使用 `Compartment`，源文锚点通过 `ChangeDesc.mapPos`／`RangeSet.map` 更新；多窗口必须转发文档修改，并明确撤销归属。[原子范围边界](https://github.com/codemirror/view/blob/main/src/editorview.ts#L1000)、[配置示例](https://codemirror.net/examples/config/)、[多视图示例](https://codemirror.net/examples/split/)。

解析树可能尚不完整；未解析区域应能显示原文。CM6 坐标使用 UTF-16，默认会统一换行输出，固定换行风格需配置 `lineSeparator`；混合换行保真要单独证明。移动选区应复用引擎的字素簇与 bidi 逻辑，不用 `offset ± 1` 代替字符移动。中文 IME、标记临近 widget 的组合输入和拖选期间排版跳动均须实际验证。[语法树边界](https://github.com/codemirror/language/blob/main/src/language.ts#L182)、[换行设置](https://github.com/codemirror/state/blob/main/src/state.ts#L256)、[bidi 示例](https://codemirror.net/examples/bidi/)。

## 验收清单

命令行检查和真实桌面交互分开报告；勾选需有本轮证据，文档本身不表示已通过。

### AI 执行的命令行检查

- [x] `npm run typecheck`、完整前端 1127 项测试及 `npm run build:web` 通过（2026-10-20，含最后的空行原生选区修复，无跳过项）。
- [x] 四种显隐范围、选区附加显隐、默认值与无效设置回退有覆盖；显隐和更换设置不触发内容保存。
- [x] 代码块源码显示、围栏补全、连续空格、光标跟随及三个新偏好有回归覆盖；本次完整前端 1171 项通过，最后补充视口外代码窗格后 19 项专项及类型检查、Web 构建再次通过（2026-10-20，无跳过）。
- [ ] 嵌套粗斜体、转义、代码、不完整标记、末尾空行、CRLF、中文及 emoji 的源文范围正确；只改变目标选区，外围原文不变。
- [ ] 图片／表格完整属性、稳定名称及坐标在复制、剪切、删除、插入、撤销和外部内容更新后保持正确；没有半截对象。
- [ ] Markdown／纯文字复制差异明确，格式快捷键尊重开关、只读状态及 composition；所有新增程序文案来自文本表。

### 用户执行的 Tauri／WebView 验收

- [ ] 当前逻辑行显示真实标记且粗斜体仍生效；软换行、跨行拖选、反向选区、Home/End、上下键与 Shift 扩选无错位或明显跳动。
- [ ] 中文输入法连续输入、候选切换、取消、回车确认及删除，在普通文字、嵌套格式和对象两侧均无重复、丢字或选区跳转。
- [ ] 图片／表格的自由绕排、拖动、缩放、图层、单元格编辑和正文滚动保持原有行为；显隐不改变对象位置与尺寸。
- [ ] 两个卡片窗口交替编辑、撤销／重做及设置切换，不互相移动选区、不覆盖新正文、不因显隐产生协作记录。
- [ ] 实际系统剪贴板、拼写检查、缩放、明暗主题和长正文滚动正常；保存后重新打开原文一致。
- [ ] 普通文字、代码块尾部空行和内部滚动的代码框中，键入、回车、退格后光标均可见；连续空格与自由绕排在真实字体下表现一致，切走窗口后不发生延迟跳动。

需要操作电脑的验收由用户执行；本项目禁止 AI 为测试主动启动 GUI。未实测项在交付中保留“待用户验证”，不以 DOM 测试替代真实 IME／WebView 结论。
