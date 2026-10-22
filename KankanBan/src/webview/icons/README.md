# 界面图标库

静态界面图标统一从 `Icon.tsx` 选取，图形只在 `glyphs.tsx` 定义。无需图标字体或外部运行时依赖。涂鸦笔迹、Git 提交关系图等动态内容继续按数据绘制，不属于图标。

```tsx
import {Icon, DisclosureIcon, type IconName} from './icons/Icon.tsx';

<button aria-label={uiText('images.insert')}>
  <Icon name="image" />
</button>

<button className="disclosure-button" aria-expanded={expanded}
  aria-label={uiText(expanded ? 'markdown.collapseCode' : 'markdown.expandCode')}>
  <DisclosureIcon expanded={expanded} />
</button>
```

图标默认为 16px、1.5 单位描边，颜色来自按钮的 `currentColor`；大小可通过 `size` 或布局 CSS 调整。SVG 固定 `aria-hidden`、不获取焦点、不接收鼠标命中；功能名称、悬浮说明和事件留在按钮上，文字来自多语言表。按键命中范围和图形大小分别设置，不因图标变小而缩小按钮。

展开／折叠必须使用 `DisclosureIcon`，不要自行选择或反转箭头：展开时显示向上折角（收起），折叠时显示向下折角（展开）。按钮使用 `disclosure-button`，在普通、悬浮和按下状态均无背景、边框及阴影，键盘焦点仍有轮廓。折叠的图片、表格保留其短名称，前方显示展开折角。

## 可选名称

| 类别 | 名称 |
| --- | --- |
| 展开与折叠 | `chevronUp`、`chevronDown`；业务代码用 `DisclosureIcon` |
| 通用操作 | `undo`、`add`、`trash`、`close`、`minimize`、`refresh`、`more`、`check`、`arrowLeft`、`chevronRight` |
| 窗口与入口 | `pin`、`pinOff`、`share`、`import`、`eye`、`search`、`layoutCards` |
| 正文与绘图 | `source`、`text`、`image`、`table`、`pencil`、`eraser` |
| 图片／表格排版 | `layoutInline`、`layoutFloat`、`layoutOverlay`、`layoutUnderlay`、`layerUp`、`layerDown` |
| 表格结构 | `mergeCells`、`splitCells`、`addRow`、`addColumn` |
| Git | `gitRepo`、`gitBranch`、`gitSync`、`gitGraph`、`file`、`compare` |
| 扫雷 | `flag`（插旗）、`mine`（地雷） |

`IconName` 从注册表键自动推导，名称错误会在类型检查时报错。`AddIcon` 和 `GitIcon` 为现有调用保留的兼容入口，绘制仍委托给本库。原有字符操作图标也已迁入，包括关闭、置顶、分享、新建、搜索、返回和确认。文字截断的省略号、路径分隔符与正文标点仍是文字，不改用户内容或绘图数据。

## 菜单栏与工具栏

共用几何样式位于 `../toolbar-capsules.css`。一组横向命令使用 `toolbar-capsule`，单个命令入口使用 `toolbar-button`；不要为每个工具重新定义圆角和按钮居中方式。通用胶囊规则不覆盖按钮的文字、图标、底色及悬浮／选中颜色，这些继续由功能组件和主题定义。

```tsx
<div className="toolbar-capsule">
  <button aria-label={uiText('images.insert')}><Icon name="image" /></button>
  <button aria-label={uiText('tables.create')}><Icon name="table" /></button>
</div>
```

胶囊与独立工具按钮的圆角使用 `var(--card-radius,10px)`，随设置中的卡片圆角同步调整（包含 0 圆角）；只统一形状、间距与对齐，保留新建、删除等操作自己的语义颜色。窗口控制、源码切换、插入、绘图、菜单／分享、同步及图片／表格每行工具沿用该外观。Git 保留两行上下文文字与文件列表结构，工具入口采用同款圆头。弹出菜单的操作行也使用圆头，但弹出容器保留内容空间。展开／折叠按钮仍没有自己的底板；拖动抓手、尺寸调节块与笔迹不是菜单图标，不改成胶囊。

## 新增图标

先查现有名称，只有确实缺少含义时才在 `glyphs.tsx` 添加一项，并更新本目录清单。默认采用 24×24 坐标、无填充、1.5 描边；移入旧图形时可以保留原 viewBox，避免变形。使用主题变量，不写固定颜色，不带按钮底板。不要在业务组件中复制 SVG 路径、用 Unicode 字符代替新图标，或为同一动作新增另一份图形。
