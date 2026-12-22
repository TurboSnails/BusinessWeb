"""用户原话：A 股熊市一年后买 A 股，牛市卖出买美股。先写死定义再算（2026-12-23）。
熊市 = 从高点跌满 20%（确认日）；牛市 = 从低点涨满 20%（确认日）。只用当日及以前收盘，次日收盘成交，每次换仓共 0.2%。
买 A：熊市起点（那次高点）满 12 个月且当时仍在熊市。卖 A（4 种读法）：牛市一确认 / 从低点涨 50% / 涨 100% / 牛市确认满 12 个月。
没在 A 股时全仓标普（人民币、含息）。A 股 = 沪深300 全收益 2004-12-31 起，之前用上证综指（不含股息，对 A 股偏保守）。"""
import sys; sys.path.insert(0,'/private/tmp/bwrb'); from legs import *
import warnings; warnings.filterwarnings('ignore')
j=json.load(open(R/'heat-more-2026-11-26/inputs/raw/SSEC_yahoo_chart.json'))['chart']['result'][0]
ss=pd.Series(j['indicators']['quote'][0]['close'],pd.to_datetime(j['timestamp'],unit='s',utc=True).tz_convert('Asia/Shanghai').tz_localize(None).normalize(),dtype=float).dropna(); ss=ss[~ss.index.duplicated()]
h=rows(g['csi_H00300']); pre=ss.loc[:'2004-12-31']; A=pd.concat([pre/pre.iloc[-1]*h.iloc[0],h.iloc[1:]]).loc[:END]
us=L['标普']; us=us.reindex(us.index.union(A.index)).ffill().reindex(A.index); ra=A.pct_change().fillna(0).values; ru=us.pct_change().fillna(0).values; D=A.index; p=A.values
def states():
    s='bull'; hi=lo=p[0]; ih=il=0; O=[]
    ph=0; conf=0
    for i,x in enumerate(p):
        if s=='bull':
            if x>=hi: hi,ih=x,i
            if x<=hi*.8: s='bear'; lo,il=x,i; conf=i
        else:
            if x<=lo: lo,il=x,i
            if x>=lo*1.2: s='bull'; hi,ih=x,i; conf=i
        O.append((s,ih,il,lo,conf))
    return O
ST=states()
def rule(buy=12,sell='bull',frm='peak'):
    inA=False; w=np.zeros(len(p)); tr=[]
    for i,(s,ih,il,lo,cf) in enumerate(ST):
        if not inA:
            t0=D[ih] if frm=='peak' else D[cf]
            if s=='bear' and D[i]>=t0+pd.DateOffset(months=buy): inA=True; e=i
        else:
            ok={'bull':s=='bull','50':p[i]>=lo*1.5 and s=='bull','100':p[i]>=lo*2 and s=='bull','12m':s=='bull' and D[i]>=D[cf]+pd.DateOffset(months=12)}[sell]
            if ok: inA=False; tr.append((e,i))
        w[i]=inA
    if inA: tr.append((e,len(p)-1))
    return w,tr
def nv(w,c=.002): # w[i] 收盘判定，次日收盘成交 → 第 i+2 天收益起生效
    q=np.r_[0,0,w[:-2]]; sw=np.r_[0,np.abs(np.diff(q))]; return pd.Series(np.cumprod((1+np.where(q>0,ra,ru))*(1-c*sw)),D)
f=lambda n,a: '%6.2f/%6.1f'%tuple(100*v for v in st(n.loc[a:])); WN=['1997-07-02','2004-12-31','2009-12-31','2015-12-31']
if __name__=='__main__':
    print('A 股牛熊段（事后列出，确认日）'); last=None
    for i,(s,ih,il,lo,cf) in enumerate(ST):
        if s!=last and i: print(' ',D[i].date(),s,round(p[i]),'前高/前低',D[ih].date() if s=='bear' else D[ST[i-1][2]].date())
        last=s
    print('\n%-26s'%'年化/最大回撤',WN); print('%-24s'%'一直持有标普',[f(us,a) for a in WN]); print('%-24s'%'一直持有A股',[f(A,a) for a in WN]); hh=port([us,A],[.5,.5],'1997-07-02',cost=.001); print('%-24s'%'各半每年恢复',[f(hh/1,a) for a in WN]); h8=port([us,A],[.8,.2],'1997-07-02'); print('%-24s'%'80/20每年恢复',[f(h8,a) for a in WN])
    rng=np.random.default_rng(1)
    for frm in('peak','confirm'):
        for b in (6,12,18,24):
            for s in ('bull','50','100','12m'):
                w,tr=rule(b,s,frm); n=nv(w); tag=' ←原话' if frm=='peak' and b==12 else ''
                y=[]
                for k in rng.integers(250,len(w)-250,400): y.append(nv(np.roll(w,k)).iloc[-1])
                print('%-8s熊%2d月买 卖=%-5s'%(frm,b,s),[f(n,a) for a in WN],'笔数',len(tr),'在A %.0f%%'%(100*w.mean()),'随机平移更好的比例 %.2f'%np.mean(np.array(y)>=n.iloc[-1]),tag)
    for s in ('bull','50','100','12m'):
        print('\n逐笔 12 个月买 / 卖=',s)
        for e,x in rule(12,s)[1]: print('  ',D[e].date(),'→',D[x].date(),'A %+.0f%%  同期标普 %+.0f%%  途中最深 %.0f%%'%(100*(p[x]/p[e]-1),100*(us.iloc[x]/us.iloc[e]-1),100*(p[e:x+1].min()/p[e]-1)))
    print('\n最新状态',D[-1].date(),ST[-1][0],'前高',D[ST[-1][1]].date(),'距前高 %.1f%%'%(100*(p[-1]/p[ST[-1][1]]-1)))
