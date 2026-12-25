"""Execution diagnostics only. Real price units, ex-date receivables, commission floors, no leverage."""
import gzip
import json
import numpy as np
import pandas as pd
from panel import CODES, HERE, QUOTES, load, factors
from rotation import KEYS, target_weights

TRACK = ['equal','momentum','redeem','persistent','strong_out']


def tape(p):
    d = p['open'].loc['2020':].index
    raw = json.loads(gzip.decompress(QUOTES.read_bytes()))
    op = p['actual'].loc[d]
    close = pd.DataFrame({c:{x[0]:x[2] for x in raw['kline'][c+'_fqt0']} for c in CODES},index=d)
    assert op.columns.tolist()==CODES and close.columns.tolist()==CODES
    div, split = {}, {}
    for i,c in enumerate(CODES):
        b=raw['fhsp'][c]
        for a in b['dividends']:
            if a['ex'] in d:
                assert a['record']==d[d.get_loc(a['ex'])-1]
                div.setdefault(d.get_loc(a['ex']),[]).append((i,a['per10']/10,d.searchsorted(a['pay'])))
        for a in b['splits']:
            j=d.searchsorted(a['date'],side='right')
            if 0<j<len(d):
                assert np.isfinite(op.iloc[j,i])
                old,new=map(float,a['ratio'].split(':'))
                split.setdefault(j,[]).append((i,new/old))
    gap=p['gap'].loc[d]
    cg=(1+gap)*close/op-1
    assert op.isna().equals(close.isna())
    quotes=op.fillna(close.ffill()).fillna(1.)
    return (d,quotes.to_numpy(),close.fillna(quotes).to_numpy(),gap.to_numpy(),cg.to_numpy(),div,split)


def cost(value):
    return np.where(value>0, np.maximum(value*.0003,5.)+.0007*value,0.)


def orders(q, cash, price, gap, target, side):
    delta=target-q*price
    if side=='sell':
        qty=np.where(gap>-.095,np.where(target==0,q,
                     np.floor(np.maximum(-delta,0)/price/100)*100),0)
        assert (qty<=q).all()
        sign=-1
    else:
        need=np.where(gap<.095,np.maximum(delta,0),0)
        # Reserve one fee floor per potential order. Round down to 100 units per lot.
        budget=np.maximum(cash-5*(need>=price*100).sum(axis=1),0)
        ratio=np.minimum(1,budget/np.maximum(need.sum(axis=1)*1.001,1e-10))
        qty=np.floor(need*ratio[:,None]/price/100)*100
        sign=1
    value=price*qty
    fees=cost(value).sum(axis=1)
    cash -= sign*value.sum(axis=1)+fees
    q += sign*qty
    assert (q>=0).all() and cash.min()>=-1e-6
    return fees, (qty>0).sum(axis=1)


def account(inputs,w,capital,when):
    d,op,cl,og,cg,div,split=inputs
    m,k,n=w.shape
    cash=np.full((5,k),capital/5)
    receivable=np.zeros_like(cash)
    pay={}
    q=np.zeros((5,k,n))
    fees=np.zeros(k)
    counts=np.zeros(k)
    nav=np.zeros((m,k))
    liquid=np.zeros_like(nav)
    for t in range(m):
        for i,ratio in split.get(t,[]):
            q[:,:,i]=np.floor(q[:,:,i]*ratio+1e-8)
        for i,amt,due in div.get(t,[]):
            a=q[:,:,i]*amt
            receivable+=a
            pay[due]=pay.get(due,0.)+a
        # Treat a dividend as spendable only after payment date.
        def trade(j,signal,buy=False,at_close=False):
            px,gap=(cl[t],cg[t]) if at_close else (op[t],og[t])
            wealth=(q[j]*px).sum(axis=1)+cash[j]+receivable[j]
            target=wealth[:,None]*w[signal] if signal is not None else np.zeros_like(q[j])
            fee,num=orders(q[j],cash[j],px,gap,target,'buy' if buy else 'sell')
            fees[:]+=fee
            counts[:]+=num
        if 2<=t<=m-6:
            j=(t-2)%5
            trade(j,t-2)
            if when=='open':
                trade(j,t-2,True)
        if when=='tomorrow' and 3<=t<=m-5:
            trade((t-3)%5,t-3,True)
        if t==m-1:
            for j in range(5):
                trade(j,None)
            assert not q.any()
        nav[t]=(cash+receivable+(q*op[t]).sum(axis=2)).sum(axis=0)
        if when=='close' and 2<=t<=m-6:
            trade((t-2)%5,t-2,True,True)
        if t in pay:
            cash+=pay[t]
            receivable-=pay[t]
        liquid[t]=cash.sum(axis=0)/(cash+receivable+(q*cl[t]).sum(axis=2)).sum(axis=0)
    years=(pd.Timestamp(d[-1])-pd.Timestamp(d[0])).days/365.25
    assert np.abs(receivable).max()<1e-6
    dd=(nav/np.maximum.accumulate(nav,axis=0)-1).min(axis=0)
    return {key:dict(cagr=(nav[-1,i]/capital)**(1/years)-1, maxdd=dd[i], total_fees=fees[i],
                     trades=int(counts[i]),cash=liquid[:,i].mean()) for i,key in enumerate(TRACK)}


if __name__=='__main__':
    p=load()
    inputs=tape(p)
    w=target_weights(p)[-len(inputs[0]):,[KEYS.index(k) for k in TRACK]]
    _,f,r,_,_=factors(p)
    use=w[0:len(w)-7,-1,:]>0
    flow=f.loc[inputs[0]].to_numpy()[:-7][use]
    ret=r.loc[inputs[0]].to_numpy()[:-7][use]
    data=dict(signs=dict(names=len(flow), redeemed=(flow<0).mean(), gained=(ret>0).mean(),
                         both=((flow<0)&(ret>0)).mean()))
    for v in [100000,1000000,5000000]:
        data[v]={s:account(inputs,w,v,s) for s in ['open','close','tomorrow']}
        print(v,[(s,round(a['strong_out']['cagr']*100,2)) for s,a in data[v].items()],flush=True)
    (HERE/'lots.json').write_text(json.dumps(data,indent=2,allow_nan=False)+'\n')
