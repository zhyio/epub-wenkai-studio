# 霞鹜排印所 · EPUB WenKai Studio

一个完全在浏览器本地运行的 EPUB 字体替换工具。上传电子书后，应用会嵌入霞鹜文楷、覆盖正文样式、重新封装，并在开放下载前重新读取成品进行完整性校验。

## 功能

- EPUB 文件不会上传到服务器，转换在 Web Worker 中完成
- 从霞鹜文楷官方仓库的 `v1.511` 固定标签按需获取并嵌入完整 `LXGWWenKai-Regular.ttf`
- 为所有 XHTML 内容文档注入强制字体样式
- 保留原书资源并创建新的书籍 UUID，避免覆盖原版
- 兼容 EPUB 2 与 EPUB 3 的字体清单声明
- 写入 Apple Books `specified-fonts` 显示选项
- 生成时确保 `mimetype` 是 ZIP 首项且不压缩
- 下载前复检 OPF manifest、spine、内容样式和字体 SHA-256
- 支持拖放、实时进度、响应式布局与减少动态效果偏好

## 本地开发

```bash
npm install
npm run dev
```

运行测试与生产构建：

```bash
npm run check
```

## 工作原理

1. 读取 `META-INF/container.xml` 并定位 OPF。
2. 校验 manifest 资源与 spine 阅读顺序。
3. 将霞鹜文楷、OFL 许可证及覆盖样式加入电子书。
4. 向每个 XHTML 的 `head` 注入样式链接。
5. 重新生成符合 EPUB ZIP 约束的文件。
6. 再次打开成品，核对资源、链接和字体哈希后才提供下载。

在 Apple Books 中导入成品后，请在字体设置里选择“原始”，以使用书内嵌的霞鹜文楷。

## 隐私与限制

- 所有处理均在当前浏览器页面中完成；应用没有上传接口。
- 转换时会从 `raw.githubusercontent.com/lxgw/LxgwWenKai/v1.511` 获取字体，电子书数据不会随该请求发送。
- DRM 加密 EPUB 无法处理。
- 超大电子书会占用较多浏览器内存。
- 原有嵌入字体资源会保留，但显示样式会被霞鹜文楷覆盖，以降低破坏特殊排版的风险。

## 许可证

应用代码采用 [MIT License](LICENSE)。霞鹜文楷字体遵循 [SIL Open Font License 1.1](public/fonts/OFL.txt)。
