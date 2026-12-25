"""Fixed historical stock orders. Never spend sale proceeds on the day they arrive.
Unused repo earnings stay in a separate balance. All interest output columns in cents.
"""
from repo186 import date, pd, np, HERE, json, load, settle, cents, write
ACCOUNT=HERE.parent/'short-term-first-buy-2026-12-25'
GAP=HERE.parent/'short-term-gap-audit-2026-12-25'
GAP_REF=HERE.parent/'short-term-events-2026-12-25/account.json'
STOP=date(2023,9,28)
NAMES=['earnings','all','volume']

def orders(name):
    if name=='earnings':
        flow=pd.read_csv(GAP/'orders.csv',float_precision='round_trip').rename(columns={'cost':'paid'})
        ref=json.loads(GAP_REF.read_text())['delay0_slip1']
        start=date(2010,1,4)
    else:
        rule={'all':'A','volume':'V'}[name]
        f=pd.read_csv(ACCOUNT/'orders.csv.gz',float_precision='round_trip')
        flow=f[f.rule==rule].copy()
        ref=json.loads((ACCOUNT/'results.json').read_text())['tests'][rule]['account']
        start=date(2019,1,2)
    assert len(flow)==ref['counts']['buys'] and ref['end_positions']==0
    flow['got']=flow.paid+flow.pnl
    assert (flow.buy<flow.sell).all() and flow.sell.max()<=str(STOP)
    return flow,start,ref

def principal(prior,bought):
    return max(0,int((prior-bought-100)//100000))

def flows(name,days):
    f,start,ref=orders(name)
    begin=max(date(2017,5,23),start)
    years=(STOP-start).days/365.25
    assert abs((ref['nav']/1e6)**(1/years)-1-ref['cagr'])<1e-10
    buys=f.groupby('buy').paid.sum().to_dict()
    sells=f.groupby('sell').got.sum().to_dict()
    cal=[d for d in days if begin<=d<=STOP]
    assert set(str(d) for d in cal).issuperset(x for x in set(buys)|set(sells) if x>=str(begin))
    cash=1e6-sum(v for d,v in buys.items() if d<str(begin))+sum(v for d,v in sells.items() if d<str(begin))
    curve=[]
    for d in cal:
        i=days.index(d)
        b=buys.get(str(d),0.)
        s=sells.get(str(d),0.)
        j,span=settle(days,i,1)
        units=principal(cash,b) if days[j+1]<=STOP else 0
        assert cash-b>=units*100000-1e-6
        curve.append(dict(day=d,free=cash,buy=b,sale=s,units=units,span=span,usable=days[j],withdraw=days[j+1],
                          in_period=days[j+1]<=STOP))
        cash+=s-b
    assert abs(cash-ref['nav'])<.0001,(cash,ref['nav'])
    df=pd.DataFrame(curve)
    if name!='earnings':
        z=pd.read_csv(ACCOUNT/'curves.csv.gz')
        z=z[z.rule==('A' if name=='all' else 'V')]
        assert z.date.tolist()==[str(d) for d in cal]
        np.testing.assert_allclose(df.free-df.buy+df.sale,z.nav.to_numpy()*(1-z.exposure.to_numpy()),atol=1e-6,rtol=0)
    return df[df.in_period].copy(),ref,years

def estimate(f,q,mkt):
    main=q['em_'+mkt+'1']
    sina=q['sina_'+mkt+'1']
    qq=q['qq_'+mkt+'1']
    for lab,rates,col,cut in [('close',main,1,0),('low',main,3,0),('cut',main,1,500),
                               ('sina',sina,1,0),('qq',qq,1,0)]:
        f[lab]=[cents(max(0,rates[d][col]-cut),n,1,u) if d in rates else 0 for d,n,u in zip(f.day,f.span,f.units)]
    f['qq_present']=f.day.isin(qq)
    f['passive']=[cents(main[d][1],n,1,9) for d,n in zip(f.day,f.span)]
    f['alt']=[cents(200,n,1,u)+u*100 for n,u in zip(f.span,f.units)]
    return f

def run():
    days,q,_=load()
    results={}
    out={}
    for label in NAMES:
        f,ref,years=flows(label,days)
        for mkt in 'HS':
            k=mkt+'_'+label
            g=estimate(f.copy(),q,mkt)
            out[k]=g
            add=lambda col:float(g[col].sum()/100)
            income=add('close')
            summary=dict(start=str(g.day.iloc[0]),end=str(g.withdraw.iloc[-1]),available=len(g),
                        placed=int((g.units>0).sum()),principal=float(g.units.mean()*1e5),
                        fees=int(g.units.sum()),neg=int((g.close<0).sum()),stock_nav=ref['nav'],
                        cagr=ref['cagr'],extra=income,total=ref['nav']+income,
                        combined=((ref['nav']+income)/1e6)**(1/years)-1,
                        stressed=add('cut'),low=add('low'),alternative=add('alt'),passive=add('passive'),
                        diff_vs_passive=ref['nav']+income-1e6-add('passive'),sina=add('sina'),
                        qq_missing=int((~g.qq_present).sum()),qq_omit_missing=add('qq'),
                        qq_matched=float(g.loc[g.qq_present,'close'].sum()/100))
            results[k]=summary
            print(k,*[round(summary[n],5) for n in ['cagr','combined','extra','alternative','low','stressed','passive','diff_vs_passive']])
    write(pd.concat(out,names=['case','i']).reset_index(),'balances')
    (HERE/'overlay.json').write_text(json.dumps(results,allow_nan=False,indent=2)+'\n')

if __name__=='__main__':run()
