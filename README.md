# FileBuddy

FileBuddy 是一个 Windows 本地文档索引和版本组管理器。它把散落在深层文件夹里的文档整理成可搜索、可分类、可打开的本地索引；文件仍留在原来的磁盘位置，FileBuddy 不会移动、复制、重命名或修改源文件。

## 截图

以下截图均使用演示数据生成，不包含真实文档路径。

![标准视图](docs/screenshots/classic-view.png)

![卡通书柜视图](docs/screenshots/bookshelf-view.png)

![便签与涂鸦](docs/screenshots/sticky-notes.png)

## 核心场景

**深层文件夹文档入口**

把常用但路径很深的文档加入 FileBuddy，之后通过分类、搜索和状态过滤快速找到，并直接打开或定位到所在文件夹。

**同一主题的多版本归集**

像 `智能家居方案 V1.docx`、`智能家居方案 V2.docx`、`智能家居方案 终版.docx` 这样的文件，可以放进同一个版本组，在一个卡片里看到全部版本。版本组是逻辑归集，不是单个文件的编辑历史，也不会解析文档内容。

**版本元数据对比**

选择两个文档后，可以对比版本标识、修改时间、文件大小、扩展名、所在目录等元数据，并一键并排打开两个文件。

**分类和层级**

支持自定义分类、父子层级、颜色和备注。标准视图提供紧凑的列表工作台，卡通书柜视图把一级分类展示为书柜里的框子，点击后进入该分类的文档列表。

**待办和便签**

支持提醒、按星期多选的重复提醒，以及可拖动的陪伴机器人提醒。便签支持文字、置顶、颜色和涂鸦，适合记录问题、随笔和随手示意。

**首次启动引导**

第一次打开时可以选择添加真实文件、导入文件夹或创建演示数据。演示数据使用通用示例文件，只保存在 FileBuddy 的用户数据目录；即使用户跳过引导，空列表也提供常用入口，不会出现无操作的空白界面。

## 当前功能

- 手工添加文件、文件夹批量导入、拖拽导入
- 首次启动引导和可选演示数据
- 自定义分类和父子层级
- 文档搜索、状态筛选、排序、缺失文件检查
- 打开文件、打开所在文件夹、复制真实路径、重新绑定路径
- 导出 JSON/CSV 索引，查看自动备份并恢复备份
- 按文件名建议版本组，支持手工创建、编辑和删除
- 两个文档之间的版本元数据对比
- 文档、分类和版本组关联的待办提醒
- 按星期多选的重复提醒
- 护眼浅色/深色主题
- 标准视图和卡通书柜视图，可随时切换
- 便签、涂鸦和陪伴机器人提醒
- WPS 最近文件只读解析 POC

## 当前限制

- 仅支持 Windows
- 仅管理本地磁盘文件；WPS 云文档、网络共享和临时缓存路径不在 V1 范围内
- WPS 候选导入尚未接入应用；`npm run poc:wps` 只做只读解析，不写数据库
- 版本组只做索引归集和元数据对比，不做文档内容差异解析
- 当前是从源码运行，尚未提供安装包

## 安装和运行

当前版本从源码运行。需要：

- Windows 10 或 Windows 11
- Node.js 22 或更新版本
- npm

克隆仓库后执行：

```powershell
git clone https://github.com/xielin001/FileBuddy.git
cd FileBuddy
npm install
npm start
```

如果在国内网络环境下安装 Electron 二进制失败，可以使用镜像：

```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
node node_modules\electron\install.js
```

运行测试：

```powershell
npm test
```

生成一套不含真实数据的演示索引：

```powershell
node tools\seed-demo-data.js
```

演示数据会写入 `runtime-output\demo-data`，不会影响 FileBuddy 的正式数据库。

运行 10,000 条搜索性能基准：

```powershell
npm run bench:search
```

运行 WPS 最近文件只读解析 POC：

```powershell
npm run poc:wps
```

## 数据存储位置

FileBuddy 的正式数据保存在本机：

| 数据 | 位置 |
| --- | --- |
| 主数据库 | `%LOCALAPPDATA%\DocHistory\DocHistory.db` |
| 数据库备份 | `%LOCALAPPDATA%\DocHistory\DocHistory.db.bak.01` 到 `DocHistory.db.bak.07` |
| 恢复前自动保留的当前数据库快照 | `%LOCALAPPDATA%\DocHistory\DocHistory.db.pre-restore` |
| Electron 用户数据、窗口状态和本地存储 | `%APPDATA%\dochistory` |
| 可选演示文档 | `%LOCALAPPDATA%\DocHistory\Demo Documents` |

数据库中保存的是索引和管理信息，包括真实物理路径、文件名、大小、修改时间、分类、标签、备注、版本组、提醒和便签内容。它不保存文档正文，也不是文档备份。

如果要重置 FileBuddy 的索引数据，先关闭应用，再删除 `%LOCALAPPDATA%\DocHistory\DocHistory.db` 和备份文件。删除这些文件不会删除磁盘上的源文档。

## 隐私说明

FileBuddy 的设计边界是“本地索引，不改源文件”：

- 无账号系统
- 无云同步
- 当前应用代码没有遥测上报或网络上传接口
- 当前版本不读取 WPS 配置、最近文件列表或历史数据库
- 分类、提醒、便签和文档索引都保存在本机
- 演示数据只有在你点击“创建演示数据”后才会生成，并且写入 FileBuddy 自己的用户数据目录
- 打开或定位文件时会调用 Windows 默认程序；操作系统或 WPS 仍可能按自身机制记录最近使用文件
- 源文档不会被移动、复制、重命名或修改

由于数据库包含完整物理路径、备注、提醒和便签内容，如果这些信息涉及敏感内容，请像对待本地敏感数据一样保护 `%LOCALAPPDATA%\DocHistory` 目录。

## 支持格式

`doc`、`docx`、`xls`、`xlsx`、`ppt`、`pptx`、`pdf`、`txt`、`md`、`csv`

导入 `.lnk` 快捷方式时，FileBuddy 会解析并保存目标本地文件的真实路径。

## 开发和调试

带远程调试端口启动：

```powershell
npm start -- --remote-debugging-port=9222
```

查看窗口状态：

```powershell
node tools\cdp-smoke.js inspect
```

截图输出到 `runtime-output`，该目录已被忽略，不属于应用数据。

## Roadmap

- WPS 候选导入和待确认区
- Windows 安装包和自动更新方案
- 更智能的版本组识别
- 文档内容预览与差异辅助

## 许可证

本项目采用 [MIT License](LICENSE)。

## 贡献和安全

参与开发请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请先阅读 [SECURITY.md](SECURITY.md)。
