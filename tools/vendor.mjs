import {mkdir,copyFile,cp} from 'node:fs/promises';
const source='node_modules/pdfjs-dist', dest='docs/pdfjs';
await mkdir(dest,{recursive:true});
for(const mod of ['pdf.min.mjs','pdf.worker.min.mjs','pdf.renderer.min.mjs'])
  await copyFile(source+'/legacy/build/'+mod,dest+'/'+mod);
for(const dir of ['cmaps','standard_fonts'])await cp(source+'/'+dir,dest+'/'+dir,{recursive:true});
await copyFile(source+'/LICENSE',dest+'/LICENSE');
const ocr='docs/ocr';
await mkdir(ocr,{recursive:true});
for(const file of ['tesseract.esm.min.js','worker.min.js','worker.min.js.LICENSE.txt','tesseract.min.js.LICENSE.txt'])
  await copyFile('node_modules/tesseract.js/dist/'+file,ocr+'/'+file);
await copyFile('node_modules/tesseract.js/LICENSE.md',ocr+'/LICENSE.md');
for(const file of ['LICENSE','tesseract-core-lstm.wasm.js'])
  await copyFile('node_modules/tesseract.js-core/'+file,ocr+'/'+file);
for(const lang of ['eng','chi_sim']){
  const file=lang+'.traineddata.gz';
  await copyFile('node_modules/@tesseract.js-data/'+lang+'/4.0.0_best_int/'+file,ocr+'/'+file);
}
