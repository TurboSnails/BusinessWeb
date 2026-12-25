"""Post-hoc Yahoo comparison on the ten best matched days of S and R and gross moves above 30% in absolute value.
This does not change the eligibility rules or the four test results."""
from panel184 import pd,np,HERE,Path,hashlib,json,read,CUT
import subprocess,time
from datetime import datetime,timezone,timedelta

def get(rows):
    root=Path('/tmp/L184quotes')
    root.mkdir(exist_ok=True)
    day=lambda s: int(pd.Timestamp(s,tz='Asia/Hong_Kong').timestamp())
    out=[]
    for r in rows.itertuples():
        assert pd.Timestamp(r.exit)<CUT
        lo,hi=day(r.buy),day(r.exit)+86400
        symbol=f'{int(r.code):04d}.HK'
        url=f'https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?period1={lo}&period2={hi}&interval=1d'
        path=root/hashlib.sha256(url.encode()).hexdigest()
        info=dict(code=r.code,day=r.day,buy=r.buy,exit=r.exit,rule=r.rule,url=url)
        try:
            if not path.exists():
                time.sleep(1.1)
                data=subprocess.check_output(['curl','--compressed','-A','Mozilla/5.0','-fsSL','--max-time','20','--retry','1',url])
                assert json.loads(data)['chart']['result']
                path.write_bytes(data)
            data=path.read_bytes()
            z=json.loads(data)['chart']['result'][0]
            assert z['meta']['symbol']==symbol and z['meta']['currency']=='HKD'
            days=[datetime.fromtimestamp(d,timezone(timedelta(hours=8))).date().isoformat() for d in z['timestamp']]
            q=z['indicators']['quote'][0]
            adj=z['indicators']['adjclose'][0]['adjclose']
            info['sha']=hashlib.sha256(data).hexdigest()
            for x in ('buy','exit'):
                i=days.index(info[x])
                assert q['volume'][i]>0
                info[x+'_open']=q['open'][i]
                info[x+'_adj']=q['open'][i]*adj[i]/q['close'][i]
            info['gross']=info['exit_adj']/info['buy_adj']-1
        except Exception as e:
            info['missing']=type(e).__name__
        out.append(info)
        print(r.code,r.day,info.get('gross'),flush=True)
    (HERE/'quotes.json').write_text(json.dumps(out,indent=2)+'\n')

def winners(v):
    picks=[]
    for k in ('S','R'):
        q=v[v[k] & (v.n>0)]
        days=q.groupby('day').main.mean().nlargest(10).index
        picks.append(q[q.day.isin(days)].assign(rule=k))
    wins=pd.concat(picks)
    extra=v[(v.gross0.abs()>.30)&~v.index.isin(wins.index)].assign(rule='extreme')
    return pd.concat([wins,extra])

def run():
    v=pd.read_csv(HERE/'events.csv',dtype={'code':str})
    y=winners(v)
    assert y.status0.eq(0).all()
    # Compare with actual simulated sale if the planned sale fell on a suspension.
    trades=pd.read_csv(HERE/'orders.csv.gz',dtype={'code':str}).drop_duplicates(['day','code'])
    y=y.merge(trades[['day','code','sell']],on=['day','code'],how='left',validate='1:1')
    y['exit']=y.sell.fillna(y.exit)
    get(y)

if __name__=='__main__':run()
