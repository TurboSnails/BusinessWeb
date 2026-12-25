"""Summarize the archived panel. The support is fixed at t for both delays."""
from roster183 import HERE,BASE,store,CUT,H,boot,pd,np,json
from match183 import build

def result(x,cal):
    cols=['net0','net1','ctrl_net0','ctrl_net1','ctrl_gross0','gap','intra','mom','logcap',
          'ctrl_gap','ctrl_intra','ctrl_mom','ctrl_logcap','diff_gross0','diff_net0','vs_gross','diff_stress0','diff_net1']
    daily=x.groupby('day')[cols].mean()
    out=dict(n=len(x),days=len(daily),avg=daily.mean().to_dict(),event=x[cols].mean().to_dict())
    for k in ('diff_net0','diff_stress0','diff_net1','vs_gross'):
        y=daily[k]
        out[k]=boot(y,pd.Series(1.,index=y.index),cal,H) | dict(
            pre=y[y.index.year<2017].mean(),post=y[y.index.year>=2017].mean(),
            no_top10=y.drop(y.nlargest(10).index).mean(),
            yearly=y.groupby(y.index.year).mean().to_dict(),
            leave_year_out={int(a):y[y.index.year!=a].mean() for a in y.index.year.unique()})
    return out

def totals(o):
    part=o.dropna(subset=['first','rest'])
    u=o[o.n>0]
    return dict(n=len(o),pnl=o.pnl.sum(),no_top10=o.pnl.sum()-o.pnl.nlargest(10).sum(),
                gross=o.gross.sum(),marked=len(part),first=part['first'].sum(),rest=part.rest.sum(),
                missing_gross=o.gross.sum()-part.gross.sum(),support=len(u),matched_pnl=u.pnl.sum(),
                control_pnl=(u.cost*u.ctrl_net0).sum(),cost=u.cost.sum())

def main():
    cal=pd.DatetimeIndex(pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=['date'],
                    filters=[('date','>=',pd.Timestamp('2010-01-04')),('date','<',CUT)]).date.unique()).sort_values()
    v=pd.read_csv(HERE/'events.csv',parse_dates=['day'],dtype={'code':str})
    o=pd.read_csv(HERE/'orders.csv',dtype={'code':str}).join(v[['n','ctrl_net0','dated']],on='key')
    u=pd.read_csv(HERE/'pairs.csv.gz',dtype={'code':str})
    c=u[~u.signal]
    out=dict(records=v.record.value_counts().to_dict(),byyear=pd.crosstab(v.day.dt.year,v.record).to_dict(),
             coverage=v.n.value_counts().to_dict(),signal_status=v.status0.value_counts().to_dict(),
             controls=len(c),unique_controls=len(c.drop_duplicates(['t','j'])),ctrl_status=c.status0.value_counts().to_dict(),
             account=totals(o),dated_account=totals(o[o.dated]),timing={k:totals(z) for k,z in o.groupby('record')},
             full=v.groupby('day')[['net0','net1']].mean().mean().to_dict(),
             matched=result(v[v.n>0],cal),five=result(v[v.n==5],cal),dated=result(v[(v.n>0)&v.dated],cal))
    (HERE/'results.json').write_text(json.dumps(out,indent=2,allow_nan=False,default=float)+'\n')
    print({k:v for k,v in out.items() if k not in ['byyear','matched','five','dated','timing']})
    for k in ['matched','five','dated']:
        z=out[k]
        print(k,z['n'],z['days'],z['avg'] if k=='matched' else '')
        for j in ['diff_net0','vs_gross','diff_stress0','diff_net1']:
            a=z[j]
            print(j,*[round(a[t],6) for t in ['mean','t_hac','p_boot','pre','post','no_top10']],min(a['leave_year_out'].values()),sum(r>0 for r in a['yearly'].values()))
if __name__=='__main__':main()
