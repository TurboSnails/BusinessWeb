"""Historical announcement titles from public CNINFO search, through 2023-08-11."""
import json,re,time,gzip,hashlib,subprocess,os
from pathlib import Path
from datetime import datetime,timezone,timedelta
from urllib.parse import urlencode
HERE=Path(__file__).resolve().parent
CACHE=Path(os.getenv('L185_CACHE','/tmp/L185'))
CACHE.mkdir(exist_ok=True)
URL='https://www.cninfo.com.cn/new/hisAnnouncement/query'
def page(y,n):
    file=CACHE/f'index{y}_{n}.json'
    if file.exists():return file.read_bytes()
    post=dict(pageNum=n,pageSize=30,column='szse',tabName='fulltext',plate='',stock='',category='',trade='',
              seDate=f'{y}-01-01~'+min(f'{y}-12-31','2023-08-11'),sortName='',sortType='',isHLtitle='true',
              searchkey='首次回购')
    for delay in [2.2,8,35,90,180]:
        time.sleep(delay)
        try:
            raw=subprocess.check_output(['curl','--max-time','30','--compressed','-fsSL','-A','Mozilla/5.0',
                                         '-d',urlencode(post),URL])
            assert json.loads(raw)['announcements']
            file.write_bytes(raw)
            return raw
        except Exception as e:print(y,n,repr(e),flush=True)
    raise ValueError(file)

def keep(title):
    return bool(re.search('首次.{0,18}回购|回购.{0,12}首次实施',title) and
                not re.search('授予|限[制售]|激励|注销|解锁|解除|离职|意见|回复|说明书|核查|质押|更正|补充|修订|债券|回售|增持计划|发行股票|员工持股计划实施|子公司',title))

def readrows():
    return [r for p in sorted(CACHE.glob('titles_*.json')) for r in json.loads(p.read_text())['rows']]

def run():
    chunks=[]
    for y in range(2019,2024):
        rows,sha=[],[]
        for n in range(1,80):
            raw=page(y,n)
            z=json.loads(raw)
            if n==1:total=z['totalAnnouncement']
            assert total==z['totalAnnouncement']
            sha.append(hashlib.sha256(raw).hexdigest())
            for r in z['announcements']:
                title=re.sub(r'</?em>|\s','',r['announcementTitle'])
                date=datetime.fromtimestamp(r['announcementTime']/1000,timezone(timedelta(hours=8))).date().isoformat()
                assert int(date[:4])==y and date<='2023-08-11'
                rows.append(dict(code=r['secCode'],date=date,title=title,id=r['announcementId'],path=r['adjunctUrl']))
            print(y,n,len(rows),total,flush=True)
            if len(rows)>=total:break
        assert len(rows)==total
        item=dict(year=y,sha=sha,rows=rows)
        print('year',y,total,len({r['id'] for r in rows}),sum(keep(r['title']) for r in rows),flush=True)
        (CACHE/f'titles_{y}.json').write_text(json.dumps(item,ensure_ascii=False))
        chunks.append(item)
    (HERE/'titles.json.gz').write_bytes(gzip.compress(json.dumps(chunks,ensure_ascii=False).encode(),mtime=0))
if __name__=='__main__':run()
