"""Save independent quotes for the ETF price check, no adjusted closes."""
import json,gzip,hashlib,subprocess,time
from datetime import datetime,timezone
from fetch187 import HOME,TMP
def req(file,url):
    p=TMP/file
    if not p.exists():
        time.sleep(.55)
        b=subprocess.check_output(['curl','-A','Mozilla/5.0','-fsSL','--max-time','25','--retry','2',url])
        assert json.loads(b)
        p.write_bytes(b)
    b=p.read_bytes()
    return json.loads(b),dict(url=url,sha256=hashlib.sha256(b).hexdigest())
def run():
    TMP.mkdir(exist_ok=True)
    feed={}
    for code in ['0050','0051']:
        url=f'https://query1.finance.yahoo.com/v8/finance/chart/{code}.TW?period1=1136073600&period2=1796083200&interval=1d&events=div%2Csplits'
        a,meta=req(code+'.json',url)
        z=a['chart']['result'][0]
        assert z['meta']['symbol']==code+'.TW'
        q=z['indicators']['quote'][0]
        day=lambda t:datetime.fromtimestamp(t,timezone.utc).date().isoformat()
        # This Yahoo snapshot contains original 0050 quotes through Dec 2013.
        # Prices drop by a factor of four on 2014-01-02 only in that feed.
        adjusted_from='2014-01-02'
        if code=='0050':
            i=[day(t) for t in z['timestamp']].index(adjusted_from)
            assert .20<q['close'][i]/q['close'][i-1]<.30
        adjust=lambda d:4 if code=='0050' and adjusted_from<=d<'2025-06-11' else 1
        keep=lambda d:d>='2010' and d[5:7]<='03'
        prices={}
        for i,t in enumerate(z['timestamp']):
            d=day(t)
            if keep(d) and q['close'][i] and q['volume'][i]:
                prices[d]=[round(q[k][i]*adjust(d),4) for k in ['open','close']]
        dist={day(v['date']):round(v['amount']*adjust(day(v['date'])),4)
              for v in z['events']['dividends'].values() if keep(day(v['date']))}
        feed[code]=dict(meta=meta,prices=prices,dividends=dist,splits=z['events'].get('splits',{}))
        print(code,len(prices),dist)
    for code in ['510300','510500']:
        prices={}
        sources=[]
        for year in range(2014,2017):
            url=f'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh{code},day,{year}-01-01,{year}-03-31,100,'
            z,meta=req(f'{code}-{year}.json',url)
            for r in z['data']['sh'+code]['day']:
                prices[r[0]]=[float(r[1]),float(r[2])]
            sources.append(meta)
        feed[code]=dict(meta=sources,prices=prices)
        print(code,len(prices))
    (HOME/'crossfeed.json.gz').write_bytes(gzip.compress(json.dumps(feed,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':run()
