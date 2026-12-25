from match183 import *
from concurrent.futures import ThreadPoolExecutor
from pypdf import PdfReader
import subprocess
CACHE=Path('/tmp/L183pdf')
CACHE.mkdir(exist_ok=True)
def extract(r):
    a=r['article']
    if not a:return
    path=CACHE/(a+'.pdf')
    if not path.exists():
        url=f'https://pdf.dfcfw.com/pdf/H2_{a}_1.pdf'
        try:
            data=subprocess.check_output(['curl','-A','Mozilla/5.0','--compressed','-fsSL','--retry','1','--max-time','45',url])
            if not data.startswith(b'%PDF'):raise ValueError()
            path.write_bytes(data)
        except Exception:
            print('missing',a,flush=True)
            return
    if not path.with_suffix('.txt').exists():
        doc=PdfReader(path)
        pages=[p.extract_text() for p in doc.pages[:16]]
        path.with_suffix('.txt').write_text('\f'.join(pages))
    print(a, r['value'],flush=True)

def selection():
    rows=build()
    picks=sample(rows)
    if (HERE/'orders.csv').exists():
        with (HERE/'orders.csv').open() as f:
            top=sorted(csv.DictReader(f),key=lambda x:-float(x['pnl']))[:10]
        keys={(r['code'],r['day']) for r in top}
        picks+=[r for r in rows if (r['code'],r['day']) in keys and r not in picks]
    return picks

if __name__=='__main__':
    with ThreadPoolExecutor(3) as pool:list(pool.map(extract,selection()))
