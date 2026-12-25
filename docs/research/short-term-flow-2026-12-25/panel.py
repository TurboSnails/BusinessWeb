"""L-164. Reconstruct historical ETF shares and proportional total returns without using future split gaps."""
import gzip
import json
from pathlib import Path
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
QUOTES = HERE.parent / 'etf-adjust-audit-2026-11-30' / 'inputs-raw.json.gz'
SHARES = HERE.parents[2] / 'data-raw/etf-flow-signal-cn/derived/shares.csv.gz'
# One instrument per named exposure. The list of funds itself is retrospective.
CODES = sorted("""
159928 159939 512010 512070 512200 512400 512660 512800 512880 512980
512170 512480 512690 512720 515050 515030 515210 515220 515790 515880
515980 516150 516160 516510 516520 516750 562500 159611 159667 159698
159732 159755 159766 159851 159865 159869 159870 159883 159992 560080
159565 159326 159206
""".split())


def adjust(bars, shares, actions, dates):
    b = pd.DataFrame(bars, columns=['date','open','close','high','low']).set_index('date')
    assert b.index.is_unique and b.index.is_monotonic_increasing
    s = shares.reindex(dates)
    # Splits change T shares, then affect the next quote. Do not infer splits from price movements.
    splits = pd.Series(1., index=b.index)
    multiplier = pd.Series(1., index=dates)
    for x in actions['splits']:
        day = x['date']
        if day < dates[0] or day <= b.index[0]:
            continue
        before, after = map(float, x['ratio'].split(':'))
        if day in multiplier.index:
            multiplier.loc[day] *= after / before
        i = b.index.searchsorted(day, side='right')
        if i < len(b):
            splits.iloc[i] *= after / before
    cash = pd.Series(0., index=b.index)
    for x in actions['dividends']:
        day = x['ex']
        if day >= dates[0] and day <= b.index[-1]:
            assert day in b.index
            cash.loc[day] += x['per10']/10
    prev = b.close.shift() / splits - cash
    factor = b.close / prev
    if not factor.loc[dates[0]:].dropna().between(.78,1.22).all():
        raise ValueError(factor.loc[dates[0]:].dropna().agg(['min','max']))
    # Anchor to first quote inside the common sample. Adjusted price before that is never used.
    factor = factor.reindex(dates)
    close = factor.fillna(1.).cumprod().where(b.close.reindex(dates).notna())
    op = close * (b.open / b.close).reindex(dates)
    units = s / multiplier.cumprod()
    # At the split close the fund is still quoted per old share.
    size = s / multiplier * b.close.reindex(dates)
    return dict(open=op, close=close, shares=units, size=size,
                gap=(b.open / prev - 1).reindex(dates), actual=b.open.reindex(dates))


def load():
    raw = json.loads(gzip.decompress(QUOTES.read_bytes()))
    shares = pd.read_csv(SHARES, dtype={'code':str})
    shares = shares[shares.code.isin(CODES)].pivot(index='date',columns='code',values='shares')
    dates = pd.Index([r[0] for r in raw['kline']['510300_fqt0'] if r[0] >= '2016-12-01'])
    assert dates[-1] == '2026-11-27' and dates.is_unique and dates.is_monotonic_increasing
    panels = {}
    for c in CODES:
        fields = adjust(raw['kline'][c+'_fqt0'], shares[c], raw['fhsp'][c], dates)
        for k,x in fields.items():
            panels.setdefault(k,{})[c] = x
    return {k:pd.DataFrame(v,index=dates) for k,v in panels.items()}


def factors(p):
    c, s = p['close'], p['shares']
    r = c.pct_change(fill_method=None)
    df = s.pct_change(fill_method=None)
    f = s.pct_change(5,fill_method=None)
    mom = c.pct_change(5,fill_method=None)
    vol = r.rolling(20).std()
    eligible = (c.notna().cumsum() >= 60) & (p['size'].rolling(20).median() >= 2e8)
    eligible &= df.rolling(5).count().eq(5) & vol.notna() & mom.notna() & np.isfinite(f)
    return eligible, f, mom, vol, np.sign(df).rolling(5).mean()


if __name__ == '__main__':
    p = load()
    ok,*_ = factors(p)
    print(ok.sum(axis=1).groupby(ok.index.str[:4]).agg(['min','median','max']))
    for c in CODES:
        o = p['open'][c].dropna()
        missing = p['open'].loc[o.index.min():,c].isna()
        if missing.any():
            print(c,list(missing[missing].index)[:12])
