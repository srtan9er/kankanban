# 外部主题

在设置的「主题与正文排版」中打开主题文件夹。用外部编辑器修改 CSS，再点击「重新加载」。应用不包含主题编辑器。

文件位于应用数据目录的 `themes/`，供本机各工作区复用；所选主题 ID 保存于工作区 `.kkb/view-state.json`，不修改正文、不进入协作记录、不随分享包携带。没有选定主题时使用完整的内置日夜样式，也会加载 `base.user.css`。

## 文件格式

最简单的主题就是 `my-theme.css`。也支持目录：

```text
themes/
  default-fonts.css       # 共享字体缺省配置，可外部编辑
  fonts/maple-mono-cn/    # 默认字体、font.css 和 OFL.txt
  base.user.css           # 可选，作用于所有主题
  my-theme.css
  my-theme.user.css       # 可选，仅覆盖 my-theme
  forest/
    theme.css
    theme.json            # 可选：{"name":"山林","mode":"dark"}
    theme.user.css
    fonts/body.woff2
```

单文件主题的可选描述文件为 `my-theme.json`。`mode` 可为 `light` 或 `dark`；省略则跟随应用日夜模式。无描述文件时名称取文件名。内置示例「纸间」和「纸间 · 夜色」首次使用时复制到主题目录，之后不覆盖用户修改。

加载顺序：内置完整样式 → `default-fonts.css` → 所选主题 → `base.user.css` → 当前主题的 `.user.css`。CSS 原有的选择器优先级和 `!important` 规则仍生效，后加载并不强制战胜更具体的选择器。建议用 CSS 变量作为主要入口，避免不必要的高优先级。

支持普通选择器、伪元素、媒体查询、`@font-face`、CSS 变量及本地 `@import`；导入保留媒体条件、layer 和 supports 条件。字体和图片相对路径以引用它们的 CSS 文件为基准。支持 woff/woff2/ttf/otf 和 png/jpg/gif/webp。资源打包后不会暴露文件系统任意读取入口；导入和资源必须位于主题根目录内，不加载远程 URL。CSS 文件最多 1 MiB、单资源最多 8 MiB，总加载预算 32 MiB，循环导入会报错并保留原主题。

## 从少量修改开始

```css
:root {
  --palette-card: #fff4b8;
  --md-font-size: 16px;
  --md-line-height: 1.8;
  --md-h1-color: var(--palette-accent);
}
.kkb-markdown blockquote { border-left-style: double; }
```

八个基础色仍为 `--palette-card/prefab/instance/background/text/accent/danger/handle`。边框、悬浮和选中状态自动派生；主题可以覆盖任意派生变量，也可以添加自己的颜色。八色是默认来源，不是颜色数量限制。暗色模式在 `data-theme="dark"` 下切换混合方向，主题可另外覆盖。

排版变量和合理缺省值见 `defaults.css`。包括正文与代码字体、字号、行高、段落距离、各级标题、引用、链接、表格等。颜色默认从调色盘继承，局部覆盖不要求重写整套主题。

文字上下留白默认同用 `--md-inset-y`，也可分别设置 `--md-inset-top` 与 `--md-inset-bottom`；图片、表格和涂鸦仍保留自身坐标。未单独设置的方向继续回退到 `--md-inset-y`。

## 预览与应用

「预览」临时替换当前窗口的实际样式，并提供正文样张；「结束预览」或离开设置恢复已保存的主题。「应用主题」保存选择并同步同一工作区的所有窗口。「重新加载」重读外部文件，应用状态下同步其他窗口；预览状态下仅刷新当前预览。CSS 解析或资源加载失败时保留之前的样式。

主题作用于整个 Webview，可用 `.manager-shell`、`.proto-note`、`.task-card`、`.kkb-markdown`、`.markdown-editor` 和 `.git-panel` 等组件选择器。正文块额外带 `data-md-kind`，便于同时覆盖含图片时的段落。窗口拖动、树关系、对象保存坐标及原生窗口约束不属于主题配置。

## 排版测量

`metrics.ts` 用隐藏的真实元素读取字体、字号、字重、行高、字距和段落间距。主题或字体加载完成时发出 `kkb:theme-change`，正文更新 Pretext 测量与缓存键。正常流由浏览器排版，自由图片绕排仍由 Pretext 管理行位置；不要对绕排行应用改变坐标系的 transform 或手工 absolute 定位。图片、表格和涂鸦的保存坐标不会因换主题而改写。

Typora 的 CSS 可作为移植参考，但 `#write`、CodeMirror 和菜单 DOM 不同，需要适配选择器；不是原样兼容加载。

## 字体由主题管理

应用不在业务组件中指定具体字体名称或直接加载字体文件。所有窗口的界面文字、正文、标题、源码、Git 差异与扩展配置都读取主题字体变量；未加载主题时仅使用系统通用类别兜底。

默认字体配置在应用主题目录的 `default-fonts.css`，字体资源位于同目录的 `fonts/maple-mono-cn/`，包含 Regular、Bold、`font.css` 与 OFL 许可。默认仍自带完整 Maple Mono CN，因此安装包仍需包含约 10.5 MiB 字库。文件首次创建后不覆盖用户修改，也不会写入工作区的 .kkb。

| 变量 | 作用 |
| --- | --- |
| `--kkb-ui-family` | 管理器、卡片窗口、扩展和控件的界面文字 |
| `--md-font-family` | 正文与排版编辑 |
| `--md-heading-family` | 正文标题；默认跟随正文字体 |
| `--md-mono-family` | 代码、源码编辑、Git 差异和配置文本 |
| `--kkb-mono-family` | 共享等宽字体缺省值，兼容现有主题引用 |

更改全局缺省字体就编辑 `default-fonts.css`；只改某个主题就在该主题 CSS 覆盖相应变量，其他角色保持缺省值。例如：

```css
@font-face {
  font-family: "MyMono";
  src: url("fonts/my-mono.woff2") format("woff2");
  font-weight: 400;
}
:root {
  --kkb-ui-family: "MyUI", system-ui, sans-serif;
  --md-font-family: "MyBody", sans-serif;
  --md-heading-family: "MyHeading", serif;
  --md-mono-family: "MyMono", monospace;
}
```

字体路径相对于声明它的 CSS 文件，所有文件必须留在主题根目录内。使用系统已安装字体时只填字体族名；附带字体时将文件放在主题目录并声明 `@font-face`。外部编辑后点击设置中的「重新加载」，预览、应用及其它窗口同步沿用现有主题流程。`default-fonts.css` 是公共配置，不额外显示成一个可选主题。

源码资源、转换和许可见 `src/themes/fonts/maple-mono-cn/README.md`。内置字体首次放置采用完整文件发布，不覆盖已有文件；个人主题以及个人修改过的字体不被更新替换。

## 窗口页面缩放

窗口内的 Ctrl＋滚轮统一缩放文字、行高、段落间距、内边距、按钮、图片、表格和涂鸦，范围为原页面的 60%—200%。管理器、同卡的不同展开窗口和扩展窗口分别记忆比例，沿用工作区本机 `view-state.json` 的 `windowFontScales`；正文、主题和对象的存储坐标保持原值，缩放不进入撤销或协作记录。普通滚轮仍按原行为滚动或缩放灵感台，其画布相机缩放与窗口页面缩放各自独立。

桌面采用原生 WebView 页面缩放，浏览器预览采用页面级 CSS zoom。主题按原有方式写字号、行高和布局参数，不单独乘字体比例。折叠标题栏高度、窗口最小尺寸及跨窗口命中随比例换算；普通窗口尽量保持当前外框大小，仅在放大后不足最小可操作尺寸时扩展。灵感台的窗口移动补偿同时考虑系统 DPI 与页面比例。

## LightMind

`lightmind.css` 是本机 Typora LightMind 亮色主题的 KankanBan 移植版：保留原有暖纸色、森林绿、霞鹜文楷字体栈、18px 正文和深海军蓝代码块，并适配卡片、正文、表格与编辑区。主题固定使用亮色派生规则；与其他内置示例一样，首次安装后不覆盖个人修改。

正文字体保留原主题的 LXGW WenKai（霞鹜文楷）本地回退链；等宽字体默认继承主题目录中的 Maple Mono CN，可在主题中覆盖。当前没有对应渲染器的 Typora 元素（如 Mermaid、MathJax、CodeMirror 语法高亮）不由 CSS 添加功能。
