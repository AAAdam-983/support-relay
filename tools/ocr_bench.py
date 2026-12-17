"""Typeset issue summaries as controlled OCR fixtures. No screenshots or private PDFs required."""
import io
import base64
import json
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
KEYWORDS = {16897:'识别',17919:'解析',18442:'图片',18983:'处理',18985:'导入',
            18986:'知识',19095:'正文',20377:'源码',20907:'超时',22318:'大文件',
            22383:'进程',22396:'失败',22688:'切块',22761:'排队',23168:'页数',
            24031:'引擎',24142:'加密',24551:'扫描'}
font_path = sys.argv[1] if len(sys.argv)>1 else 'C:/Windows/Fonts/msyh.ttc'
rows = json.loads((ROOT/'docs/reports.json').read_text(encoding='utf8'))
jobs = []
for px in (14,28):
    font = ImageFont.truetype(font_path, px)
    for r in rows:
        if r['stage']!='P':
            continue
        text = r['summary']
        term = KEYWORDS[r['id']]
        assert term in text
        image = Image.new('L',(int(font.getlength(text))+60,px*3+20),255)
        ImageDraw.Draw(image).text((30,px), text, font=font, fill=0)
        buffer = io.BytesIO()
        image.save(buffer,format='PNG')
        jobs.append(dict(id=r['id'],px=px,term=term,original=text,
                         png=base64.b64encode(buffer.getvalue()).decode()))
subprocess.run(['node','tools/ocr_bench.mjs'],input=json.dumps(jobs).encode(),cwd=ROOT,check=True)
