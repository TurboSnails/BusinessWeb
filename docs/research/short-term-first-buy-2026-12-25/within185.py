"""Post-hoc attribution within common buyback dates. No rule selection."""
from l185 import pd,np,HERE,H,boot,json
def compare(v,cal):
    g=v.groupby(['day','V']).net.mean().unstack().dropna()
    x=g[True]-g[False]
    stat=boot(x,pd.Series(1.,index=x.index),cal,H)
    return dict(n=len(x),yes=g[True].mean(),no=g[False].mean(),diff=stat['mean'],t=stat['t_hac'],
                pre=x[x.index.year<2021].mean(),post=x[x.index.year>=2021].mean(),win=(x>0).mean(),
                no_top10=x.drop(x.nlargest(10).index).mean())
if __name__=='__main__':
    ev=pd.read_csv(HERE/'events.csv.gz',parse_dates=['day'])
    curve=pd.read_csv(HERE/'curves.csv.gz',parse_dates=['date'])
    cal=pd.DatetimeIndex(curve[curve.rule=='A'].date)
    assert ev.day.isin(cal).all()
    out=compare(ev,cal)
    print(out)
    (HERE/'within.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
