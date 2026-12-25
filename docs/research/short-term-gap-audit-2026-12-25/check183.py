from match183 import *
from pdf183 import CACHE,selection
from decimal import Decimal

def locate(row):
    a=row['article']
    p=CACHE/(a+'.pdf')
    if not a or not p.exists():return {}
    data=p.with_suffix('.txt').read_text().split('\f')
    result=dict(sha256=hashlib.sha256(p.read_bytes()).hexdigest(),url=f'https://pdf.dfcfw.com/pdf/H2_{a}_1.pdf')
    for page,text in enumerate(data,1):
        clean=re.sub(r'[,，\s]','',text).replace('－','-').replace('−','-')
        for unit in [1,1000,10000,1000000]:
            s=str(Decimal(row['value'])/unit)
            if '.' in s:s=s.rstrip('0').rstrip('.')
            i=clean.find(s)
            if i>=0:
                return result | dict(page=page,scale=unit,context=clean[max(0,i-55):i+len(s)+15])
    return result

def save():
    # Manual PDF review backed by the page number, document hash, field and exact amount.
    rows=selection()
    assert len(rows)==38
    log=[]
    for i,r in enumerate(rows):
        d=locate(r)
        value=Decimal(r['value'])
        if r['article']=='AN201704240527977650':
            text=(CACHE/(r['article']+'.txt')).read_text().split('\f')[6]
            assert '7,306,598.02 -186,790,317.71' in text
            value=Decimal('7306598.02')
            d.update(page=7,scale=1)
        else:
            s=d.pop('context')
            assert '上市公司股东的净利润' in s or '母公司所有者的净利润' in s
            assert d['scale']==(1000 if r['article']=='AN202208151577231578' else 1)
        log.append(dict(code=r['code'],period=r['report_period'],article=r['article'],
                        group='year' if i<28 else 'top10',db=r['value'],pdf=str(value),
                        exact=value==Decimal(r['value']),**d))
    (HERE/'pdf_checks.json').write_text(json.dumps(log,indent=2)+'\n')

if __name__=='__main__':save()
