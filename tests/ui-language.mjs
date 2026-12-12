import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LANGUAGES,getLanguage,setLanguage,translate,t,systemMessage} from '../site/i18n.mjs';

test('all current Chinese interface labels including accessibility attributes have an English and Japanese UI entry',()=>{
  const src=readFileSync(new URL('../site/index.html',import.meta.url),'utf8')
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  const labels=[...src.matchAll(/>([^<>]+)</gu)].map(m=>m[1].trim());
  labels.push(...[...src.matchAll(/(?:aria-label|placeholder|alt|title)="([^"]+)"/gu)].map(m=>m[1]));
  for(const txt of labels) {
    // Brand/version prefix and native language endonyms are not translated.
    const key=txt.replace(/^NovlinaPDF v[^·]+·\s*/u,'');
    if(!/\p{Script=Han}/u.test(key)||['简体中文','日本語'].includes(key))continue;
    assert.notEqual(translate(key,{},'en'),key,key);
    assert.ok(translate(key,{},'ja'),key);
  }
});
test('named variables do not recurse, interpret replacement characters or change Japanese source content',()=>{
  assert.deepEqual(LANGUAGES,['zh-CN','ja','en']);const original='本文「{page}・$&・<テスト>」';
  assert.equal(translate('当前段：{text}',{text:original},'en'),'Current: '+original);
  assert.equal(translate('当前段：{text}',{text:original},'ja'),'現在の段落：'+original);
  assert.equal(translate('正在处理 {done} / {total} 页',{done:2,total:4},'en'),'Processing page 2 of 4');
  assert.equal(translate('unknown {x}',{x:'&'},'not-supported'),'unknown &');
});
test('worker numbers and diagnostics localized, unknown details left verbatim; fallback and switching are safe without DOM',()=>{
  const storage=new Map();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem:(k,v)=>storage.set(k,v)}});
  setLanguage('ja');assert.equal(t('处理整卷'),'全ページを処理');assert.equal(storage.size,1);
  assert.equal(systemMessage('正在检查 PDF 对象与字体 2 / 7'),'PDF のオブジェクトとフォントを確認中：2 / 7');
  setLanguage('en');assert.equal(systemMessage('页码超出范围: 45'),'Page number out of range: 45');
  assert.equal(systemMessage('无效页码范围: $1<日文>'),'Invalid page range: $1<日文>');
  assert.equal(systemMessage('首次下载失败：响应不是 WASM 文件；重新请求'),'First download failed: The response is not a WASM file. Retrying.');
  assert.equal(systemMessage('arbitrary library detail: □'),'arbitrary library detail: □');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('denied')}});
  assert.doesNotThrow(()=>setLanguage('invalid'));assert.equal(getLanguage(),'zh-CN');
  delete globalThis.localStorage;
});

test('localized worker stages with ellipsis and same-page review explanations',()=>{
  assert.equal(systemMessage('正在检查 PDF 对象与字体 2 / 7…','en'),'Checking PDF objects and fonts: 2 / 7…');
  assert.equal(systemMessage('正在检查 PDF 对象与字体 2 / 7…','ja'),'PDF のオブジェクトとフォントを確認中：2 / 7…');
  assert.equal(translate('同页引号续接',{},'en'),'Quotation continues on the same page');
  assert.equal(systemMessage('opaque…','ja'),'opaque…');
});

test('English page counts are singular where needed without rewriting reader content',()=>{
  assert.equal(translate('{kind} {n} 页',{kind:'Cover',n:1},'en'),'Cover: 1 page');
  assert.equal(translate('{kind} {n} 页',{kind:'Body',n:9},'en'),'Body: 9 pages');
  assert.equal(translate('当前段：{text}',{text:'{n} pages',n:1},'en'),'Current: {n} pages');
});
