"""Deterministic 1-in-8 PDF audit plus a cache for manual cross-checks."""
from fetch185 import CACHE,HERE,hashlib,json,time,subprocess,re,keep,gzip
from concurrent.futures import ThreadPoolExecutor
from pypdf import PdfReader
import logging, os
logging.disable(logging.WARNING)

def chosen(key):
    return int(hashlib.sha256(key.encode()).hexdigest()[:2],16)<32

def take(r):
    key=r['id']
    f=CACHE/(key+'.pdf')
    text=f.with_suffix('.txt')
    if text.exists():return
    try:
        if not f.exists():
            assert re.fullmatch('finalpage/[0-9-]+/[0-9]+.PDF',r['path'],re.I)
            time.sleep(1.2)
            raw=subprocess.check_output(['curl','--max-time','25','--retry','1','-fsSL','-A','Mozilla/5.0',
                                           'https://static.cninfo.com.cn/'+r['path']])
            assert raw.startswith(b'%PDF')
            f.write_bytes(raw)
        doc=PdfReader(f)
        text.write_text('\n'.join(p.extract_text() for p in doc.pages[:6]))
        print('ok',key,flush=True)
    except Exception as exc:print('unresolved',key,str(exc)[:85],flush=True)

def rows():
    if (HERE/'titles.json.gz').exists():
        return [r for g in json.loads(gzip.decompress((HERE/'titles.json.gz').read_bytes())) for r in g['rows']]
    return [dict(id=r['announcementId'],title=re.sub(r'</?em>|\s','',r['announcementTitle']),path=r['adjunctUrl'])
            for p in sorted(CACHE.glob('index*.json')) for r in json.loads(p.read_bytes())['announcements']]

if __name__=='__main__':
    seen=set()
    for n in range(160):
        final=(HERE/'titles.json.gz').exists()
        a={r['id']:r for r in rows() if keep(r['title']) and chosen(r['id']) and r['id'] not in seen}
        with ThreadPoolExecutor(2) as pool:list(pool.map(take,a.values()))
        seen.update(a)
        if final:break
        time.sleep(6)
