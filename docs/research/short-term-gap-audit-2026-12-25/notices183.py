"""Publication metadata only. Do not infer a point-in-time trading feed from a current index."""
from pathlib import Path
import csv,gzip,hashlib,json,time,subprocess
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict,Counter
HERE=Path(__file__).resolve().parent
DEST=HERE/'notices.json.gz'
BASE='https://np-anotice-stock.eastmoney.com/api/security/ann'
def download(url):
    for n in range(3):
        try:
            time.sleep(.4+2*n)
            a=subprocess.check_output(['curl','--compressed','-A','Mozilla/5.0','-fsSL','--max-time','22',url])
            return json.loads(a)['data'],hashlib.sha256(a).hexdigest()
        except Exception:
            if n==2:raise

def batch(rows):
    codes=sorted(set(x['code'] for x in rows))
    lo=min(x['announce_date'] for x in rows)
    hi=max(x['announce_date'] for x in rows)
    url=BASE+'?sr=-1&page_size=100&ann_type=A&f_node=1&stock_list='+','.join(codes)+'&begin_time='+lo+'&end_time='+hi
    cache=Path('/tmp/filings183')
    cache.mkdir(exist_ok=True)
    path=cache/(hashlib.sha256(url.encode()).hexdigest()+'.json')
    if path.exists(): return json.loads(path.read_text())
    out=[]
    pages=[]
    for pn in range(1,51):
        data,sha=download(url+f'&page_index={pn}')
        if pn==1: total=int(data['total_hits'])
        assert int(data['total_hits'])==total and int(data['page_index'])==pn
        pages.append(sha)
        for doc in data['list']:
            stocks=sorted(set(t['stock_code'] for t in doc['codes'])&set(codes))
            assert stocks and lo<=doc['notice_date'][:10]<=hi
            out.append([stocks,doc['art_code'],doc['notice_date'][:10],doc.get('eiTime'),doc['title'],[t['column_name'] for t in (doc.get('columns') or [])]])
        if len(out)==total:break
    assert len(out)==total and len(set(r[1] for r in out))==total
    record=dict(url=url,sha=pages,docs=out)
    path.write_text(json.dumps(record,ensure_ascii=False))
    print(lo,hi,len(codes),len(rows),total,flush=True)
    return record

def run():
    groups=defaultdict(list)
    for r in csv.DictReader(open(HERE/'roster.csv')):
        d=r['announce_date']
        groups[(d[:4],(int(d[5:7])-1)//3)].append(r)
    todo=[v[i:i+30] for v in groups.values() for i in range(0,len(v),30)]
    with ThreadPoolExecutor(3) as pool: data=list(pool.map(batch,todo))
    DEST.write_bytes(gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))

if __name__=='__main__':run()
