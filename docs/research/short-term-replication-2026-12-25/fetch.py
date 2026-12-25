"""External equal-weight series used only as aggregate triggers. Preserve snapshot."""
import gzip
from pathlib import Path
import json
from urllib.request import Request,urlopen
from datetime import datetime
from zoneinfo import ZoneInfo

HERE=Path(__file__).resolve().parent


def get(url):
    with urlopen(Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=35) as f:
        return json.load(f)


def fetch():
    urls=[]
    cn={}
    for a,b in [('20131231','20171231'),('20180101','20211231'),('20220101','20261127')]:
        url=f'https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=932535&startDate={a}&endDate={b}'
        urls.append(url)
        for r in get(url)['data']:
            assert str(r['indexCode'])=='932535'
            day=datetime.strptime(str(r['tradeDate']),'%Y%m%d').date().isoformat()
            assert day not in cn
            cn[day]=float(r['close'])
    print('CSI',len(cn),min(cn),max(cn),flush=True)
    for domain in ['query2','query1']:
        url=f'https://{domain}.finance.yahoo.com/v8/finance/chart/RSP?period1=1041379200&period2=1796083200&interval=1d&events=div%2Csplit'
        try:
            data=get(url)['chart']['result'][0]
            break
        except Exception as err:
            print(str(err),flush=True)
    else:
        raise ValueError('No RSP data')
    urls.append(url)
    assert data['meta']['symbol']=='RSP'
    us={datetime.fromtimestamp(t,ZoneInfo('America/New_York')).date().isoformat():c
        for t,c in zip(data['timestamp'],data['indicators']['adjclose'][0]['adjclose'],strict=True)}
    print('RSP',len(us),min(us),max(us),flush=True)
    assert len(us)>5600 and len(cn)>3000 and min(cn.values())>0 and min(us.values())>0
    payload=dict(urls=urls,CSI=cn,RSP=us)
    (HERE/'indices.json.gz').write_bytes(gzip.compress(json.dumps(payload,sort_keys=True).encode(),mtime=0))


if __name__=='__main__':
    fetch()
