// UI strings only. Book text, metadata values, filenames and exports never enter
// the static binder. Named parameters are interpolated once as text, never HTML.
const rows=`
小说阅读器|小説リーダー|Novel reader
打开阅读|リーダーで開く|Open in reader
继续打开阅读|リーダーを開く|Continue to reader
已在新标签页打开阅读。|新しいタブでリーダーを開きました。|Opened the reader in a new tab.
书稿已准备好，请点击继续打开阅读。|書籍の準備ができました。リーダーを開いてください。|Book prepared. Continue to open the reader.
打开阅读失败：{error}|リーダーを開けません：{error}|Could not open the reader: {error}
EPUB 漏段回填|EPUB 欠落段落の補完|Repair missing EPUB paragraphs
PDF 文字工作台|PDF テキストワークスペース|PDF text workspace
文件与页面|ファイルとページ|File and pages
工作区快捷导航|ワークスペース内の移動|Workspace navigation
页面标签|ページの分類|Page tags
原页预览|原本のプレビュー|Source page preview
上一页|前のページ|Previous page
页码|ページ番号|Page number
下一页|次のページ|Next page
正文复核|本文の確認|Text review
章节跳转|章へ移動|Jump to chapter
段落异常跳转|要確認の段落へ移動|Jump to a flagged paragraph
处理与导出设置|処理・書き出し設定|Processing and export settings
导出设置|書き出し設定|Export settings
批量页码范围|一括指定するページ範囲|Page range for bulk selection
批量标签|一括で付ける分類|Bulk tag
非正文、目录、奥付|本文以外、目次、奥付|Front matter, contents, colophon
如 6, 12, 18|例：6, 12, 18|e.g. 6, 12, 18
自动读取文件名|ファイル名から自動入力|Defaults to filename
可选|任意|Optional
如 1-3, 12|例：1-3, 12|e.g. 1-3, 12
停止并释放内存|停止してメモリを解放|Stop and free memory
将当前页加入或移出排除列表|このページを除外または復帰|Include or exclude this page
过滤明确识别的每话作者前后记及 PDF 生成器附页；其他不确定内容保留。关闭后重新处理即可恢复。|各話の前書き・後書きと PDF 生成ツールの付属ページのうち、確実に特定できたものだけを除きます。設定をオフにして再処理すると元に戻ります。|Remove only verified author notes and PDF-generator pages. Uncertain content is kept. Turn this off and reprocess to restore them.
本地处理|ローカル処理|Processed locally
导入 PDF|PDF を読み込む|Import PDF
选择或拖入 PDF|PDF を選択またはドロップ|Choose or drop a PDF
提取文字层，无需上传。|アップロードせずにテキスト層を抽出します。|Extract the text layer without uploading.
处理整卷|全ページを処理|Process whole book
释放|解放|Release
原页|原本|Source
正文|本文|Body
参数|設定|Settings
导出|書き出し|Export
处理状态|処理状況|Status
正在预加载解析引擎…|解析エンジンを準備中…|Preloading the PDF engine…
处理统计|処理結果の内訳|Processing statistics
页面标签 · 提取前分类|ページ分類・抽出前の設定|Page tags · classify before extraction
页面缩略图 / 批量打标签|ページのサムネイル・一括分類|Thumbnails / bulk tagging
导入 PDF 后可标记封面、插图、目录等|PDF を開くと表紙・挿絵・目次などを指定できます|Open a PDF to tag covers, illustrations and contents
当前页标签|現在のページの分類|Current page tag
封面|表紙|Cover
插图|挿絵|Illustration
彩页|カラーページ|Color page
扉页|扉|Title page
扉页（保留图片）|扉（画像として保持）|Title page (keep image)
目录|目次|Contents
版权页 / 奥付|著作権表示・奥付|Copyright / colophon
空白页|白紙|Blank page
手动排除|手動で除外|Manually excluded
只有正文页参与文字提取；封面、插图、彩页和扉页在 EPUB 中保留原图。|本文ページのみ文字を抽出します。表紙・挿絵・カラーページ・扉は EPUB に画像として収録します。|Only body pages are used for text extraction. Covers, illustrations, color and title pages are kept as images in EPUB.
查看|表示|View
排除|除外|Exclude
等待原页|未読み込み|Waiting for a source page
选择 PDF 后，这里显示第一页。|PDF を選択すると、ここに最初のページが表示されます。|Select a PDF to preview its first page.
提取文字|抽出テキスト|Extracted text
全文预览|全文表示|Full text
单页物理列|単ページの原文行・段|Source lines on this page
开头|先頭|Start
末尾|末尾|End
撤销复核|確認操作を元に戻す|Undo review
段落待复核|要確認の段落|Paragraphs to review
仅看待复核|要確認のみ|Show flagged only
处理整卷后显示全文|全ページ処理後に全文を表示|Process the whole book to view its text
合并上一段|前の段落と結合|Merge with previous
保留分段|段落を分けたままにする|Keep paragraphs separate
处理参数|処理設定|Processing settings
最小字号（pt）|最小文字サイズ（pt）|Minimum font size (pt)
文字排列|文字の方向|Text direction
自动识别|自動判定|Detect automatically
竖排|縦書き|Vertical
横排|横書き|Horizontal
上下双页|上下の見開き|Stacked two-page layouts
自动检测|自動検出|Auto-detect
关闭|閉じる|Close
强制拆分|強制的に分割|Force split
封面页（0 = 无）|表紙のページ番号（0＝なし）|Cover page (0 = none)
排除页（如 2-4, 20-22）|除外ページ（例：2-4, 20-22）|Exclude pages (e.g. 2-4, 20-22)
保留插画页（从正文排除并嵌入 EPUB）|挿絵ページ（本文から除外して EPUB に画像を収録）|Illustration pages (skip text; embed in EPUB)
过滤前书 / 后书（作者附注及 PDF 附页）|前書き・後書きを除外（作者注・PDF 付属ページ）|Filter author notes and PDF front/end matter
恢复缩进|字下げを復元|Restore indentation
书名|書名|Title
作者|著者|Author
EPUB 竖排|EPUB を縦書きにする|Vertical EPUB
TXT 正文|本文 TXT|Body TXT
单话 TXT ZIP|話別 TXT の ZIP|Chapter TXT ZIP
原始物理列 TXT|原文行・段の TXT|Source lines TXT
证据 JSON|検証用 JSON|Evidence JSON
导出 EPUB|EPUB を書き出す|Export EPUB
复杂版式或损坏文字需复核；修改处理参数后请重新处理。|複雑なレイアウトや文字化けは確認してください。設定の変更後は再処理が必要です。|Review complex layouts and damaged text. Reprocess after changing settings.
AGPL-3.0 许可证|AGPL-3.0 ライセンス|AGPL-3.0 license
页面分类与批量标签|ページ分類と一括設定|Page classification and bulk tags
筛选|絞り込み|Filter
全部页面|すべてのページ|All pages
非正文|本文以外|Non-body
选中本屏|表示中をすべて選択|Select this group
清除选择|選択解除|Clear selection
选中范围|範囲を選択|Select range
应用标签|分類を適用|Apply tag
上一组|前のグループ|Previous group
下一组|次のグループ|Next group
页面管理|ページ管理|Page manager
共 {n} 页|全 {n} ページ|{n} pages
跳至页码|ページ番号を指定|Jump to page number
跳转|移動|Go
放大原页|原本を拡大|Enlarge source page
关闭大图|拡大表示を閉じる|Close enlarged image
查看原页|原本を表示|View source page
单击选择，双击或按 Z 放大 · 页码回车跳转 · 缩略图 ← → 翻组，回车下一组|クリックで選択、ダブルクリックまたは Z で拡大 · ページ番号は Enter で確定 · サムネイルは ← → で移動、Enter で次の組へ|Click to select, double-click or press Z to zoom · Enter to jump · Thumbnails: ← → switch groups, Enter for next
点击选择，双击或按 Z 放大|クリックで選択、ダブルクリックまたは Z で拡大|Click to select; double-click or press Z to zoom
第 {page} 页|{page} ページ|Page {page}
正在生成本组缩略图…|サムネイルを生成中…|Generating thumbnails…
缩略图不可用 · 点击查看|サムネイルなし・クリックで表示|Thumbnail unavailable · click to view
缩略图加载中…|サムネイルを読み込み中…|Loading thumbnail…
没有符合当前筛选条件的页面。|条件に合うページはありません。|No pages match the current filter.
请输入页码范围|ページ範囲を入力してください|Enter a page range
请选择有效页面与标签|有効なページと分類を選択してください|Select a valid page and tag
封面只能选择一页|表紙は1ページだけ指定できます|Only one page can be the cover
封面页码无效|表紙のページ番号が無効です|Invalid cover page number
语言|言語|Language
界面语言|表示言語|Interface language
工作区|ワークスペース|Workspace
原稿|原稿|Original
设置|設定|Settings
全文|全文|Full text
预览|プレビュー|Preview
第 {page} 页标签|{page} ページの分類|Tag for page {page}
选择第 {page} 页|{page} ページを選択|Select page {page}
第 {page} 页缩略图|{page} ページのサムネイル|Thumbnail of page {page}
查看第 {page} 页原图|{page} ページの原本を表示|View source page {page}
范围含筛选外的页面，未添加。请修改范围或切换到全部页面。|絞り込み対象外のページを含むため追加しませんでした。範囲を変更するか、全ページに切り替えてください。|No pages added. The range includes pages outside the filter. Adjust it or switch to all pages.
已加入选择：{n} 页|{n} ページを選択に追加しました|Added {n} pages to the selection
标签已应用到 {n} 页|{n} ページに分類を適用しました|Applied the tag to {n} pages
点击缩略图查看原页；少文字提示仅供人工复核，不会自动排除。|サムネイルをクリックして原本を確認できます。文字が少ないページも自動除外されません。|Click a thumbnail to inspect the source. Low-text pages are flagged for review, not excluded automatically.
`;
const dict=new Map();
function add(raw){for(const line of raw.trim().split('\n')){const [zh,ja,en]=line.split('|');if(!zh||!ja||!en)throw Error('Invalid UI dictionary row');dict.set(zh,{ja,en})}}
add(rows);
export const LANGUAGES=Object.freeze(['zh-CN','ja','en']);
export const LANGUAGE_KEY='novlinapdf.ui.language';
const supported=v=>LANGUAGES.includes(v)?v:'zh-CN';
function readLanguage(){try{return supported(globalThis.localStorage?.getItem(LANGUAGE_KEY))}catch{return 'zh-CN'}}
let language=readLanguage(),bound=[];
export function getLanguage(){return language}
export function translate(key,vars={},locale=language){
  const raw=String(key),translated=dict.get(raw)?.[supported(locale)]??raw;
  // Inflect only dictionary templates, never interpolated book text or filenames.
  const template=locale==='en'&&dict.has(raw)
    ? translated.replace(/\{(\w+)\} (page|paragraph|heading|character|group|repeated episode|CFF Unicode mapping|U\+FFFD replacement character)s\b/gu,
        (all,key,noun)=>String(vars[key])==='1'?'{'+key+'} '+noun:all)
    : translated;
  return template.replace(/\{(\w+)\}/gu,(s,k)=>Object.hasOwn(vars,k)?String(vars[k]):s);
}
export function t(key,vars={}){return translate(key,vars,language)}
function paint(){
  for(const x of bound){const curr=x.attr?x.el.getAttribute(x.attr):x.el.nodeValue;
    if(!x.el.isConnected||curr!==x.last)continue; // replaced after initialization by a dynamic UI
    const s=x.pre+(language==='zh-CN'?x.original:t(x.key))+x.post;if(x.attr)x.el.setAttribute(x.attr,s);else x.el.nodeValue=s;x.last=s;
  }
  if(globalThis.document)document.documentElement.lang=language;
}
export function bindStatic(root=globalThis.document){
  if(!root)return;
  bound=[];
  const doc=root.ownerDocument||root;
  const scope=root.body||root,walker=doc.createTreeWalker(scope,4);
  const record=(el,attr,value,key=value.trim())=>{if(!dict.has(key))return;const [pre,post]=[value.match(/^\s*/u)[0],value.match(/\s*$/u)[0]];bound.push({el,attr,key,pre,post,original:value.trim(),last:value})};
  for(let el;el=walker.nextNode();){
    if(el.parentElement.closest('script,style,textarea,pre,code,[contenteditable],#text,#review-detail,#metrics'))continue;
    const key=el.nodeValue.trim();
    if(key==='关闭'&&el.parentElement.closest('#split'))record(el,null,el.nodeValue,'禁用');
    else record(el,null,el.nodeValue);
  }
  for(const el of scope.querySelectorAll('[aria-label],[title],[placeholder],[alt]'))for(const a of ['aria-label','title','placeholder','alt'])if(el.hasAttribute(a))record(el,a,el.getAttribute(a));
  if(doc.title){const found=doc.title.match(/^(.*?)(PDF 文字工作台)$/u);if(found){
    const el=doc.querySelector('title')?.firstChild;if(el)bound.push({el,attr:null,key:found[2],pre:found[1],post:'',original:found[2],last:doc.title});
  }}
  paint();
}
export function setLanguage(value){
  language=supported(value);try{globalThis.localStorage?.setItem(LANGUAGE_KEY,language)}catch{}
  paint();return language;
}
add(`
同页引号续接|同じページ内で引用が続く|Quotation continues on the same page
禁用|オフ|Off
未闭合|閉じかぎ括弧なし|Unclosed quotation
孤立闭引号|対応のない閉じ括弧|Unmatched closing quotation
嵌套错配|入れ子の不一致|Mismatched nesting
中|中|Medium
低|低|Low
{level}置信度 · {score} 分 · P{from} → P{to}|確信度：{level}・{score} 点・P{from} → P{to}|{level} confidence · {score} points · P{from} → P{to}
预期 {glyph}|予想：{glyph}|expected {glyph}
前段：{text}|前の段落：{text}|Previous: {text}
当前段：{text}|現在の段落：{text}|Current: {text}
原始物理列：{text}|原文の行・段：{text}|Source lines: {text}
单页物理列 · 第 {page} 页|原文の行・段：{page} ページ|Source lines · page {page}
待复核 {n} 段（含标题）|要確認：{n} 段落（見出しを含む）|Flagged: {n} paragraphs (including headings)
全文 · {n} 段（含标题）|全文：{n} 段落（見出しを含む）|Full text · {n} paragraphs (including headings)
{level}置信续段 {score} 分|続きの可能性：{level}（{score} 点）|Possible continuation: {level} ({score} points)
长对白 · P{from}–{to} · {n} 段 · 保留原段落|長い会話・P{from}–{to}・{n} 段落・原文の区切りを保持|Long dialogue · P{from}–{to} · {n} paragraphs · original breaks kept
点击查看续段与原始物理列证据|クリックして続きの根拠と原文の行・段を表示|Inspect continuation evidence and source lines
没有待复核段落。|要確認の段落はありません。|No flagged paragraphs.
本页标签：{tag}（不提取正文）|このページの分類：{tag}（本文抽出の対象外）|Page tag: {tag} (not extracted as body text)
尚未处理整卷，请先处理以查看文字|まだ処理されていません。全ページを処理して本文を表示してください。|Process the whole book first to view its text.
本页已自动过滤为附页或前后书；可关闭过滤后重新处理。|このページは付属ページ・前書き・後書きとして自動除外されました。除外をオフにして再処理できます。|This page was filtered as front/end matter or author notes. Disable that filter and reprocess to restore it.
本页已排除，请重新处理整卷|このページは除外されています。全ページを再処理してください。|This page is excluded. Reprocess the whole book.
尚未提取本页文字|このページのテキストは未抽出です|Text has not been extracted from this page.
正在预加载解析引擎|解析エンジンを準備中|Preloading the PDF engine
初始化超时：{stage}。请检查网络或浏览器扩展后重新选择 PDF。|初期化がタイムアウトしました：{stage}。接続や拡張機能を確認し、PDF を選び直してください。|Initialization timed out: {stage}. Check your connection and browser extensions, then reselect the PDF.
所有页面均已标记为非正文。请检查页码与标签，再处理整卷。可导出证据 JSON。|全ページが本文以外に設定されています。ページ番号と分類を確認して再処理してください。検証用 JSON は書き出せます。|All pages are marked as non-body. Check page ranges and tags, then reprocess. Evidence JSON is still available.
有文字因字号阈值被滤除；可降低“最小字号”后重试。|最小文字サイズの設定により文字が除外されました。値を下げて再処理してください。|Some text fell below the minimum font size. Lower it and try again.
检测到含图片但无可提取文字的页面；本工具不执行 OCR。若要提取图中文字，请先在本地 OCR。|画像のみでテキストを抽出できないページがあります。このツールは OCR を行いません。必要な場合は先にローカルで OCR を実行してください。|Some pages contain images but no extractable text. This tool does not run OCR. Use local OCR first if you need text from images.
选区内有页被自动过滤为附页或前后书；可关闭“过滤前书/后书”后重新处理。|一部のページが付属ページ・前書き・後書きとして除外されました。除外をオフにして再処理できます。|Some selected pages were filtered as front/end matter or author notes. Disable that filter and reprocess.
请预览原页并检查筛选设置；空白、矢量线条或无可提取文字均可能出现此结果。|原本のプレビューと設定を確認してください。白紙、ベクター図形のみ、またはテキスト層のないページの可能性があります。|Check the source preview and filtering settings. Pages may be blank, contain only vector graphics, or lack extractable text.
没有可导出的正文。|書き出せる本文はありません。|No body text to export.
可导出证据 JSON。|検証用 JSON は書き出せます。|Evidence JSON is available.
有图片但未检出文字|画像あり・テキストなし|Image but no text
文字低于字号阈值|最小文字サイズ未満|Text below minimum size
过滤附页/注记|付属ページ・注記を除外|Filtered matter/notes
有文字但未保留为正文|テキストあり・本文には未収録|Text not retained as body
未检出文字或位图|テキスト・画像なし|No text or bitmap detected
未能判断|判定不能|Unclassified
解析引擎就绪，正在打开 PDF…|解析エンジン準備完了。PDF を開いています…|PDF engine ready. Opening PDF…
Worker 消息解码失败，请重新选择 PDF。|ワーカーからの応答を読み取れません。PDF を選び直してください。|Could not decode the worker response. Reselect the PDF.
浏览器解析引擎加载失败：Worker 启动异常。|ブラウザーの解析エンジンを開始できませんでした。|The PDF engine could not start its browser worker.
请检查当前网页是否完整加载、网络或浏览器扩展是否阻止脚本。|ページの読み込み、ネットワーク、拡張機能によるスクリプトのブロックを確認してください。|Check that the page loaded and that your network or extensions are not blocking scripts.
解析引擎初始化失败：{error}|解析エンジンを初期化できません：{error}|The PDF engine could not initialize: {error}
网页与解析引擎版本不一致，请打开新版网页。|ページと解析エンジンのバージョンが一致しません。最新版のページを開いてください。|The page and PDF engine versions differ. Open the latest page.
引擎已就绪，正在读取 PDF…|エンジン準備完了。PDF を読み取り中…|Engine ready. Reading PDF…
解析引擎已就绪，请选择 PDF|解析エンジンの準備ができました。PDF を選択してください|PDF engine ready. Choose a PDF.
已载入 {n} 页。|{n} ページを読み込みました。|Loaded {n} pages.
已恢复 {n} 条 CFF Unicode 映射。|CFF の Unicode マッピングを {n} 件復元しました。|Restored {n} CFF Unicode mappings.
识别到旧版竖排 PDF 模板。|旧式の縦書き PDF テンプレートを検出しました。|Detected a legacy vertical PDF template.
已识别并标记原封面（可手动修改）。|元の表紙を特定・設定しました（変更可能）。|The original cover was detected and tagged. You can change it.
先标记封面、插图等页面，或直接处理整卷。|表紙や挿絵を指定するか、そのまま全ページを処理してください。|Tag covers and illustrations, or process the book as is.
正在处理 {done} / {total} 页|{done} / {total} ページを処理中|Processing page {done} of {total}
重新处理请求已失效。|再処理の要求は無効になりました。|The reprocessing request is no longer valid.
当前有 {n} 项人工复核。按新设置重新处理会清除这些决定和撤销记录。确定要重新处理吗？选择取消会恢复原设置和复核结果。|手動確認が {n} 件あります。新しい設定で再処理すると、判断と取り消し履歴が消去されます。再処理しますか？キャンセルすると以前の設定と結果に戻ります。|Manual review decisions: {n}. Reprocessing with new settings clears them and their undo history. Reprocess? Cancel restores the previous settings and review results.
已保留人工复核与撤销记录。|手動確認と取り消し履歴を保持しました。|Manual review decisions and undo history were kept.
处理完成，字符保全通过。|処理完了。文字の保持を確認しました。|Processing complete. Character preservation verified.
存在损坏字符，须复核。|破損した文字があります。確認してください。|Damaged characters need review.
已生成 {format}|{format} を生成しました|Generated {format}
正在读取 PDF（{mb} MB）…|PDF（{mb} MB）を読み取り中…|Reading PDF ({mb} MB)…
已停止并释放解析引擎。请重新选择 PDF。|解析エンジンを停止し、メモリを解放しました。PDF を選び直してください。|The PDF engine was stopped and released. Reselect a PDF.
设置已改变，请重新处理整卷。|設定が変更されました。全ページを再処理してください。|Settings changed. Reprocess the whole book.
当前页已标记为{tag}，请通过当前页标签修改。|このページは「{tag}」です。現在のページの分類から変更してください。|This page is tagged {tag}. Change it using Current page tag.
正在提取文字层…|テキスト層を抽出中…|Extracting the text layer…
文字层存在 {n} 个 U+FFFD，仍保留原样导出？|テキスト層に U+FFFD が {n} 個あります。そのまま書き出しますか？|The text layer contains {n} U+FFFD replacement characters. Export as is?
正在生成 {format}…|{format} を生成中…|Generating {format}…
闭引号后存在语法续接|閉じ括弧の後も文法的に続く|The sentence continues after a closing quotation
前段未见强句末标点|前の段落に明確な文末記号なし|The previous paragraph has no clear terminal punctuation
前段引号未闭合|前の段落のかぎ括弧が閉じていない|The previous paragraph has an unclosed quotation
后段有续接词或标点|次の段落が接続語または句読点で始まる|The next paragraph starts with connective wording or punctuation
日文字符开头|日本語の文字で始まる|Starts with a Japanese character
版面坐标支持续接|配置座標が続きであることを支持|Layout coordinates support continuation
缺少足够版面证据|配置の根拠が不足|Insufficient layout evidence
原文段首缩进，倾向保留|原文に段落字下げあり・区切りを推奨|Original paragraph indent favors keeping the break
文字处理模块|テキスト処理モジュール|Text-processing module
EPUB 模块|EPUB モジュール|EPUB module
CFF Unicode 修复模块|CFF Unicode 修復モジュール|CFF Unicode repair module
MuPDF 内嵌引擎预加载|内蔵 MuPDF エンジンを準備中|Preloading the embedded MuPDF engine
MuPDF WASM 编译与初始化|MuPDF WASM をコンパイル・初期化中|Compiling and initializing MuPDF WASM
正在解析 PDF 文件结构…|PDF の構造を解析中…|Parsing the PDF structure…
加密 PDF 暂不支持，请先使用合法解密后的 PDF|暗号化された PDF には対応していません。正規に復号した PDF を使用してください。|Encrypted PDFs are not supported. Use a PDF you have legitimately decrypted.
正在检查 PDF 字体映射…|PDF のフォントマッピングを確認中…|Checking PDF font mappings…
正在检查 PDF 对象与字体 {done} / {total}…|PDF のオブジェクトとフォントを確認中：{done} / {total}…|Checking PDF objects and fonts: {done} / {total}…
正在核对字体映射证据…|フォントマッピングの根拠を照合中…|Verifying font-mapping evidence…
正在应用已验证字体映射…|確認済みのフォントマッピングを適用中…|Applying verified font mappings…
正在识别 PDF 排版与页数…|PDF のレイアウトとページ数を確認中…|Identifying the PDF layout and page count…
请先载入 PDF|先に PDF を読み込んでください|Load a PDF first
缩略图页码无效|サムネイルのページ番号が無効です|Invalid thumbnail page number
无文字层 · 建议复核|テキスト層なし・要確認|No text layer · review recommended
整页图含文字层|全面画像＋テキスト層|Full-page images with text
整页图含文字层，已保留文字。点击复核：{pages}|全面画像のテキスト層を保持しました。確認する：{pages}|Text retained on full-page images. Review: {pages}
核对文字层。若为误识别，请标为插图以保留原图，再处理整卷。|文字を確認し、誤認識なら「挿絵」に設定して原画像を残し、再処理してください。|Check the text layer. For OCR errors, tag the page as an illustration to keep the image and process again.
整页图含文字层 · 建议复核|全面画像＋テキスト層・要確認|Full-page image with text layer · review recommended
少量文字 · 建议复核|文字が少ない・要確認|Little text · review recommended
缩略图生成失败|サムネイルを生成できません|Could not generate the thumbnail
页码超出范围|ページ番号が範囲外です|Page number out of range
请先处理整卷|先に全ページを処理してください|Process the whole book first
没有可撤销的操作|元に戻せる操作はありません|Nothing to undo
当前没有可恢复的人工复核结果|復元可能な手動確認の結果はありません|No manual review results to restore
字号必须在0–100pt之间|文字サイズは 0～100 pt で指定してください|Font size must be between 0 and 100 pt
没有可导出的正文|書き出せる本文がありません|No body text to export
文字层存在 U+FFFD，请先检查证据并明确允许导出|テキスト層に U+FFFD があります。根拠を確認し、書き出しを明示的に許可してください。|The text layer contains U+FFFD. Review the evidence and explicitly allow export.
未知导出类型|未対応の書き出し形式です|Unknown export format
无效页码范围: {value}|ページ範囲が無効です：{value}|Invalid page range: {value}
页码超出范围: {value}|ページ番号が範囲外です：{value}|Page number out of range: {value}
字符保全失败，拒绝导出格式化文本|文字の保持を確認できないため、整形テキストを書き出しません|Character preservation failed; formatted text cannot be exported
字符保全失败|文字の保持を確認できません|Character preservation check failed
段落修复字符保全失败|段落修復で文字の保持を確認できません|Paragraph repair failed the character-preservation check
人工复核字符保全失败|手動確認後に文字の保持を確認できません|Manual review failed the character-preservation check
当前段落没有可确认的续接边界|この段落には確定できる結合候補がありません|No verifiable continuation boundary in this paragraph
插图锚点无效|挿絵の配置位置が無効です|Invalid illustration anchor
发现 XML 不允许的控制字符，请先检查 JSON|XML で使用できない制御文字があります。先に JSON を確認してください。|A control character is not allowed in XML. Check the JSON first.
EPUB 只能指定一个封面|EPUB に指定できる表紙は1枚だけです|An EPUB can have only one cover
`);
add(`
快捷标签|クイック分類|Quick tags
{kind} {n} 页|{kind}：{n} ページ|{kind}: {n} pages
已标记 {n} 页：{kind}；处理时仅提取正文|{n} ページを「{kind}」に設定しました。テキストは本文からのみ抽出します|Tagged {n} pages as {kind}. Only body text is extracted.
放大第 {page} 页|{page} ページを拡大|Enlarge page {page}
显示 {first}–{last} / {count} 页 · 已选 {selected} 页|{first}–{last} / {count} ページ・{selected} ページ選択中|Showing {first}–{last} of {count} · {selected} selected
正在加载原页…|原本を読み込み中…|Loading source page…
原页预览失败|原本のプレビューを表示できません|Source page preview failed
缩略图不可用|サムネイルなし|Thumbnail unavailable
缓存响应超时|キャッシュの応答がタイムアウトしました|Cache response timed out
WASM 长度错误：{size}|WASM のサイズが一致しません：{size}|WASM size mismatch: {size}
响应不是 WASM 文件|応答は WASM ファイルではありません|The response is not a WASM file
无法校验 WASM，请使用 HTTPS 或 localhost|WASM を検証できません。HTTPS または localhost を使用してください|Cannot verify WASM. Use HTTPS or localhost.
WASM SHA-256 校验失败|WASM の SHA-256 検証に失敗しました|WASM SHA-256 verification failed
15 秒未收到下载数据|15 秒間ダウンロードが進んでいません|No download data received for 15 seconds
WASM 下载超过总时限|WASM のダウンロードがタイムアウトしました|WASM download timed out
WASM 响应长度超过预期|WASM の応答が想定サイズを超えました|WASM response exceeded the expected size
WASM 下载不完整：{size}|WASM のダウンロードが不完全です：{size}|Incomplete WASM download: {size}
内嵌引擎下载停滞|内蔵エンジンのダウンロードが停止しました|Embedded engine download stalled
内嵌引擎下载超过总时限|内蔵エンジンのダウンロードがタイムアウトしました|Embedded engine download timed out
内嵌资源长度错误|内蔵リソースのサイズが不正です|Embedded resource size mismatch
内嵌资源不完整|内蔵リソースが不完全です|Incomplete embedded resource
内嵌资源格式错误|内蔵リソースの形式が不正です|Invalid embedded resource format
内嵌二进制长度错误|内蔵バイナリのサイズが不正です|Embedded binary size mismatch
内嵌二进制不完整|内蔵バイナリが不完全です|Incomplete embedded binary
校验内嵌 MuPDF WASM|内蔵 MuPDF WASM を検証中|Verifying embedded MuPDF WASM
检查本地 WASM 缓存|ローカルの WASM キャッシュを確認中|Checking the local WASM cache
本地 WASM 缓存命中 · {size}|ローカル WASM キャッシュを使用・{size}|Using cached WASM · {size}
内嵌资源加载失败：{error}；切换独立 WASM 备用路径|内蔵リソースの読み込み失敗：{error}。外部 WASM ファイルに切り替えます|Embedded resource failed: {error}. Trying the separate WASM file.
MuPDF WASM 下载失败（已重试）：{error}|MuPDF WASM の再ダウンロードに失敗：{error}|MuPDF WASM download failed after retry: {error}
首次下载失败：{error}；重新请求|初回ダウンロード失敗：{error}。再試行します|First download failed: {error}. Retrying.
下载 MuPDF WASM（{attempt}/2）· {progress}|MuPDF WASM をダウンロード中（{attempt}/2）・{progress}|Downloading MuPDF WASM ({attempt}/2) · {progress}
校验 MuPDF WASM · {size}|MuPDF WASM を検証中・{size}|Verifying MuPDF WASM · {size}
预加载内嵌 MuPDF（{n}/4）· {pct}%|内蔵 MuPDF を準備中（{n}/4）・{pct}%|Preloading embedded MuPDF ({n}/4) · {pct}%
正在检查 PDF 对象与字体 {done} / {total}|PDF のオブジェクトとフォントを確認中：{done} / {total}|Checking PDF objects and fonts: {done} / {total}
正文 {body} 页 · 标记或手动排除 {tag} 页 · 其余未提取正文 {other} 页|本文 {body} ページ・分類または手動で除外 {tag} ページ・その他の本文なし {other} ページ|Body: {body} pages · tagged/excluded: {tag} · other pages without body text: {other}
物理列 {raw} · 格式块 {formatted} · {chars} 字 · 小字号过滤 {small}|原文の行・段 {raw}・整形ブロック {formatted}・{chars} 字・小さい文字の除外 {small} 字|Source lines: {raw} · formatted blocks: {formatted} · {chars} characters · small characters filtered: {small}
独立章节 {head} · 损坏字符 {damage} · CFF 恢复映射 {cff} · {seconds} 秒 · 复用 {reused} 页|章 {head}・破損文字 {damage}・復元した CFF マッピング {cff}・{seconds} 秒・{reused} ページを再利用|Chapters: {head} · damaged characters: {damage} · CFF mappings restored: {cff} · {seconds} s · reused pages: {reused}
无损续段修复 {n} 处 · 引号异常 {q} 段（标题 {head}）|文字を保った段落結合 {n} 件・引用記号の異常 {q} 段落（見出し {head}）|Lossless paragraph joins: {n} · quotation issues: {q} paragraphs ({head} headings)
疑似续段 {n} 处 · 待复核 {pending} 段 · 人工决定 {manual} 处|結合候補 {n} 件・要確認 {pending} 段落・手動判断 {manual} 件|Possible continuations: {n} · flagged paragraphs: {pending} · manual decisions: {manual}
连续长对白 {n} 组 · 保留 {p} 段|連続する長い会話 {n} 組・{p} 段落を保持|Long dialogue groups: {n} · paragraphs kept: {p}
超长标题恢复 {n} 处 · {chars} 字|復元した長い見出し {n} 件・{chars} 字|Long headings recovered: {n} · {chars} characters
旧版书名页眉过滤 {pages} 页 · {chars} 字|旧式の柱を除外：{pages} ページ・{chars} 字|Legacy running titles filtered: {pages} pages · {chars} characters
已核实页码过滤 {verified} 页 · 可疑页码保留 {suspect} 页|確認済みノンブルを除外：{verified} ページ・不確かなものを保持：{suspect} ページ|Verified folios filtered: {verified} pages · uncertain folios retained: {suspect} pages
过滤7pt竖排小字 {ruby} 字 · 其他小字号 {small} 字|7pt 縦書き小字の除外 {ruby} 字・その他の小字 {small} 字|7 pt vertical small text filtered: {ruby} characters · other small text: {small}
前书/后书过滤 {details}|前書き・後書きの除外：{details}|Author-note filtering: {details}
未识别模板，保留原文|テンプレートを特定できないため原文を保持|Template not identified; original preserved
前书 {pre} 组 · 后书 {post} 组 · {pages} 页 / {chars} 字 · 边界未证实保留 {kept} 组|前書き {pre} 組・後書き {post} 組・{pages} ページ / {chars} 字・境界不確定のため {kept} 組を保持|Prefaces: {pre} · afterwords: {post} · {pages} pages / {chars} characters · {kept} groups kept because boundaries were uncertain
PDF 前后附页 {pages} 页 / {chars} 字|PDF の付属ページ {pages} ページ / {chars} 字|PDF front/end matter: {pages} pages / {chars} characters
重复合并话包候选 {n} 组|話の重複収録候補 {n} 組|Possible duplicate episode bundles: {n}
第 {from}–{to} 页：{n} 话重复（可能含独有内容，保留供复核）|{from}–{to} ページ：{n} 話が重複（独自内容の可能性があるため保持）|Pages {from}–{to}: {n} repeated episodes (kept for review; may contain unique content)
{label} {n} 页|{label}：{n} ページ|{label}: {n} pages
JSON 翻译回填|JSON 翻訳の補完|JSON translation backfill
段落翻译回填|段落翻訳の補完|Paragraph translation backfill
返回 PDF 工作台|PDF ワークスペースへ戻る|Back to PDF workspace
将旧版和新版 NovlinaPDF JSON 对照；只对来源唯一且完全匹配的段落自动回填，不覆盖新版已有译文。|旧版と新版の NovlinaPDF JSON を照合し、出典が一意かつ完全一致する段落だけを自動補完します。新版の訳文は上書きしません。|Compare old and new NovlinaPDF JSON; auto-fill only unique exact source matches. Existing translations are never overwritten.
旧版 JSON|旧版 JSON|Old JSON
新版 JSON|新版 JSON|New JSON
选择旧版 JSON|旧版 JSON を選択|Choose old JSON
选择新版 JSON|新版 JSON を選択|Choose new JSON
比较段落|段落を比較|Compare segments
取消处理|処理を中止|Cancel
清空|消去|Clear
搜索段号、原文或译文|段落 ID・原文・訳文を検索|Search ID, source or translation
状态筛选|状態で絞り込み|Filter by status
全部状态|すべて|All statuses
待回填|補完候補|Safe matches
保留新版|新版を保持|Keep current
冲突或歧义|競合・曖昧|Conflicts or ambiguity
需人工确认|手動確認|Needs review
未匹配|未一致|Unmatched
旧版独有|旧版のみ|Old-only
应用选中|選択項目を適用|Apply selected
应用全部安全匹配|安全な一致をすべて適用|Apply all safe matches
撤销回填|補完を元に戻す|Undo backfill
重做回填|補完をやり直す|Redo backfill
导出回填 JSON|補完済み JSON を書き出す|Export backfilled JSON
导出双语 TXT|二言語 TXT を書き出す|Export bilingual TXT
导出双语 EPUB|二言語 EPUB を書き出す|Export bilingual EPUB
导出验收报告|検証レポートを書き出す|Export verification report
原文|原文|Source
译文|訳文|Translation
段号|段落 ID|Segment ID
状态|状態|Status
逐段应用|1段ずつ適用|Apply this segment
没有符合条件的段落。|条件に一致する段落はありません。|No segments match these filters.
仅在本机内存处理；关闭页面会清空工作状态。JSON 不含原页图像，回填 EPUB 不会恢复封面或插图。|ファイルはローカルメモリのみで処理し、ページを閉じると作業状態を消去します。JSON に原画像は含まれず、表紙・挿絵は EPUB に復元されません。|Files stay in local memory and are cleared when the page closes. JSON contains no page images, so covers and illustrations are not restored.
请选择两份 JSON。|2つの JSON を選択してください。|Choose both JSON files.
正在读取本地 JSON…|ローカル JSON を読み込み中…|Reading local JSON…
正在匹配来源…|出典を照合中…|Matching source identities…
正在生成文件…|ファイルを作成中…|Creating file…
比较完成|比較完了|Comparison complete
自动匹配 {n} 段|自動一致 {n} 段|{n} safe matches
新版译文保留 {n} 段|新版の訳文を保持 {n} 段|{n} current translations preserved
需确认 {n} 段 · 冲突 {c} 段 · 未匹配旧译 {o} 段|確認 {n} 段・競合 {c} 段・未一致旧訳 {o} 段|{n} need review · {c} conflicts · {o} old-only
文件过大：每份 JSON 上限 32 MiB。|ファイルが大きすぎます：JSON は各 32 MiB までです。|File too large: each JSON is limited to 32 MiB.
已有译文，未覆盖|訳文があるため保持|Current translation kept
新旧译文不同，保留新版并列为冲突|新旧訳が異なるため新版を保持し競合として表示|Translations differ; current text kept and flagged
来源身份重复，禁止自动回填|出典 ID が重複するため自動補完を拒否|Duplicate source identity; automatic backfill blocked
原文已变化，禁止自动回填|原文が変わったため自動補完を拒否|Source changed; automatic backfill blocked
旧版没有译文|旧版に訳文がありません|No translation in old JSON
旧版无可安全匹配段|旧版に安全に一致する段落がありません|No safe old match
该对应关系需逐项确认|この対応付けは個別確認が必要|Manual confirmation required
共 {n} 项 · 第 {page}/{pages} 页|合計 {n} 件・{page}/{pages} ページ|{n} entries · page {page}/{pages}
选择该段|この段落を選択|Select this segment
候选旧译|旧訳の候補|Candidate old translation
选择需复核的旧段|確認する旧段落を選択|Choose the old segment to review
新版译文|新版の訳文|Current translation
旧版译文|旧版の訳文|Old translation
已回填|補完済み|Backfilled
已回填 {n} 段|{n} 段落を補完しました|Backfilled {n} segments
文件已生成|ファイルを作成しました|File generated
文件、预览和处理结果已清空。|ファイル、プレビュー、処理結果を消去しました。|Files, preview and results cleared.
已取消；所选文件仍保留，可重新比较。|キャンセルしました。選択ファイルは残っており、再比較できます。|Cancelled; selected files remain available to compare again.
EPUB 仅可在新版 JSON 提供目录与完整段身份且所有正文均有译文时生成。|新版 JSON に目次と完全な段落 ID があり、全本文に訳文がある場合のみ EPUB を作成できます。|EPUB requires a new JSON with its outline, complete segment identities and translations for every body paragraph.
候选超过显示上限；请先导出报告并拆分复核|候補が表示上限を超えています。レポートを書き出して分けて確認してください。|Too many candidates to show; export the report and review in smaller groups.
新版段缺少原文，禁止回填|新版の段落に原文がないため補完できません|New segment has no source text; backfill blocked
身份指纹冲突 {pages} 页 · 段来源 ID 缺失或冲突 {segments} 段；EPUB 会拒绝重复锚点|ページ ID の競合 {pages} 件・段落 ID の欠落/競合 {segments} 件。EPUB は重複アンカーを拒否します|Page identity conflicts: {pages} · segment identity conflicts: {segments}; EPUB export rejects duplicate anchors
`);
// Worker protocol strings may contain measurements or opaque native error
// details. Only known UI patterns are localized; unknown diagnostics stay raw.
const systemKeys=['无效页码范围: {value}','页码超出范围: {value}','正在检查 PDF 对象与字体 {done} / {total}','WASM 长度错误：{size}','WASM 下载不完整：{size}','本地 WASM 缓存命中 · {size}','内嵌资源加载失败：{error}；切换独立 WASM 备用路径','MuPDF WASM 下载失败（已重试）：{error}','首次下载失败：{error}；重新请求','下载 MuPDF WASM（{attempt}/2）· {progress}','校验 MuPDF WASM · {size}','预加载内嵌 MuPDF（{n}/4）· {pct}%'];
const rxEscape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const systemRules=systemKeys.map(key=>{
  const names=[];const pattern=key.split(/(\{\w+\})/u).map(x=>{if(!x.startsWith('{'))return rxEscape(x);names.push(x.slice(1,-1));return '(.+?)'}).join('');
  return {key,names,re:new RegExp('^'+pattern+'$','u')};
});
export function systemMessage(raw,locale=language,depth=0){
  const s=String(raw??'');
  if(dict.has(s))return translate(s,{},locale);
  if(depth>2||s.length>2500)return s;
  if(s.endsWith('…')){
    const stage=systemMessage(s.slice(0,-1),locale,depth+1);
    if(stage!==s.slice(0,-1))return stage+'…';
  }
  for(const {key,names,re} of systemRules){const m=re.exec(s);if(m){const args={};for(const [i,name] of names.entries())args[name]=name==='error'?systemMessage(m[i+1],locale,depth+1):m[i+1];return translate(key,args,locale)}}
  return s;
}
