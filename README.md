# NovlinaPDF v1.0

日文 PDF 文字层提取与 EPUB 转换工具。

**[打开网页版](https://amster-ilvil.github.io/NovlinaPDF/)**

选择 PDF 后，在文件框下方点击 **处理整卷**。可先标记封面或插图，再对照原页与提取正文。窄屏可用文件框下的「原页 / 正文 / 参数 / 导出」直接跳转。

支持竖排文字、段落整理、章节识别、前后书过滤、封面及插图保留，导出 TXT、按话 UTF-8 TXT ZIP、EPUB、JSON。已识别的 PDFNovels 封面自动标记（可手动修改）；跨页前后记在页码、标题和边界证据成立时整体过滤。重复合并话包只提示页码范围，保留原文供复核；不同版本的 PDF 不会自动合并。

全程在浏览器本地处理，不上传 PDF，无需 API Key。仅支持带文字层的 PDF，不支持扫描件 OCR。

许可证：[AGPL-3.0-or-later](LICENSE) · [MuPDF.js](https://github.com/ArtifexSoftware/mupdf)

构建说明：2026-12-09 的网页构建仅修正 MuPDF.js 1.26.4 文字遍历回调的 Unicode 码点处理，使 𠮷 等扩展汉字不被截断；MuPDF WASM 二进制未修改。修正和上游版本校验见 [build.mjs](build.mjs)。
