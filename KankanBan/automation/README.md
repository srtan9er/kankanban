# Windows 安装版桌面测试

本工具通过 Win32 `SendInput` 移动真实鼠标、按键和输入文字；WebView2 的 Playwright/CDP 连接只用于定位、读取状态和收集截图。适用于安装后的 KankanBan，不要求以 Vite 开发模式启动。测试场景不调用隐藏的卡片修改命令，也不用 DOM `click()` 代替操作。

## 开始

需要 Windows 10/11、Node.js 22.6 以上、Windows PowerShell，以及包含隔离入口的候选安装版。已发布的 v0.0.0.2 不包含该入口，工具会在启动前拒绝它。无需下载 Playwright 浏览器或另外配置 EdgeDriver。

在 `KankanBan` 目录执行：

```powershell
npm ci
# 先检查程序是否具备测试能力；这一步不启动应用、不操作鼠标。
npm run test:desktop -- --app "$env:LOCALAPPDATA\KankanBan\KankanBan.exe" --doctor
# 路径请以自己的实际安装位置为准。
npm run test:desktop -- --app "$env:LOCALAPPDATA\KankanBan\KankanBan.exe"
```

也可单独运行：`--scenario multiwindow`、`snap`、`chain` 或 `workspace`。默认串行运行全部场景；不并行抢占鼠标。

由用户本人在解锁的交互式桌面运行。运行期间请停止使用键盘、鼠标，不切换其他应用；应用与终端使用相同权限级别。按住 **F12** 可在下一次输入检查时中止，或在终端按 **Ctrl+C**。焦点离开测试应用时，桥接拒绝继续输入；结束时释放按下的键和鼠标。工具不会操作其他进程的窗口。

## 第一版覆盖

| 场景 | 实际操作与断言 |
| --- | --- |
| 多窗口 | 在管理器中两次双击同一卡片，核对不同 HWND；点击标题，Ctrl+A 输入中英文，右键退出；核对两个窗口和存档一致 |
| 吸附 | 将两张普通卡折叠后，用真实右键拖动将左上角贴到前一窗口下沿；同时核对屏幕坐标和保存的窗口链 |
| 窗口链 | 建立三节链，拖链头核对整链跟随；拖中间窗口核对前窗不动、后段跟随；等待各窗收敛贴合，记录拖动期间的实际坐标 |
| 工作区 | 通过管理器最近工作区菜单切到第二个隔离工作区，再切回；核对当前路径及两边树结构未被串改 |

初始数据由正式核心存储接口生成；最近工作区菜单历史在测试前准备一次，初始窗口位置通过 Win32 安排。报告将这些标为 fixture；它们不算交互测试结果。吸附和链跟随的实际移动仍完全通过鼠标触发。

条件断言按状态等待并设置超时，不以“睡够几秒”冒充成功。拖动轨迹含渐进加速、减速和逐步移动；Unicode 输入用于检查中文内容传递，不等于输入法组合输入测试。坐标按各原生窗口 DPI 换算。

这版先检查折叠普通卡组成的三节链和单屏基础路径。展开长链、多屏越界、置顶、扩展窗口入链、安装升级、系统选文件夹对话框、剪贴板、IME、实际视觉手感仍需要后续用例及人工验收。报告中的位移采样可辅助分析跟随，不能直接证明体验“丝滑”。

## 数据隔离

每次运行在仓库根目录的 `artifacts/desktop-tests/run-*` 下新建独立 profile、应用数据、WebView2 数据和两个工作区。该目录被 Git 忽略。隔离模式只允许选择 profile 内的工作区；不会读取或切换日常应用的工作区路径配置。主题也写到独立应用数据目录。

`KKB_AUTOMATION_PROFILE` 仅传给本次启动的子进程，Rust 在初始化前验证绝对路径和标记文件。只读 `automation_window_info` 握手核对 profile、进程和窗口身份；日常启动时该命令拒绝访问。CDP 仅为此进程开启本机调试端口，不写入系统环境或正常启动配置。运行期间该端口具备调试权限，请只在可信的本地桌面会话使用。

不支持 `--attach` 或指定现有 `--workspace`。不会为了兼容旧安装包而临时改写用户配置。结束先点击测试应用的关闭按钮；失败时只终止此次启动的子进程，不按进程名批量结束应用。测试目录保留，便于检查失败现场。

## 报告与故障定位

控制台会打印报告目录，其中包括：

- `report.json`：程序路径和 SHA-256、时间、每项结果、未执行项、输入步骤、原生窗口坐标采样、页面错误和清理结果。
- 各场景、各窗口的 PNG 截图；截图失败记录在 `artifactErrors`。
- `trace.zip`：CDP 支持时保存 DOM 快照和截图；不支持或保存失败会明确记录 `traceError`。原生输入轨迹以 JSON 报告为准。
- `profile/`：本次隔离数据，可在应用退出后检查文件。删除报告目录前先确认不再需要复现现场。

查看 trace：`node node_modules/playwright-core/cli.js show-trace "报告目录/trace.zip" --host 127.0.0.1 --port 0`。该命令提供本地查看页面，由用户在浏览器查看。

失败立即停止后续场景，后续项标为 `not-run`，退出码为 1；全部场景成功为 0；Ctrl+C 为 130。若发生 `forcedCleanup`，说明正常关闭未完成，需要结合报告检查。不要把组件测试通过或 `--doctor` 通过当成真实桌面测试通过。

## 开发检查与构建候选包

```powershell
npm run test:desktop:check
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File automation/native.ps1 -CheckOnly
cargo test --manifest-path src-tauri/Cargo.toml --locked automation::tests
npm run app:build -- --bundles nsis
```

前三项不启动 GUI：检查轨迹、DPI、隔离配置、失败判定和 C# 输入桥接编译。最后一项只构建安装包；安装及真实桌面测试由用户执行。新增测试沿用本目录 driver，业务动作使用真实输入，只读查询用于等待和断言。

当前交付状态（2026-10-20）：已安装候选包，并按用户授权尝试真实桌面测试。过程中发现工具的焦点等待、连续双击识别及输入桥接问题；已调整前两项，整体仍未通过。用户已要求暂停测试，四场景保持**未完成验收**，等待明确恢复后继续。组件检查通过不能替代这些桌面结果。
