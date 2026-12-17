"""Build a small, entirely fictional mixed PDF with a bitmap middle page (Pillow 12)."""
from pathlib import Path
from zlib import compress
from PIL import Image, ImageDraw, ImageFont

PAGES = [
    ('01 / Opening hours', ['The front desk opens at 08:30 on weekdays.',
                            'After hours, use the service bell at the side door.',
                            'Please bring your membership card.']),
    ('02 / Collection desk', ['The parcel pickup code is ORBIT-42.',
                              'Show the code at the east entrance.',
                              'Parcels are held for three working days.']),
    ('03 / Returns', ['Return borrowed books at the main counter.',
                      'Renew online before the last day of the loan.',
                      'Use the lobby box after the building closes.']),
]


def stream(data, extra=''):
    return f"<< {extra} /Length {len(data)} >>\nstream\n".encode()+data+b"\nendstream"


def make():
    img = Image.new('L',(960,720),255)
    pen = ImageDraw.Draw(img)
    title, body = PAGES[1]
    for y, text, size in [(74,'FIELD GUIDE     /     SAMPLE',24),(184,title,48)]+[
            (308+i*54,line,29) for i,line in enumerate(body)]:
        pen.text((72,y),text,font=ImageFont.load_default(size=size),fill=30)
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>",
               b"<< /Type /Pages /Kids [5 0 R 7 0 R 9 0 R] /Count 3 >>",
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               stream(compress(img.tobytes()),'/Type /XObject /Subtype /Image /Width 960 /Height 720 '
                      '/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode')]
    for page,(title,body) in enumerate(PAGES):
        objects.append((f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 360] /Contents {6+page*2} 0 R "
                        "/Resources << /Font << /F 3 0 R >> /XObject << /Scan 4 0 R >> >> >>").encode())
        text = (f"BT /F 12 Tf 36 312 Td (FIELD GUIDE     /     SAMPLE) Tj /F 24 Tf 0 -60 Td ({title}) Tj "
                "/F 14 Tf 0 -60 Td 27 TL "+" Tj T* ".join(f"({line})" for line in body)+" Tj ET")
        objects.append(stream(b"q 480 0 0 360 0 0 cm /Scan Do Q" if page==1 else text.encode()))
    data, offsets = b"%PDF-1.4\n", []
    for i,obj in enumerate(objects,1):
        offsets.append(len(data))
        data += f"{i} 0 obj\n".encode()+obj+b"\nendobj\n"
    start = len(data)
    data += f"xref\n0 {len(objects)+1}\n0000000000 65535 f \n".encode()
    data += b"".join(f"{offset:010} 00000 n \n".encode() for offset in offsets)
    return data+f"trailer\n<< /Root 1 0 R /Size {len(objects)+1} >>\nstartxref\n{start}\n%%EOF\n".encode()


if __name__ == "__main__":
    (Path(__file__).parents[1]/"docs/guide.pdf").write_bytes(make())
