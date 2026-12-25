"""Manual read-through: news ID -> physical page, printed number, currency scale."""
from panel184 import HERE,Path,pd,np,read,json,hashlib,CUT,surprise,select
PAGES={
    '3587911':(3,'1,630,516,036',1),
    '10831572':(38,'5,313,120',1000),
    '2284942':(1,'14,197',1000000),
    '2758282':(9,'376,630',1000),
    '2893918':(11,'204,433',1000),
    '3437386':(54,'13,406,403',1000),
    '2131354':(3,'2,613',1000000),
    '10180026':(10,'2,017,694,796',1),
    '1502920':(1,'43,080',1000000),
    '9079563':(3,'1,532.6',1000000)}

def inspect():
    from pypdf import PdfReader
    import logging
    logging.disable(logging.WARNING)
    x=select(pd.read_csv(HERE/'signals.csv',dtype={'code':str,'news':str}))
    assert set(x.news)==set(PAGES)
    out=[]
    for r in x.itertuples():
        filename=Path('/tmp/L184pdf')/(r.news+'.pdf')
        pdf=PdfReader(filename)
        page,s,unit=PAGES[r.news]
        assert s in pdf.pages[page-1].extract_text()
        if r.news=='10831572':
            note=pdf.pages[52].extract_text()
            assert all(token in note for token in ['5,312,971','5,313,120','(149)'])
        v=float(s.replace(',',''))*unit
        out.append(dict(news=r.news,code=r.code,period=r.report_period,rule='S' if r.S else 'W',
           pdf=v,value=r.value,currency=r.currency,page=page,unit=unit,diff=v-r.value,
           url='https://www1.hkexnews.hk'+r.path,sha=hashlib.sha256(filename.read_bytes()).hexdigest()))
    return out

def recompute(out):
    raw=read('fin_pit',None,[('item','==','net_income_parent'),('avail_date','<',CUT),
                             ('code','in',[r['code'] for r in out])])
    for r in out:
        if r['diff']==0:continue
        mask=(raw.code==r['code']) & (raw.report_period==r['period'])
        assert mask.sum()==1 and raw.loc[mask,'value'].item()==r['value']
        score=lambda:surprise(raw[raw.code==r['code']]).loc[lambda f:f.report_period==r['period'],'score'].item()
        r['old']=score()
        raw.loc[mask,'value']=r['pdf']
        r['replaced']=score()
        print(r['code'],r['diff'],r['old'],r['replaced'])
    (HERE/'checks.json').write_text(json.dumps(out,indent=2)+'\n')
if __name__=='__main__':recompute(inspect())
