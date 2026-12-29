# 贡献指南

感谢你关注 FileBuddy。

## 开发环境

- Windows 10 或 Windows 11
- Node.js 22+
- npm

```powershell
npm install
npm start
npm test
npm run bench:search
```

## 开发约定

- FileBuddy V1 的边界是“本地索引，不改源文件”。新功能不要默认移动、复制、重命名或修改用户文档。
- 涉及文件路径的功能必须优先处理本地磁盘路径，网络共享、云缓存和临时文件需要显式排除。
- 存储层或主进程 IPC 的改动需要补测试。
- 搜索和列表相关改动需要运行 `npm run bench:search`。
- UI 改动需要手动验证标准视图和书柜视图，并截图确认布局。

## 提交内容

保持变更聚焦，不要把格式化、重构和功能修改混在一个提交里。提交前运行：

```powershell
npm test
npm run bench:search
```
