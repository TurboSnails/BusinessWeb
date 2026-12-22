"""冻结后追加：L-047 与旧结果的差拆到「复牌当日收益有没有计入」。只读 2023-10-31 及以前。"""
import sys, os, warnings; warnings.filterwarnings('ignore'); H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H)
import warnings; warnings.filterwarnings('ignore')
from lib import *
import liq as L, pyarrow.parquet as pq, pyarrow.compute as pc, pyarrow as pa
if True:
    f=pq.ParquetFile(f'{L.FD}/prices.parquet'); tb=[]
    for i in range(f.metadata.num_row_groups):
        t=f.read_row_group(i,columns=['date','code','close_adj','mcap_float','limit_down','is_st','volume']); tb.append(t.filter(pc.less_equal(t['date'],pa.scalar(L.LOCK.to_pydatetime(),t.schema.field('date').type))))
    d=pa.concat_tables(tb).to_pandas(); assert d.date.max()<=L.LOCK
    d=d.sort_values(['code','date'],kind='stable'); g=d.groupby('code',sort=False); cal=pd.DatetimeIndex(np.sort(d.date.unique())); d['i']=cal.searchsorted(d.date.values)
    d['r']=d.close_adj/g.close_adj.shift(1)-1; d['mc']=g.mcap_float.shift(1); d['gap']=d.i-g.i.shift(1); d['n']=g.cumcount()+1
    s=pd.read_parquet(f'{L.FD}/securities.parquet').drop_duplicates('code').set_index('code').list_date; ld=d.code.map(s)
    mine=(ld<pd.Timestamp('2004-10-01')).values|((d.i.values-cal.searchsorted(ld.fillna(pd.Timestamp('1990-01-01')).values))>=60); old=(d.n>60).values
    b=(~d.is_st.astype(bool))&(d.volume>0)&d.r.notna()&(d.mc>0)
    def ser_(m): u=d[m]; return (u.r*u.mc).groupby(u.date).sum()/u.mc.groupby(u.date).sum()
    a=L.aggregate(); out={}
    for nm,m in {'我的样本（含复牌跳空）':b&mine,'我的样本、去掉复牌当日':b&mine&(d.gap==1),'旧样本（>60 根）、含复牌跳空':b&old,'旧样本、去掉复牌当日（= 旧实现）':b&old&(d.gap==1)}.items():
        M=ser_(m); dates,prev=window(M.index,'2006-01-04','2023-10-31'); R=M.reindex(dates).fillna(0).values; st_=L.state(a.LD).reindex(dates).values; q=np.r_[1.,st_[:-1]]
        f_=1+q*R+(1-q)*.015/252-.001*np.abs(np.diff(np.r_[q,q[-1]])); A,B_=stats(f_,dates,prev),stats(1+R,dates,prev); out[nm]=(A,B_); print(nm,'C1 %.2f%%/%.2f%%  B %.2f%%/%.2f%%'%(100*A['cagr'],100*A['mdd'],100*B_['cagr'],100*B_['mdd']))
    x=d[b&mine&(d.gap>1)&(d.date>='2006-01-04')]; print('复牌行数',len(x),' 平均涨跌 %.3f%% 中位 %.3f%%'%(100*x.r.mean(),100*x.r.median())); 
    w=(x.r*x.mc).groupby(x.date.dt.year).sum(); print((x.groupby(x.date.dt.year).r.agg(['size','mean'])).round(3).T.to_string())
