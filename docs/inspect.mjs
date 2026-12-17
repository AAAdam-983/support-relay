export function assess(text,failed=false){
  const count=(text.match(/[\p{L}\p{N}]/gu)||[]).length;
  const damaged=(text.match(/\uFFFD/g)||[]).length;
  const state=failed?'error':!count?'empty':count<20||damaged>count*.1?'check':'text';
  return {count,state};
}
export function current(page){
  return page.correction??page.raw;
}
export function status(page){
  return assess(current(page),page.failed&&page.correction===undefined);
}
function normal(text){
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
}
export function find(pages,query,original=false){
  const q=normal(query);
  if(!q)return [];
  return pages.flatMap((p,i)=>normal(original?p.raw:current(p)).includes(q)?[i+1]:[]);
}
export function handoff(pages,query){
  const before=find(pages,query,true),after=find(pages,query);
  const rows=pages.map((p,i)=>({page:i+1,original:assess(p.raw,p.failed),current:status(p),edited:p.correction!==undefined}));
  const flags=rows.filter(r=>r.current.state!=='text').map(r=>r.page);
  const next=flags.length?'先核对异常页的原件、文本层和识别结果。':
    after.length?'若知识库仍无结果，请检查入库版本、分词及召回范围。':'先核对原件、检索词与提取结果，再检查分块。';
  return {format:'support-relay/1',pages:rows,needsReview:flags,
    search:normal(query)?{originalMatches:before,currentMatches:after}:null,next};
}
