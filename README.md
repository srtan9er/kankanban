# 看看板 · 当我和 Agent 共用一张看板

人机交互系统课程演示，共 28 页。人用鼠标和键盘操作卡片，Agent 通过 MCP 读写同一份数据。当人改了主意，软件怎样让 Agent 及时知道，又尽量少打断人？

[下载演示源码 ZIP](https://github.com/srtan9er/kankanban/archive/refs/heads/codex/hci-slides.zip) · [逐页正文与讲稿](src/slides.html) · [相关研究](相关研究.md)

## 放映

解压源码，在包含本文件的目录中使用 Node.js 和 npm 运行以下两条命令。已在 Windows 和 Node.js 24 上验证。

```sh
npm --prefix src ci --ignore-scripts
npm --prefix src run build
```

首次安装需要下载 reveal.js。构建后双击 `KankanBan.html` 即可离线放映。用方向键翻页，按 **F** 全屏、**M** 回目录、**S** 打开讲者窗口。点击应用截图可放大。

打开 `演讲稿.html` 可以通读或打印讲稿。两个 HTML 文件放在一起时，点击讲稿中的页码即可打开对应幻灯片。放映不需要安装看看板，也不会连接工作区。

## 内容

| 页码 | 主题 |
| --- | --- |
| 1–4 | 看看板简介，从桌面便签到项目看板 |
| 5–13 | 项目进度管理、协作研究与设计动机 |
| 14–25 | 卡片编辑、桌面操作、看板与 Agent 委托 |
| 26–27 | 一杯茶为什么会拦住移卡，以及如何保护人的注意力 |
| 28 | 切换到真实项目的现场演示入口 |

第 26 页的[对照脚本](src/coordination-check.mjs)使用应用控制器和独立内存工作区，复现实验还需要匹配的看看板应用源码和测试环境。第 27 页提出的 Agent 行为有待验证。
