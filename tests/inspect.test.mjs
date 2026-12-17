import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assess,find,handoff,status} from '../docs/inspect.mjs';
import issues from '../docs/reports.json' with {type:'json'};
import bench from '../docs/ocr-results.json' with {type:'json'};

test('distinguish empty, sparse, replacement characters and extraction errors',()=>{
  assert.equal(assess('   \n …').state,'empty');
  assert.equal(assess('第 2 页').state,'check');
  assert.equal(assess('中'.repeat(20)).state,'text');
  assert.equal(assess('中'.repeat(20)+'���').state,'check');
  assert.equal(assess('',true).state,'error');
});
test('page-local normalisation keeps punctuation and short Chinese terms',()=>{
  const pages=[{raw:'这是 测\n试 ＯＲＢＩＴ-４２ 2.1.7'},{raw:'文档'}];
  assert.deepEqual(find(pages,'测试'),[1]);
  assert.deepEqual(find(pages,'orbit-42'),[1]);
  assert.deepEqual(find(pages,'217'),[]);
  assert.deepEqual(find(pages,'7文档'),[]);
  assert.deepEqual(find(pages,'  '),[]);
});
test('corrections never enter the export as text, and undo restores the flag',()=>{
  const pages=[{raw:'private document contents for one page'},{raw:'',failed:true}];
  const before=handoff(pages,'SensitiveQuery');
  pages[1].correction='Corrected only here with SensitiveQuery';
  const after=handoff(pages,'SensitiveQuery');
  assert.deepEqual(after.search,{originalMatches:[],currentMatches:[2]});
  assert.deepEqual(after.needsReview,[]);
  assert.doesNotMatch(JSON.stringify(after),/private|SensitiveQuery|Corrected/);
  delete pages[1].correction;
  assert.equal(status(pages[1]).state,'error');
  assert.deepEqual(handoff(pages,'SensitiveQuery'),before);
});
test('sample inventory has one source per row and matches the two date windows',()=>{
  assert.equal(new Set(issues.map(r=>r.id)).size,118);
  assert.equal(issues.length,118);
  assert.equal(issues.filter(r=>r.date<'2026-09-01').length,61);
  assert.ok(issues.every(r=>r.date>='2026-06-01'&&r.date<'2026-12-01'&&/^[PMERACX]$/.test(r.stage)));
  assert.ok(issues.every(r=>Object.keys(r).sort().join(',')==='date,id,stage,summary'));
});
test('every OCR result is traceable to a frozen keyword and recalculates',()=>{
  const parse=issues.filter(r=>r.stage==='P');
  assert.equal(parse.length,18);
  assert.equal(bench.length,72);
  for(const r of parse){
    const records=bench.filter(b=>b.id===r.id);
    assert.equal(new Set(records.map(b=>b.px+'/'+b.first)).size,4);
    assert.equal(new Set(records.map(b=>b.term)).size,1);
    for(const b of records){
      assert.equal(b.original,r.summary);
      assert.ok(r.summary.includes(b.term));
      assert.equal(b.recovered,!!find([{raw:b.extracted}],b.term).length);
    }
  }
  const totals=['eng','chi_sim'].flatMap(first=>[14,28].map(px=>bench.filter(b=>b.px===px&&b.first===first&&b.recovered).length));
  assert.deepEqual(totals,[14,16,16,17]);
});
test('the demo code exists in the scan pixels only',()=>{
  const binary=readFileSync('docs/guide.pdf').toString('latin1');
  assert.match(binary,/\/Subtype \/Image/);
  assert.doesNotMatch(binary,/ORBIT-42/);
});
