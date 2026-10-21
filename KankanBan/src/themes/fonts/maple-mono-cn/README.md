# Maple Mono CN

此目录保存默认主题使用的 Maple Mono CN v7.9 的 Regular（400）和 Bold（700），由主题 CSS 决定是否使用。首次启动时随 font.css、OFL.txt 放入应用主题目录 fonts/maple-mono-cn/；前端不再直接导入字体。两份文件保留官方字体的全部字符，不依赖用户安装字体，也不从 CDN 动态加载。

- 官方仓库：https://github.com/subframe7536/maple-font
- 固定版本：https://github.com/subframe7536/maple-font/releases/tag/v7.9
- 原始字体包：https://github.com/subframe7536/maple-font/releases/download/v7.9/MapleMono-CN.zip
- 官方资产与哈希：https://github.com/subframe7536/maple-font/releases/expanded_assets/v7.9
- 原始包 SHA256：`cb1e79b2c23dff772ae351784ef2b84454a61b3920e9b20bd5db4bf207e4472d`
- 字体族名：`Maple Mono CN`。
- 许可：SIL Open Font License 1.1，原文见 [OFL.txt](OFL.txt)。字体版权属于 The Maple Mono Project Authors。本软件随字体一并提供版权及许可文本。

WOFF2 由原包中的 `MapleMono-CN-Regular.ttf`、`MapleMono-CN-Bold.ttf` 转换而来，仅压缩格式，不修改名称、字重或字符集合。官方单独提供的 `MapleMono-Woff2.zip` 是不含中文字库的基础版，不能替代此处的 CN 版本。

## 已生成文件

| 文件 | 字重 | 字节数 | SHA256 |
| --- | --- | ---: | --- |
| MapleMono-CN-Regular.woff2 | 400 | 5,429,760 | `259bfeebf3f79707ee91c06f675fc4dfa6f9d0766d2834c52ea18afe0816dff7` |
| MapleMono-CN-Bold.woff2 | 700 | 5,543,488 | `774a1cfe8959aeceacefda9f754f5cf9504ffed99425521502e7fc36949a7024` |

合计 10,973,248 字节（约 10.47 MiB）。两份字体各有 22,731 项 Unicode 映射和 23,275 个字形；`中文`、`表格`、`涂鸦`、`預製體`、`图像`及日文代表字均在字库中。字体的 UPM 为 1000，`中` 的前进宽度为 1200，`M`、`0` 为 600，保持中英文 2:1 字宽。

源 TTF SHA256：

- Regular：`e6338c3dca9a3bed3fb81f43c8bb8feca3b6ad54829f5a3229527d030a321dbd`
- Bold：`99254c34b3fe3214fd4b5d39ceb7bdf9f2be5d4f99efc75bf3a9705f8f8b318e`

## 重新生成

在仓库根目录执行。下载包及临时依赖位于 Git 已忽略的 `artifacts/`，不修改系统字体或全局 Python 环境。

```powershell
New-Item -ItemType Directory -Force -Path artifacts/maple-font-v7.9 | Out-Null
Invoke-WebRequest -Uri 'https://github.com/subframe7536/maple-font/releases/download/v7.9/MapleMono-CN.zip' -OutFile artifacts/maple-font-v7.9/MapleMono-CN.zip
python -m pip install --target artifacts/maple-font-v7.9/python-packages 'fonttools[woff]==4.61.1' 'brotli==1.2.0'
$env:PYTHONPATH = (Resolve-Path artifacts/maple-font-v7.9/python-packages).Path
python KankanBan/src/themes/fonts/maple-mono-cn/convert.py artifacts/maple-font-v7.9/MapleMono-CN.zip
```

`convert.py` 先核对原包 SHA256，再在转换前后比较完整 Unicode 映射、字形顺序、名称记录和字重，并检查简繁中文及日文代表字。输出包含源 TTF 与成品 WOFF2 的大小、SHA256 和校验统计。没有裁剪字体，也没有修改字形。
