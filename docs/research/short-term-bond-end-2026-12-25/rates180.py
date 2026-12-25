"""Supplemental diagnostics, not used for signal decisions."""
import gzip
import io
import pandas as pd
import numpy as np
from capture import HERE,MARKET,Request,urlopen,json,hashlib
from study180 import tape
RATES=HERE/'rates.json.gz'

def capture():
    frames=[]
    hashes={}
    for y in (2024,2025,2026):
        url=('https://home.treasury.gov/system/files/276/yield-curve-rates-1990-2024.csv' if y==2024 else
            f'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{y}/all?type=daily_treasury_yield_curve&field_tdr_date_value={y}&page&_format=csv')
        raw=urlopen(Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=30).read()
        hashes[url]=hashlib.sha256(raw).hexdigest()
        f=pd.read_csv(io.BytesIO(raw),encoding='utf-8-sig')
        f.index=pd.to_datetime(f.Date,format='%m/%d/%y' if y==2024 else '%m/%d/%Y').dt.strftime('%F')
        frames.append(f[['2 Yr','10 Yr','20 Yr']])
    df=pd.concat(frames).sort_index().loc['2002-07-01':'2026-10-31']
    assert df.index.is_unique and len(df)>5900
    payload=dict(hashes=hashes,rows=json.loads(df.to_json(orient='index')))
    RATES.write_bytes(gzip.compress(json.dumps(payload).encode(),mtime=0))

def check(key,rows,term,rates):
    def delta(t):
        val=[rates.get(t[d],{}).get(term) for d in ['buy','sell']]
        return 100*(val[1]-val[0]) if None not in val else np.nan
    missing=[]
    records=[]
    for r in rows:
        vals=[delta(t) for t in [r['main']]+r['control']]
        if not np.isfinite(vals).all():
            missing.append(r['month'])
            continue
        records.append([r['month'],vals[0],np.mean(vals[1:]),r['main']['gross']])
    f=pd.DataFrame(records,columns=['month','change','control','etf'])
    def report(x):
        return dict(n=len(x),mean_bp=x.change.mean(),ctrl_bp=x.control.mean(),
                    gap_bp=(x.change-x.control).mean(),corr=x.change.corr(x.etf))
    return dict(term=term,missing=missing,all=report(f),recent=report(f[f.month>='2019-01']))

def diagnostic(k,rows):
    x=[r['main'] for r in rows]
    a=tape(k)[0]
    gross=np.array([z['gross'] for z in x])
    exit_values=np.array([a.loc[z['sell'],'cl']/a.loc[z['buy'],'cl'] if z['filled'] else 0. for z in x])
    # Sum_i [gross_i - f * (exit_value_i + 1)] / (1+f) = 0 for filled trades.
    fee=gross.sum()/(exit_values.sum()+sum(z['filled'] for z in x))
    return dict(break_even_bp=fee*10000)

def attribution(rows):
    # Bridge with delayed purchase only. Pure accounting, no standalone strategy.
    a=tape('TLT')[0]
    x=[]
    for r in rows:
        t,l=r['main'],r['late']
        assert t['filled'] and l['filled'] and l['buy']<=t['sell']
        cash=a.loc[l['buy']:t['sell'],'cash'].iloc[1:].sum()
        bridge=(a.loc[t['sell'],'cl']+cash)/a.loc[l['buy'],'op']-1
        x.append([t['gross'],bridge-t['gross'],l['gross']-bridge,l['gross']])
    return dict(zip(['initial','entry_effect','exit_effect','late'],np.mean(x,axis=0)*1e4))

if __name__=='__main__':
    if not RATES.exists(): capture()
    rates=json.load(gzip.open(RATES))['rows']
    trades=json.load(gzip.open(HERE/'trades.json.gz'))
    out={k:diagnostic(k,rows) for k,rows in trades.items()}
    for k,term in [('TLT','20 Yr'),('IEF','10 Yr'),('SHY','2 Yr')]:
        out[k].update(check(k,trades[k],term,rates))
    out['TLT']['bridge']=attribution(trades['TLT'])
    (HERE/'check.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
    print(out)
