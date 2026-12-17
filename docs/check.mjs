import {assess,current,status,handoff} from './inspect.mjs';
const $=id=>document.getElementById(id);
const stageNames={M:'来源与管理',P:'解析与切块',E:'嵌入与建库',R:'检索与重排',A:'会话与调用',C:'引用与阅读',X:'其他或待判'};
const labels={empty:'无文字',check:'待核对',text:'有文字',error:'提取失败'};
const advice={empty:'本页没有提取到有效字符。若左侧能看到正文，请先做 OCR 或手动补录。',check:'文字太少或替换字符较多。请核对是否只提取了页码、水印或乱码。',error:'此页解析失败，请用原件检查，或换一份可读的副本。',text:'已经提取到文字。请对照原件，试搜一个本页独有的词。'};
const tone={empty:'problem',check:'',text:'textok',error:'problem'};
let pdf,task,pages=[],index=0,isDemo=true,activeRender,revision=0;
let pdfjs;
function showStatus(text){
  $('status').textContent=text;$('status').hidden=false;$('board').hidden=true;
}
function save(name,content,format){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type:format}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
async function preview(){
  const id=++revision;
  $('ocr').disabled=true;
  $('ocrStatus').textContent='按需加载本地识别包，首次最多约 9 MB。';
  $('lang').disabled=false;
  activeRender?.cancel();
  const canvas=document.createElement('canvas');
  canvas.id='canvas';canvas.setAttribute('aria-label','当前 PDF 页预览');
  $('canvas').replaceWith(canvas);
  $('previewError').hidden=true;
  try{
    const page=await pdf.getPage(index+1);
    if(id!==revision)return;
    const unit=page.getViewport({scale:1});
    const viewport=page.getViewport({scale:1350/Math.max(unit.width,unit.height)});
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    activeRender=page.render({canvas,viewport});
    await activeRender.promise;
    if(id===revision)$('ocr').disabled=false;
  }catch{
    if(id!==revision)return;
    canvas.hidden=true;$('previewError').hidden=false;
  }
}
function validate(){
  const r=handoff(pages,$('query').value);
  $('summary').textContent=`共 ${pages.length} 页　 /　 ${pages.length-r.needsReview.length} 页有足量文字　 /　 ${r.needsReview.length} 页待查`;
  $('nextStep').textContent=r.next;
  $('results').replaceChildren();
  if(!r.search){$('results').textContent='对照原件输入关键词，检验提取结果。';return;}
  const {originalMatches,currentMatches}=r.search;
  $('results').append(`原始命中 ${originalMatches.length} 页 → 当前 ${currentMatches.length} 页　`);
  for(const n of currentMatches){
    const b=document.createElement('button');b.textContent='第 '+n+' 页';
    b.onclick=()=>{$('flagged').checked=false;go(n-1);};$('results').append(b);
  }
}
function list(){
  $('pages').replaceChildren();
  for(const [i,p] of pages.entries()){
    const {state}=status(p);
    if($('flagged').checked&&state==='text')continue;
    const b=document.createElement('button');
    b.innerHTML=`第 ${i+1} 页 <small class="${tone[state]}">${p.correction!==undefined&&state==='text'?'已补录':labels[state]}</small>`;
    b.setAttribute('aria-pressed',i===index);
    b.onclick=()=>go(i);
    $('pages').append(b);
  }
  if(!$('pages').childElementCount)$('pages').textContent='无待查页';
  const here=$('pages').querySelector('[aria-pressed=true]');
  if(here){
    const box=$('pages').getBoundingClientRect(),item=here.getBoundingClientRect();
    if(item.bottom>box.bottom)$('pages').scrollTop+=item.bottom-box.bottom;
    if(item.right>box.right)$('pages').scrollLeft+=item.right-box.right;
    if(item.top<box.top)$('pages').scrollTop-=box.top-item.top;
    if(item.left<box.left)$('pages').scrollLeft-=box.left-item.left;
  }
}
function go(i){
  index=i;
  const p=pages[i],{state,count}=status(p);
  $('pageNo').textContent=`第 ${i+1} 页 / ${pages.length}`;
  $('prev').disabled=i===0;$('next').disabled=i===pages.length-1;
  $('extracted').textContent=current(p)||'未提取到正文';
  $('flag').className=tone[state];$('flag').textContent=`${labels[state]} · ${count} 字符`;
  $('advice').textContent=advice[state];
  $('editor').hidden=true;$('edit').hidden=$('ocr').hidden=$('edit').disabled=false;$('content').value='';
  $('restore').hidden=p.correction===undefined;
  list();validate();preview();
}
async function openFile(file){
  if(file&&file.size>20000000){alert('文件超过 20 MB，请先拆分。');return;}
  if(pages.some(p=>p.correction!==undefined)&&!confirm('切换将清除本次补录。是否已保存需要的内容并继续？'))return;
  $('choose').disabled=$('demo').disabled=true;
  showStatus('正在本地读取 PDF…');
  ++revision;activeRender?.cancel();pages=[];
  try{
    await task?.destroy();
    pdfjs??=await import('./pdfjs/pdf.min.mjs');
    const asset=path=>new URL('./pdfjs/'+path,import.meta.url).href;
    pdfjs.GlobalWorkerOptions.workerSrc=asset('pdf.worker.min.mjs');
    isDemo=!file;
    const source=file?{data:new Uint8Array(await file.arrayBuffer())}:{url:new URL('guide.pdf',location.href).href};
    task=pdfjs.getDocument({...source,cMapUrl:asset('cmaps/'),cMapPacked:true,standardFontDataUrl:asset('standard_fonts/'),
      isEvalSupported:false,enableXfa:false,maxImageSize:16000000});
    pdf=await task.promise;
    if(pdf.numPages>100){await task.destroy();task=null;showStatus('文件超过 100 页，请拆分后再选择。');return;}
    for(let n=1;n<=pdf.numPages;n++){
      showStatus('逐页检查文字层… '+n+' / '+pdf.numPages);
      try{
        const page=await pdf.getPage(n);
        const {items}=await page.getTextContent();
        const raw=items.map(t=>(t.str??'')+(t.hasEOL?'\n':'')).join('').trim();
        pages.push({raw,failed:false});page.cleanup();
      }catch{pages.push({raw:'',failed:true});}
    }
    $('status').hidden=true;$('board').hidden=false;
    $('query').value=isDemo?'ORBIT-42':'';
    $('filename').textContent=isDemo?'示例 · 服务指南.pdf':file.name;
    $('flagged').checked=false;
    go(Math.max(0,pages.findIndex(p=>status(p).state!=='text')));
  }catch(error){
    showStatus(error.name==='PasswordException'?'文件需要密码，请选择有权使用的可读副本。':'无法打开 PDF，请检查文件格式和浏览器版本。');
    console.warn('PDF check:',error.name);
  }finally{$('choose').disabled=$('demo').disabled=false;}
}
$('demo').onclick=()=>openFile(null);
$('choose').onclick=()=>$('file').click();
$('file').onchange=e=>{const file=e.target.files[0];if(file)openFile(file);e.target.value='';};
$('prev').onclick=()=>{$('flagged').checked=false;go(index-1);};
$('next').onclick=()=>{$('flagged').checked=false;go(index+1);};
$('flagged').onchange=()=>{
  const first=pages.findIndex(p=>status(p).state!=='text');
  if($('flagged').checked&&first>=0)go(first);else list();
};
function edit(text){
  $('editor').hidden=false;$('edit').hidden=true;$('ocr').hidden=true;
  $('content').value=text;$('content').focus();
}
$('edit').onclick=()=>edit(current(pages[index]));
$('ocr').onclick=async()=>{
  const id=revision,canvas=$('canvas');
  const asset=name=>new URL('./ocr/'+name,import.meta.url).href;
  let worker;
  const progress=text=>{if(revision===id)$('ocrStatus').textContent=text;};
  $('ocr').disabled=$('edit').disabled=$('lang').disabled=true;
  const langs=$('lang').value==='zh'?['chi_sim']:['eng','chi_sim'];
  progress('正在加载本地识别引擎…');
  try{
    const {default:Tesseract}=await import('./ocr/tesseract.esm.min.js');
    worker=await Tesseract.createWorker(langs,1,{
      workerPath:asset('worker.min.js'),corePath:asset('tesseract-core-lstm.wasm.js'),
      langPath:asset(''),workerBlobURL:false,cacheMethod:'none',
      logger:m=>{if(m.status==='recognizing text')progress('本地识别中 '+Math.round(m.progress*100)+'%');},
      errorHandler:()=>progress('识别失败，请手动补录。')
    });
    if(id!==revision)return;
    const {data}=await worker.recognize(canvas);
    if(id!==revision)return;
    if(!data.text.trim()){progress('没有识别到文字，请核对原件或手动补录。');return;}
    progress('请对照原件检查数字、标点和专有名词。保存后才会加入检索。');
    edit(data.text.trim());
  }catch{progress('本地识别未完成，请检查网络及浏览器支持，或手动补录。');}
  finally{
    if(id===revision)$('ocr').disabled=$('edit').disabled=$('lang').disabled=false;
    await worker?.terminate();
  }
};
$('cancel').onclick=()=>go(index);
$('editor').onsubmit=e=>{
  e.preventDefault();const text=$('content').value.trim();
  if(!assess(text).count)return alert('请补充有效文字');
  pages[index].correction=text;$('flagged').checked=false;go(index);
};
$('restore').onclick=()=>{delete pages[index].correction;go(index);};
$('query').oninput=validate;
$('report').onclick=()=>save('support-relay.json',JSON.stringify(handoff(pages,$('query').value),null,2),'application/json');
$('saveText').onclick=()=>save('knowledge.txt',pages.map((p,i)=>`[第 ${i+1} 页]\n${current(p)}`).join('\n\n'),'text/plain;charset=utf-8');
async function evidence(){
  const data=await (await fetch('./reports.json')).json();
  let code='P';
  function draw(){
    const term=$('lookup').value.trim().toLowerCase().replace(/^#/,'');
    const rows=data.filter(r=>(!code||r.stage===code)&&(r.id+' '+r.summary.toLowerCase()).includes(term));
    $('count').textContent=rows.length+' 条，点击查看原议题 ↗';
    $('reports').replaceChildren();$('reports').scrollTop=0;
    for(const r of rows.reverse()){
      const a=document.createElement('a');a.href='https://github.com/CherryHQ/cherry-studio/issues/'+r.id;
      a.rel='noopener';a.target='_blank';
      a.innerHTML=`<b>#${r.id}</b><time>${r.date}</time><span>${stageNames[r.stage]}</span><span></span>`;
      a.lastElementChild.textContent=r.summary;$('reports').append(a);
    }
    for(const b of $('filters').children)b.setAttribute('aria-pressed',b.dataset.code===code);
  }
  for(const [k,label] of Object.entries({'':'全部',...stageNames})){
    const b=document.createElement('button');b.dataset.code=k;
    b.textContent=label+' '+data.filter(r=>!k||k===r.stage).length;
    b.onclick=()=>{code=k;$('lookup').value='';draw();};$('filters').append(b);
  }
  $('lookup').oninput=()=>{if($('lookup').value.trim())code='';draw();};draw();
}
evidence().catch(()=>{$('reports').textContent='样本暂不可用，请刷新重试。';});
async function benchmark(){
  const rows=await (await fetch('./ocr-results.json')).json();
  let px=14;
  function show(){
    for(const button of $('sizes').children)button.setAttribute('aria-pressed',Number(button.dataset.px)===px);
    const subset=rows.filter(r=>r.px===px);
    const hits=key=>subset.filter(r=>r.first===key&&r.recovered).length;
    $('recovered').innerHTML='<span>中英混合　<b>'+hits('eng')+' / 18</b></span><span>简体中文　<b>'+hits('chi_sim')+' / 18</b></span>';
    $('pairRows').replaceChildren();$('pairRows').scrollTop=0;
    for(const a of subset.filter(r=>r.first==='eng')){
      const b=subset.find(r=>r.id===a.id&&r.first==='chi_sim');
      if($('failure').checked&&a.recovered&&b.recovered)continue;
      const pair=document.createElement('div');pair.className='pair';
      const source=document.createElement('div');
      const link=document.createElement('a');
      link.href='https://github.com/CherryHQ/cherry-studio/issues/'+a.id;
      link.target='_blank';link.rel='noopener';link.textContent='#'+a.id+' ↗　关键词「'+a.term+'」';
      source.append(link,document.createElement('br'),a.original);
      pair.append(source);
      for(const r of [a,b]){
        const div=document.createElement('div'),description=document.createElement('small');
        description.textContent=(r.first==='eng'?'混合':'中文')+(r.recovered?' · 命中':' · 未命中');
        if(!r.recovered)description.className='missed';
        div.append(description,r.extracted||'空');pair.append(div);
      }
      $('pairRows').append(pair);
    }
  }
  $('failure').onchange=show;
  $('sizes').onclick=e=>{if(e.target.dataset.px){px=Number(e.target.dataset.px);show();}};
  show();
}
benchmark().catch(()=>{$('compare').textContent='测试结果暂时不可用。';});
openFile(null);
