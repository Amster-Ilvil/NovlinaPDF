# NovlinaPDF

[简体中文](README.md) · 日本語 · [English](README.en.md)

**[Web 版を開く](https://amster-ilvil.github.io/NovlinaPDF/)**

日本語 PDF のテキストレイヤーをブラウザーで整えます。縦書き・横書きに対応します。

1. PDF を開くと総ページ数が表示されます。ページ管理でサムネイル表示、移動、拡大、表紙・挿絵・除外ページの指定ができます。
2. 全ページを処理し、元ページと本文・章を確認します。設定を変えて再処理できます。
3. EPUB、TXT、各話 TXT の ZIP、レイアウトに沿った生テキスト、JSON に書き出せます。

表示言語は簡体字中国語（既定）、日本語、英語から選べます。PDF は端末内で処理し、アップロードや原本の変更は行いません。画像のみのページもプレビューできますが、本文の抽出にはテキストレイヤーが必要です。OCR 機能はありません。

ローカルビルド：`npm ci`、`npm run build`。出力先は `dist/` です。
[AGPL-3.0-or-later](LICENSE) · [MuPDF.js](https://github.com/ArtifexSoftware/mupdf)
