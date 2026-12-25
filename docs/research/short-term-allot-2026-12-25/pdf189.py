"""Verify a deterministic sample of original CNINFO issue terms from public PDFs."""
from fetch189 import *
from pypdf import PdfReader
import logging
logging.disable(logging.WARNING)
def sample():
    x=json.load(gzip.open(HERE/'issues.json.gz'))['rows']
    return [r for r in x if not r['SECURITY_CODE'].startswith('404') and chosen(r['SECURITY_START_DATE'][:10])]
def match(rows):
    matched={}
    for e in sample():
        code=e['CONVERT_STOCK_CODE']
        d=e['SECURITY_START_DATE'][:10]
        lo=(datetime.fromisoformat(d)-timedelta(days=5)).date().isoformat()
        cand=[r for r in rows if r['code']==code and lo<=r['date']<=d and '债券发行公告' in r['title']]
        if cand:matched[e['SECURITY_CODE']]=min(cand,key=lambda x:(x['date'],x['id']))
    return matched
def interim():
    rows=[]
    for f in CACHE.iterdir():
        if len(f.name)!=64:continue
        for a in json.loads(f.read_bytes()).get('announcements',[]) or []:
            d=datetime.fromtimestamp(a['announcementTime']/1000,timezone(timedelta(hours=8))).date().isoformat()
            rows.append(dict(date=d,code=a['secCode'],id=a['announcementId'],path=a['adjunctUrl'],
                       title=re.sub(r'</?em>|\s','',a['announcementTitle'])))
    return match(rows)
def extract(r):
    assert re.fullmatch('finalpage/[0-9-]+/[0-9]+.PDF',r['path'],re.I)
    file=CACHE/(r['id']+'.pdf')
    text=file.with_suffix('.txt')
    if not text.exists():
        if not file.exists():
            time.sleep(1.2)
            b=subprocess.check_output(['curl','--retry','1','-fsSL','--max-time','24','-A','Mozilla/5.0','https://static.cninfo.com.cn/'+r['path']])
            assert b.startswith(b'%PDF')
            file.write_bytes(b)
        doc=PdfReader(file)
        text.write_text(''.join(p.extract_text() for p in doc.pages[:8]))
    return re.sub(r'\s+|,|，','',text.read_text())
def run():
    seen=set()
    from concurrent.futures import ThreadPoolExecutor
    def one(item):
        k,r=item
        try:print(k,r['id'],len(extract(r)),flush=True)
        except Exception as exc:print(k,'error',repr(exc)[:90],flush=True)
    for _ in range(180):
        done=(HERE/'titles.json.gz').exists()
        found=match(json.load(gzip.open(HERE/'titles.json.gz'))['rows']) if done else interim()
        pending=[(k,v) for k,v in found.items() if v['id'] not in seen]
        with ThreadPoolExecutor(2) as pool:list(pool.map(one,pending))
        seen.update(r['id'] for k,r in pending)
        if done:break
        time.sleep(5)
if __name__=='__main__':run()
