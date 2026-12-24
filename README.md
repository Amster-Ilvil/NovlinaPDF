# NovlinaPDF

简体中文 · [日本語](README.ja.md) · [English](README.en.md)

**[打开网页版](https://amster-ilvil.github.io/NovlinaPDF/)**

在浏览器里整理日文 PDF 的文字层，支持竖排和横排。

1. 打开 PDF，即可查看总页数。用「页面管理」浏览缩略图、跳页、放大，也可以标记封面、插图和跳过页。
2. 处理整卷，核对原页、正文和章节。可调整参数后重跑。
3. 导出 EPUB、TXT、单话 TXT ZIP、原始物理列 TXT 或 JSON。

「EPUB 漏段回填」是独立工具：手动选择同书的中日对照 EPUB、中文重译 EPUB 与缺口清单，预览并勾选已确认的普通漏段，另存 EPUB/TXT。目录无法核对时不处理；不覆盖原稿，不上传或保存书稿到浏览器存储。

「JSON 翻译回填」比较旧版与新版证据 JSON。只有来源身份唯一且原文完全一致的段落才会自动匹配；重复 ID、原文变化、拆合歧义和旧版 JSON 的序号匹配需人工确认。新版已有译文默认保留，支持单段/批量应用、撤销/重做、导出 JSON 与验收报告，以及原文后紧跟译文的双语 TXT/EPUB。证据 JSON 不含页面图像，因此该 EPUB 只包含文字；需要封面或插图时，请从原 PDF 工作台重新导出。

默认简体中文，可切换日本語和 English。PDF 在本机处理，不上传、不修改原件。扫描件可浏览，但没有文字层的页面不能提取正文；本工具不做 OCR。

本地构建：`npm ci`、`npm run build`，静态输出位于 `dist/`。
[AGPL-3.0-or-later](LICENSE) · [MuPDF.js](https://github.com/ArtifexSoftware/mupdf)
