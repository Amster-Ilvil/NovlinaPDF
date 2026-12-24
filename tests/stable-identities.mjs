import assert from 'node:assert/strict';
import {attachStableSegmentIds} from '../site/core.mjs';

const pages=[
  {page:1,blocks:[
    {page:1,segmentId:'P0001-S0001'},
    {page:1,segmentId:'P0001-S0002'}
  ]},
  {page:2,skipped:true,blocks:[]},
  {page:3,blocks:[{page:3,segmentId:'P0003-S0001'}]}
];
const formatted=[
  {page:1,source:[0]},
  {page:1,source:[0]},
  {page:1,source:[1]},
  {page:3,source:[2]}
];

attachStableSegmentIds(pages,formatted);
assert.deepEqual(pages.map(page=>page.pageId),['P0001','P0002','P0003']);
assert.deepEqual(formatted.map(block=>block.segmentId),[
  'P0001-S0001~1','P0001-S0001~2','P0001-S0002','P0003-S0001'
]);
assert.deepEqual(formatted.map(block=>block.sourceSegmentIds),[
  ['P0001-S0001'],['P0001-S0001'],['P0001-S0002'],['P0003-S0001']
]);
assert.equal(new Set(formatted.map(block=>block.segmentId)).size,formatted.length);
console.log('PASS: stable page, source-segment, split-segment IDs and skipped-page IDs');
