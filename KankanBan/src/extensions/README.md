# 扩展接入（接口 v3）

KKB 当前提供随应用编译的扩展。新扩展只添加自己的目录，并在 `catalog.ts` 登记；需要原生能力时，再在 Rust 扩展清单登记。不提供动态下载执行、插件市场、跨扩展依赖或沙箱。可信内置代码仍需遵守核心边界，能力声明不是任意代码的安全隔离。

## 现有实现与接入点

- `api.ts`：类型、`defineExtension`、接口版本和多语言入口。
- `ui.tsx`：公共图标、展开箭头、消息组件、交互区域 `ExtensionSurface`。
- `catalog.ts`：唯一 TypeScript 扩展清单。
- `git/`、`minesweeper/`：各自的服务、界面、样式、文本表与教学。Git 原生代码在 `src-tauri/src/extensions/git/`。
- `contracts.ts`：完整接口；`registry.ts`：统一生命周期。
- 宿主的 `webview/extension-context.ts`、`ExtensionWindow.tsx`：数据/任务/窗口适配，扩展不修改它们。

新增 `src/extensions/example/definition.ts`，仿照扫雷，导出一个定义：

```ts
import texts from './zh-CN.json' with {type:'json'};
import {defineExtension,EXTENSION_API_VERSION} from '../api.ts';
import {ExampleService} from './service.ts';
import {tutorial} from './tutorial.ts';

export const exampleExtension=defineExtension({
  manifest:{
    id:'example',version:'0.1.0',apiVersion:EXTENSION_API_VERSION,
    nameKey:'extension/example.title',descriptionKey:'extension/example.description',
    capabilities:['cards:read','cards:write'],tutorial
  },
  createService:()=>new ExampleService(),
  loadView:()=>import('./Panel.tsx').then(module=>({default:module.Panel})),
  defaultConfig:()=>({}),stateVersion:1,
  initialSize:{width:640,height:600}
},{namespace:'extension/example',messages:texts});
```

然后在 `catalog.ts` 导入并加入 `BUILTIN_EXTENSIONS`。管理器入口、窗口外壳、教学 D 面、服务创建都由同一个定义提供；不再添加 ID 判断或第二张界面登记表。界面懒加载，核心/MCP 不执行 React 界面代码。

名称等键使用 `extension/<id>.<entry>`，文本放在本扩展的 `zh-CN.json`，通过统一 `uiText` 读取，不修改核心文本表。所有用户文案（包括错误和教学）同样必须入表。独立导入服务的测试需要先加载本扩展文本入口，参考两套内置实现的 `text.ts`。

## 界面使用宿主上下文

界面仅接收 `{context}: ExtensionViewProps`，不接收控制器、原始 `Request`、文件系统或原生 IPC。

```tsx
import {useSyncExternalStore} from 'react';
import type {ExtensionViewProps} from '../api.ts';
import {uiText} from '../api.ts';
import {ExtensionSurface} from '../ui.tsx';

export function Panel({context}:ExtensionViewProps){
  const snapshot=useSyncExternalStore(
    context.subscribe,context.getSnapshot,context.getSnapshot
  );
  return <ExtensionSurface>
    <button onClick={()=>void context.invoke('refresh')}>
      {uiText('extension/example.refresh')}
    </button>
  </ExtensionSurface>;
}
```

| 上下文接口 | 约定 |
| --- | --- |
| `getSnapshot()` / `subscribe()` | 读取安装、启用状态、设置、持久数据和服务状态；快照与核心隔离。同扩展多个窗口共享数据，窗口关闭自动解除订阅 |
| `invoke<T>(method,args?)` | 等待并返回业务结果；原生任务 ID、完成查询与错误处理留在宿主。只在主动执行任务期间查询完成，不轮询刷新仓库 |
| `configure(config)` | 保存用户设置，不用于存棋局等业务数据 |
| `saveState({version,value})` | 通过唯一写入者保存 JSON 数据；受版本检查及 2 MiB 限制。服务实现 `serialize()` 时，同时实现 `restore()` 才能从界面替换状态 |
| `notify({id,text,kind,...})` | 当前窗口的统一消息；同 ID 连续更新，错误常驻，其余遵循全局规则 |
| `cards.read/list/create/edit/move/delete/layout` | 读取副本、分页范围上限 200；写操作经过核心事务、保存、撤销和协作记录。`edit` 可传 `before` 检查并发修改 |
| `openCard(id)` / `close()` | 每次展开新卡片窗口；关闭当前窗口仍走公共收尾流程 |
| `canChooseDirectory` / `chooseDirectory()` | 公共原生文件夹选择器；无桌面支持时明确拒绝 |
| `onBeforeClose(flush)` | 保存当前窗口尚未提交的输入；失败会阻止原有关闭/切换流程 |
| `onDispose(cleanup)` | 释放窗口级监听、计时器等资源；返回函数可提前执行清理 |

声明 `cards:read` 才能读取/展开卡片，声明 `cards:write` 才能修改。写权限在权威写入端再次检查，不仅靠按钮隐藏。图片、表格、涂鸦的细粒度宿主接口暂未开放；不要为此绕过核心读写存档。

`ExtensionSurface` 标记的区域由扩展处理交互，右键不会被窗口拖动抢走，并隔离 Ctrl+Z/Y，避免误撤销树结构；输入框仍保留原生撤销。仅需键盘隔离时传 `interactive={false}`。其它区域继续沿用卡片窗口拖动、吸附、窗口链、置顶和缩放规则。

图标复用 `ui.tsx` 导出的图标库，横向功能组使用 `toolbar-capsule` / `toolbar-button`；字体、颜色和圆角读取主题变量。不要自造窗口、消息系统或硬编码字体。

## 服务、保存与生命周期

服务实现 `initialize(config,state?)`、`enable`、`disable`、`configure`、`invoke`、`status`、`dispose`。配置和状态都是独立的数据；`serialize()` 只返回业务状态，不返回配置或上次任务的大型结果。宿主统一保存到工作区 `.kkb/view-state.json` 的 `extensions[id]`：

```json
{"installed":true,"enabled":true,"config":{},"state":{"version":1,"value":{}}}
```

这属于扩展私有数据，不进入卡片协作摘要。实际修改卡片必须走 `cards` 接口，仍有署名、时间、撤销和协作记录。服务自己的监听/计时器必须在 `disable`/`dispose` 收尾；窗口级资源使用上下文清理接口。

关闭窗口不停止服务；停用/卸载会关闭相关窗口并释放服务，默认保留配置与数据，重新安装可恢复。切换工作区前会完成输入收尾、检查后台任务并销毁服务。关闭一个任务发起窗口只停止它的等待，不取消已经执行的原生操作，后台结果仍由核心处理。

有旧格式时在本扩展定义中提供 `restorePreference(preference)`，无须给核心添加业务迁移分支。扫雷示范了旧 `config.game` 向 `state.value.game` 的迁移，修改设置不会重开棋局。未来未知状态版本会拒绝加载，避免静默丢数据。

## 原生服务与操作摘要

原生扩展使用 `native:true` 和公共 `DesktopExtensionService`。在 `src-tauri/src/extensions/<id>/` 实现业务，在 `extensions/mod.rs` 添加模块及 `PROVIDERS` 条目：

- `configure(value,workspace)`：校验并返回自己的 JSON 配置；不再强制要求仓库路径。
- `execute(config,method,args)`：后台业务执行。
- `status(config)`：公开的小型状态。
- `texts`：与前端共享的本扩展 JSON 文本表。

统一调度器负责主窗口权限、FIFO 队列、任务上限、异常捕获、结果通知和缓存。不要在调度器中加入扩展 ID 或方法名判断。独立 MCP 程序只复用 `i18n_core.rs`，不依赖桌面原生扩展模块。

需要协作摘要的扩展可提供 `operation(method,args,status)`。查询返回 `undefined`，写操作只返回必要摘要字段；宿主在任务完成后记录实际结果。Git 的读写方法和参数筛选已放回自己的定义，扫雷每一步不进入 AI 操作记录。

## 教学与验证

每个定义必须带一份连接完整的 `tutorial: {root,cards}`。入口是 `role:'level',parent:null`，正文使用本扩展文本键。宿主自动挂载到教程 D 面，停用不会删除用户已练习的副本。结构按完整任务组织，并列内容用目录，不为小操作造长递归链。

`test/fixtures/counter-extension.ts` 是第三扩展验收样例，仅供测试、不进入产品清单。测试覆盖单次登记、服务恢复、管理器展示、多窗口、权限、核心事务、关闭清理和后台等待。修改公共接入层后运行：

```powershell
npm run typecheck
node --import ./test/tsx-hooks.mjs --test test/extension-sdk.test.ts test/extension-context-ui.test.ts test/extensions.test.ts test/git-panel.test.ts test/minesweeper*.test.ts
npm test -- --test-concurrency=4
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo test --manifest-path src-mcp/Cargo.toml
npm run build:mcp
npm run build:web
```

桌面实机操作交给用户验证，不由测试脚本启动 GUI。新增未被宿主支持的系统能力仍需显式扩充核心接口；“只写扩展和登记”适用于使用现有接口的扩展，不是任意第三方脚本执行承诺。
