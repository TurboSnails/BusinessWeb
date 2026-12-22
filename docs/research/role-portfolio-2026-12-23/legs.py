"""生成各腿净值（按 SPEC 口径拼接）。先跑 build_us.py、full-rebacktest 的 cn/broad.py（etf、l152、idx）、build_cn.py、alt/s1_cbond.py。"""
import sys, json, gzip, numpy as np, pandas as pd, warnings; warnings.filterwarnings('ignore')
from pathlib import Path
R=Path(__file__).resolve().parents[1]; H=R/'full-rebacktest-2026-12-22'; T=Path('/private/tmp/bwrb'); S=T/'series'; END=pd.Timestamp('2026-11-27')
def nav(p,c='strategy'): return pd.read_csv(p,parse_dates=['date']).set_index('date')[c].astype(float)
def rows(r,i=1): s=pd.Series({pd.Timestamp(x[0]):float(x[i]) for x in r if x[i] is not None}).sort_index(); return s[s>0]
g=json.load(gzip.open(R/'rotation-generalize-2026-11-30/inputs.json.gz'))
fx=pd.read_csv(T/'us/raw/fred_DEXCHUS.csv',index_col=0,parse_dates=True).iloc[:,0]; fx=pd.to_numeric(fx,errors='coerce').dropna().loc[:END]
def rmb(s): f=fx.reindex(s.index.union(fx.index)).ffill().reindex(s.index); return (s*f).dropna()
def cut(s,x): return s*np.exp(-x*(s.index-s.index[0]).days.values/365.25)
def join(a,b,d): d=pd.Timestamp(d); a=a.loc[:d]; b=b.loc[d:]; return pd.concat([a,b.iloc[1:]/b.iloc[0]*a.iloc[-1]])
sys.path.insert(0,str(H/'cn')); import broad as B; from lib import idx, hold_state, sub_close, cash_leg, window, CASH
def bf(a,b): r=(a/b).dropna(); m=r.rolling(20).mean(); return (r>m)[m.notna()]
B922=B.BULL.copy(); b5=bf(idx('H00300'),B.E('510880').P); B510=pd.concat([B922[B922.index<b5.index[0]],b5])
def r4(bull):
    d,p=window(B.CAL,'2005-07-06','2026-11-27'); cs=cash_leg(d,p,CASH); fs=[]
    for c in ('H00300','H00905','H00852'): x=idx(c); q=hold_state(x,bull); fs.append(sub_close(q.reindex(d).ffill().fillna(0).values.astype(float),(x/x.shift(1)).reindex(d).fillna(1).values-1,cs,.001,float(q.reindex([p]).fillna(0).iloc[0])))
    f=np.asarray(B.blend(fs)[0]); return pd.Series(np.r_[1,np.cumprod(f)],[p]+list(d))
us={k:nav(S/f'{n}.csv') for k,n in {'标普':'HOLD','规则③':'R2','管理期货':'MF'}.items()}
r=json.load(open(T/'us/raw/try_DBMF.json'))['chart']['result'][0]; q=pd.Series(r['indicators']['adjclose'][0]['adjclose'],pd.to_datetime(r['timestamp'],unit='s').normalize(),dtype=float).dropna()
mf=us['管理期货']; z=join(join(mf,q,'2019-05-31'),mf,'2020-12-31')
cbx=json.load(open(T/'cb832.json'))['data']; cbx=pd.Series({pd.Timestamp(x['tradeDate']):float(x['close']) for x in cbx if x.get('close')}).sort_index(); C1=nav(T/'altcopy/series/L-093_C1.csv')
lv=rows(json.load(gzip.open(R/'shibor-rotation-cn-2026-12-14/inputs.json.gz'))['csi_H20269'])
L={k:rmb(v) for k,v in us.items()}; L['管理期货压力']=cut(rmb(z),.015)
L['转债双低']=join(cbx,cut(C1,.013),'2017-12-29'); L['中证转债']=cbx; L['红利低波']=cut(join(lv,nav(H/'cn/series/L-149_etf512890.csv'),'2019-01-18'),.0097)
L['规则④']=join(r4(B510),nav(H/'cn/series/L-004_etf4-510880.csv'),'2017-12-29'); L['规则④_000922']=join(r4(B922),nav(H/'cn/series/L-004_etf4.csv'),'2017-12-29')
L['国债']=cut(rows(g['em_000012']),.004); L['黄金']=cut(rows(g['em_au9999']),.006); L['货币基金']=rows(g['csi_H11025']); L['沪深300']=rows(g['csi_H00300'])
d=pd.concat(L,axis=1).sort_index().ffill().loc['2005-12-30':END]; assert d.notna().all().all(), d.isna().sum(); assert d.index[0]==pd.Timestamp('2005-12-30')
(T/'legs').mkdir(exist_ok=True); d.to_csv(T/'legs/legs.csv',float_format='%.10g'); print(d.shape,d.index[0],d.index[-1]); print(((d.iloc[-1]/d.iloc[0])**(1/20.91)*100-100).round(2).to_string())
