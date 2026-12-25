"""Diagnostic only. An alternative, point-in-time name filter including funds no longer quoted."""
import gzip
import json
import numpy as np
import pandas as pd
from panel import SHARES, QUOTES, HERE, factors
from rotation import KEYS, scores, inference

IN = r'银行|证券|券商|非银|保险|医疗|医药|中药|创新药|疫苗|生物|健康|消费|酒|食品|饮料|养殖|农业|农牧|军工|国防|航天|卫星|煤炭|钢铁|有色|稀土|化工|建材|建筑|机械|地产|制造|旅游|电力|电网|能源|光伏|电池|汽车|车联网|家电|传媒|游戏|通信|软件|科技|电子|芯片|半导体|计算机|人工智|云计算|机器人|数字|数据|5G|AI'
OUT = r'港|恒|海外|国际|全球|标普|纳指|纳斯|美国|亚太|东南亚|日经|日本|德国|韩国|越南|英国|欧洲|跨境|沪深港|中概|债|期货|商品|黄金|货币|香港|沙特|QDII|油气'


def raw_prices(code):
    raw = SHARES.parents[1]/'raw'
    for source in ['em-kline','sina-kline']:
        path = raw/source/(code+'.json.gz')
        if not path.exists():
            continue
        rows = json.loads(gzip.decompress(path.read_bytes()) or b'null')
        if source == 'em-kline':
            rows = ((rows or {}).get('data') or {}).get('klines') or []
            quotes = {x[:10]:float(x.split(',')[1]) for x in rows}
        else:
            quotes = {x['day'][:10]:float(x['close']) for x in rows or []}
        if quotes:
            return quotes, source


def load_outside():
    raw = json.loads(gzip.decompress(QUOTES.read_bytes()))
    exclude = {k.split('_')[0] for k in raw['kline']}
    dates = pd.Index([r[0] for r in raw['kline']['510300_fqt0'] if r[0] >= '2016-12-01'])
    f = pd.read_csv(SHARES,dtype={'code':str})
    f = f[(~f.code.isin(exclude)) & f.date.isin(dates)].copy()
    f['use'] = f.name.str.contains(IN,na=False) & ~f.name.str.contains(OUT,na=False)
    quotes, source = {}, {}
    for c in sorted(f.code[f.use].unique()):
        result = raw_prices(c)
        if result:
            quotes[c],source[c] = result
    close = pd.DataFrame(quotes,index=dates).astype(float)
    close = close.where(close>0)
    s = f.pivot(index='date',columns='code',values='shares').reindex_like(close)
    use = f.pivot(index='date',columns='code',values='use').reindex_like(close).eq(True)
    return close,s,use,source


def diagnostic(c,s,use,source):
    ok,f,r,v,streak = factors(dict(close=c,shares=s,size=c*s))
    change = c.ffill().pct_change(fill_method=None)
    safe = (s/s.shift()).ge(2/3) & (s/s.shift()).le(1.5) & change.abs().le(.23)
    ok &= use & safe.rolling(20).min().eq(1) & c.notna().rolling(6).min().eq(1)
    dates = ok.index[(ok.sum(axis=1)>=12) & (ok.index>='2020-01-01') & (ok.index<=ok.index[-8])]
    assert len(dates)>250
    a = scores(*(x.where(ok).loc[dates] for x in (f,r,v,streak)))
    adjusted = (1+change.where(change.abs()<=.23,0.)).cumprod()
    entry = c.shift(-2).notna()
    g = (adjusted.shift(-7)/adjusted.shift(-2)-1).where(entry,0.)
    loss = g.mask(entry & c.shift(-7).isna(), -1.)
    pool = g.where(ok).loc[dates].mean(axis=1)
    stats = {}
    for k in KEYS[1:]:
        chosen = a[k].rank(axis=1,ascending=False,method='first')<=4
        assert chosen.sum(axis=1).eq(4).all()
        x = g.loc[dates].where(chosen).mean(axis=1)
        diff = x-pool
        stats[k] = dict(mean=x.mean(),edge=diff.mean(),loss_edge=(loss.loc[dates].where(chosen).mean(axis=1)-pool).mean(),
                        missing=int((chosen & ~entry.loc[dates]).sum().sum()),
                        no_exit=int((chosen & entry.loc[dates] & c.shift(-7).loc[dates].isna()).sum().sum()),
                        by_year=diff.groupby(dates.str[:4]).mean().to_dict(),t=inference(diff)['t'])
    active = list(ok.loc[dates].columns[ok.loc[dates].any()])
    return dict(signals=len(dates),start=dates[0],end=dates[-1],codes=len(active),
                fallback=sum(source[k]=='sina-kline' for k in active), median_size=ok.loc[dates].sum(axis=1).median(),
                ends_before_cutoff=int(c[active].iloc[-1].isna().sum()), pool=pool.mean(),stats=stats)


if __name__ == '__main__':
    out = diagnostic(*load_outside())
    (HERE/'outside.json').write_text(json.dumps(out,indent=2,allow_nan=False,default=lambda v:v.item())+'\n')
