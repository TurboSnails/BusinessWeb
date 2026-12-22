"""数据层：只做读取、截止到 2026-11-30、日收益构造。所有原始文件在 /private/tmp/bwrb/us/raw 与仓库 data-raw。"""
import json, io, zipfile, calendar, datetime as dt
from pathlib import Path
from zoneinfo import ZoneInfo
import numpy as np, pandas as pd

REPO = Path(__file__).resolve().parents[4]
RAW = Path('/private/tmp/bwrb/us/raw')
CUT = pd.Timestamp('2026-11-30')
NY = ZoneInfo('America/New_York')

def fred(s):
    d = pd.read_csv(RAW / f'fred_{s}.csv', index_col=0, parse_dates=True).iloc[:, 0]
    return pd.to_numeric(d, errors='coerce').dropna().loc[:CUT]

def yahoo(name):
    r = json.load(open(RAW / f'y_{name}.json'))['chart']['result'][0]
    ix = pd.DatetimeIndex([pd.Timestamp(dt.datetime.fromtimestamp(t, NY).date()) if t >= 0 else
                           pd.Timestamp((dt.datetime(1970, 1, 1) + dt.timedelta(seconds=t - 5 * 3600)).date()) for t in r['timestamp']])
    q = r['indicators']['quote'][0]
    df = pd.DataFrame({k: q[k] for k in ('open', 'close')}, index=ix, dtype=float)
    df['adj'] = np.array(r['indicators']['adjclose'][0]['adjclose'], float)
    df = df[~df.index.duplicated(keep='last')].loc[:CUT]
    return df.dropna(subset=['close'])

def kf(name, daily):
    z = zipfile.ZipFile(RAW / f'kf_{name}{"_daily" if daily else ""}.zip')
    lines = z.read(z.namelist()[0]).decode('latin1').splitlines()
    n = 8 if daily else 6
    start = next(i for i, l in enumerate(lines) if l.split(',')[0].strip().isdigit() and len(l.split(',')[0].strip()) == n)
    head = [c.strip() for c in lines[start - 1].split(',')][1:]
    rows = []
    for l in lines[start:]:                       # 第一块 = 市值加权；空行即结束
        p = l.split(',')
        if not p[0].strip().isdigit() or len(p[0].strip()) != n: break
        rows.append([p[0].strip()] + [float(x) for x in p[1:len(head) + 1]])
    df = pd.DataFrame(rows).set_index(0); df.columns = head
    df.index = pd.to_datetime(df.index, format='%Y%m%d') if daily else pd.PeriodIndex(df.index.str[:4] + '-' + df.index.str[4:], freq='M')
    df = df.where(df > -99) / 100
    return df.loc[:CUT] if daily else df.loc[:'2026-11']

def kf49_blocks():
    """49 行业月度：市值加权收益、公司数、平均市值三块。"""
    z = zipfile.ZipFile(RAW / 'kf_49_Industry_Portfolios.zip')
    lines = z.read(z.namelist()[0]).decode('latin1').splitlines()
    out = {}
    for i, l in enumerate(lines):
        key = 'vw' if 'Average Value Weighted Returns -- Monthly' in l else 'firms' if 'Number of Firms in Portfolios' in l else 'size' if 'Average Firm Size' in l else None
        if not key: continue
        j = i + 1
        while not lines[j].strip().startswith(','): j += 1
        head = [c.strip() for c in lines[j].split(',')][1:]; rows = []
        for m in lines[j + 1:]:
            p = m.split(',')
            if len(p[0].strip()) != 6 or not p[0].strip().isdigit(): break
            rows.append([p[0].strip()] + [float(x) for x in p[1:len(head) + 1]])
        df = pd.DataFrame(rows).set_index(0); df.columns = head
        df.index = pd.PeriodIndex(df.index.str[:4] + '-' + df.index.str[4:], freq='M')
        out[key] = df.where(df > -99).loc[:'2026-11']
    out['vw'] /= 100
    return out

def shiller():
    s = pd.read_csv(REPO / 'data-raw/sp500-backtest/shiller.csv')
    s.index = pd.PeriodIndex(s['date'].astype(str).str[:7], freq='M')
    s = s[['P', 'D']].astype(float).loc[:'2026-11']
    s.loc['1974-07', 'P'] = 82.82                 # RULES-v22：已核实的源数据更正
    return s

def gspc():
    """标普价格指数日收盘：1927-12-30 起 Yahoo；1950 起与仓库 spx-daily.json 核对。"""
    return yahoo('GSPC')['close']

def spx_tr_returns(cal=None):
    """标普 500 全收益日收益：1988-01-05 起 ^SP500TR；之前 = ^GSPC 涨跌 + 席勒年化股息/12 均摊到当月交易日。"""
    p = gspc(); r = p.pct_change()
    D = shiller()['D'].ffill()
    m = p.index.to_period('M'); n = pd.Series(1, p.index).groupby(m).transform('sum')
    div = pd.Series(D.reindex(m).ffill().to_numpy(), p.index) / 12 / n / p.shift(1)
    proxy = r + div
    tr = yahoo('SP500TR')['close'].reindex(p.index).pct_change()
    out = tr.where(tr.notna(), proxy)
    return (out, proxy, tr)

def cash_returns(idx):
    """3 个月国库券：DTB3（前一可得日贴现率）按 91 天价格换成持有收益；1954 前用 TB3MS 当月值，1934 前用 KF RF 日值。"""
    d = fred('DTB3') / 100
    m = fred('TB3MS') / 100; m.index = m.index.to_period('M')
    old = pd.Series(m.reindex(idx.to_period('M')).to_numpy(), idx)
    q = d.reindex(d.index.union(idx)).ffill().shift(1).reindex(idx)
    q = q.where(idx > d.index[0], old)
    days = np.r_[0, np.diff(idx.values).astype('timedelta64[D]').astype(int)]
    r = pd.Series((1 / (1 - q.to_numpy() * 91 / 360)) ** (days / 91) - 1, idx)
    rf = kf('F-F_Research_Data_Factors', True)['RF'].reindex(idx)
    return r.where(idx >= pd.Timestamp('1934-01-01'), rf).fillna(0.0)

def on_calendar(ret, idx):
    """把日收益搬到主日历：先连乘成指数，缺日沿用，再取涨跌。"""
    lv = (1 + ret.fillna(0)).cumprod()
    return lv.reindex(lv.index.union(idx)).ffill().reindex(idx).pct_change()

def aqr_tsmom():
    w = pd.read_excel(REPO / 'data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx', sheet_name='TSMOM Factors', header=17)
    s = pd.Series(w.iloc[:, 1].to_numpy(float), pd.PeriodIndex(pd.to_datetime(w.iloc[:, 0]), freq='M')).dropna()
    assert len(s) == 497 and str(s.index[0]) == '1985-01' and str(s.index[-1]) == '2026-05' and s.abs().max() < .5
    return s

def vintages(name):
    """每次发布：[(发布日, 观测序列)]，只收 2026-11-30 及以前的发布。"""
    x = json.load(open(REPO / f'data-raw/macro-posture-vintage-history/{name}.json')); out = []
    for k in sorted(x):
        if pd.Timestamp(k) > CUT: continue
        v = x[k]
        if name == 'IC4WSA':
            ds, vs = [], []                        # 数字 = 上一周 + 7 天；[日期, 值] = 显式日期（断档后重置）
            for a in v:
                if isinstance(a, list): ds.append(pd.Timestamp(a[0])); vs.append(float(a[1]))
                else: ds.append(ds[-1] + pd.Timedelta(days=7)); vs.append(float(a))
            s = pd.Series(vs, pd.DatetimeIndex(ds))
        else:
            s = pd.Series([float(a[1]) for a in v], pd.PeriodIndex([a[0][:7] for a in v], freq='M'))
        out.append((pd.Timestamp(k), s))
    return out

def month_ends(a, b): return pd.period_range(a, b, freq='M')
