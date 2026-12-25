"""Cache the ten predetermined HKEX PDFs locally for manual field/scale verification."""
from panel184 import HERE,pd,select,hashlib,Path
from pypdf import PdfReader
import time, subprocess
CACHE=Path('/tmp/L184pdf')
CACHE.mkdir(exist_ok=True)
def sample():
    return select(pd.read_csv(HERE/'signals.csv',dtype={'code':str,'news':str}))
def get(r):
    path=CACHE/(r.news+'.pdf')
    assert r.path.startswith('/listedco/')
    if not path.exists():
        time.sleep(.7)
        data=subprocess.check_output(['curl','-A','Mozilla/5.0','--compressed','-fsSL','--retry','2',
                                      '--max-time','35','https://www1.hkexnews.hk'+r.path])
        assert data.startswith(b'%PDF')
        path.write_bytes(data)
    dest=path.with_suffix('.txt')
    if not dest.exists():
        pdf=PdfReader(path)
        dest.write_text('\f'.join(p.extract_text() for p in pdf.pages[:14]))
    print(r.news,r.code,r.report_period,r.currency,r.value,flush=True)

if __name__=='__main__':
    for r in sample().itertuples():
        try:get(r)
        except Exception as exc: print('unresolved',r.news,str(exc),flush=True)
