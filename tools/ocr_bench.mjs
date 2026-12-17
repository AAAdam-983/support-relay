import Tesseract from 'tesseract.js';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {find} from '../docs/inspect.mjs';
const jobs=JSON.parse(readFileSync(0,'utf8'));
const rows=[];
for(const langs of [['eng','chi_sim'],['chi_sim']]){
  const worker=await Tesseract.createWorker(langs,1,{
    langPath:resolve('docs/ocr'),cacheMethod:'none'
  });
  try{
    for(const {png,...job} of jobs){
      const {data}=await worker.recognize(Buffer.from(png,'base64'));
      const extracted=data.text.trim();
      const recovered=find([{raw:extracted}],job.term).length===1;
      rows.push({...job,first:langs[0],extracted,recovered});
    }
  }finally{await worker.terminate();}
  for(const size of [14,28]){
    const selected=rows.filter(r=>r.px===size&&r.first===langs[0]);
    console.log(langs[0],size,selected.filter(r=>r.recovered).length,'/',selected.length);
    console.log(selected.filter(r=>!r.recovered).map(r=>[r.id,r.term,r.extracted]));
  }
}
writeFileSync('docs/ocr-results.json',JSON.stringify(rows,null,2)+'\n');
