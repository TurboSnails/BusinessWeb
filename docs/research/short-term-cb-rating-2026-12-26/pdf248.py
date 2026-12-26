"""Only ordinary issuer result notices. Store hashes and compact labels, not reports."""
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from fetch248 import HERE, CACHE, f

def candidates():
    companies={r['CONVERT_STOCK_CODE'] for r in f.read(f.SNAP)['cb_list'] if r['LISTING_DATE'] and not r['SECURITY_CODE'].startswith('404')}
    meta=HERE/'search4.json.gz'
    if meta.exists():
        rows=[v for part in f.read(meta) for v in part['rows']]
    else:
        rows=[]
        for file in CACHE.glob('*.json'):
            for v in json.loads(file.read_bytes())['announcements'] or []:
                rows.append({'stock':v['secCode'],'title':re.sub(r'</?em>|\s','',''.join(v['announcementTitle'])),'id':v['announcementId'],'path':v['adjunctUrl']})
    selected={}
    for v in rows:
        t=v['title']
        if v['stock'] in companies and all(w in t for w in ['跟踪','评级','结果']) and re.search('转债|可转|转换公司',t) and not re.search('意见|更正|补充|修订|核查|受托管理|可交换',t) and re.fullmatch(r'finalpage/[0-9-]+/\d+\.pdf',v['path'],re.I):
            selected[v['id']]=v
    return sorted(selected.values(),key=lambda r:r['id'])

def get(v):
    dest=CACHE/(v['id']+'.txt')
    if dest.exists():return
    try:
        time.sleep(.42)
        p=f.load(f.PDF+v['path'])
        return p
    except ValueError:print('unavailable',v['id'],flush=True)

def main():
    import pymupdf
    done=set()
    while True:
        full=(HERE/'search4.json.gz').exists()
        data=[v for v in candidates() if v['id'] not in done]
        print('queued',len(data),'done',len(done),'full',full,flush=True)
        with ThreadPoolExecutor(5) as pool:
            for v,p in zip(data,pool.map(get,data),strict=True):
                done.add(v['id'])
                if p:
                    with pymupdf.open(p) as doc:
                        text=''.join(page.get_text() for page in list(doc)[:5])
                        (CACHE/(v['id']+'.txt')).write_text(re.sub(r'\s+','',text))
                if len(done)%100==0:print(len(done),flush=True)
        if full: break
        time.sleep(4)

if __name__=='__main__':main()
