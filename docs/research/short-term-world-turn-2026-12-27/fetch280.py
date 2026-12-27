"""Rebuild archived fund and index day bars; research uses local snapshots."""
import json,sys,subprocess,hashlib,gzip,time
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

HERE=Path(__file__).resolve().parent
MARKETS={
'CN':('510300.SS','000001.SS','XSHG'),
'HK':('2800.HK','^HSI','XHKG'),
'TW':('0050.TW','^TWII','XTAI'),
'JP':('1306.T','^N225','XTKS'),
'KR':('069500.KS','^KS11','XKRX'),
'AU':('STW.AX','^AXJO','XASX'),
'UK':('ISF.L','^FTSE','XLON'),
'DE':('EXS1.DE','^GDAXI','XETR'),
'FR':('CAC.PA','^FCHI','XPAR'),
'CH':('CSSMI.SW','^SSMI','XSWX'),
'CA':('XIU.TO','^GSPTSE','XTSE'),
'IN':('NIFTYBEES.NS','^NSEI','XBOM')}
def download(symbol):
    path=cache/(symbol+'.json')
    url='https://query1.finance.yahoo.com/v8/finance/chart/'+symbol.replace('^','%5E')+'?period1=1009843200&period2=1796083200&interval=1d&events=div%2Csplit%2CcapitalGains'
    if not path.exists():
        for n in range(3):
            time.sleep(.55)
            req=url.replace('query1','query2' if n%2 else 'query1')
            try:
                blob=subprocess.check_output(['curl','-fsSL','--compressed','--max-time','60','-A','Mozilla/5.0',req])
                assert json.loads(blob)['chart']['result']
                path.write_bytes(blob)
                break
            except Exception as e:
                print(symbol,str(e)[:80],flush=True)
        if not path.exists():return symbol,None
    raw=path.read_bytes()
    s=json.loads(raw)['chart']['result'][0]
    meta=s['meta']
    assert symbol==meta['symbol']
    z=ZoneInfo(meta['exchangeTimezoneName'])
    def day(t):return datetime.fromtimestamp(t,z).date().isoformat()
    q=s['indicators']['quote'][0]
    adj=s['indicators'].get('adjclose',[{}])[0].get('adjclose')
    fund=symbol in [v[0] for v in MARKETS.values()]
    bars={}
    for i,t in enumerate(s['timestamp']):
        d=day(t)
        if d>'2026-11-27':continue
        assert d not in bars
        bars[d]=[q[k][i] for k in ['open','close','high','low','volume']]+[adj[i]] if fund else q['close'][i]
    actions={kind:{day(v['date']):v.get('amount',v.get('splitRatio')) for v in group.values() if day(v['date'])<='2026-11-27'} for kind,group in s.get('events',{}).items()}
    print(symbol,meta['currency'],len(bars),min(bars),max(bars),len(actions.get('dividends',{})),actions.get('splits',{}),flush=True)
    return symbol,dict(url=url,hash=hashlib.sha256(raw).hexdigest(),unit=meta['currency'],zone=str(z),actions=actions,bars=bars)

def write(name,data):
    (HERE/(name+'.json.gz')).write_bytes(gzip.compress(json.dumps(data,separators=(',',':')).encode(),mtime=0))

if __name__=='__main__':
    if sys.argv[1]=='calendar':
        import exchange_calendars as ec
        dates={}
        for _,_,code in MARKETS.values():
            try:
                days=ec.get_calendar(code,start='2002-01-01',end='2026-11-27').sessions.strftime('%F').tolist()
                dates[code]=days
                print(code,len(days),flush=True)
            except Exception as ex:print(code,str(ex))
        write('calendar',{'version':ec.__version__,'days':dates})
    else:
        cache=Path(sys.argv[1])
        cache.mkdir(exist_ok=True,parents=True)
        with ThreadPoolExecutor(max_workers=3) as pool:
            bars=dict(pool.map(download,[v[j] for j in range(2) for v in MARKETS.values()]))
        write('markets',bars)
