"""Parse public cash distributions, using the ex-date. Optional source directory for cached HTML."""
import sys
from html import unescape
import re
from capture import *
PAGES={'TLT':'us/products/239454/ishares-20-year-treasury-bond-etf',
       'SHY':'us/products/239452/ishares-13-year-treasury-bond-etf',
       'IEF':'us/products/239456/ishares-710-year-treasury-bond-etf',
       'IGLT.L':'uk/individual/en/products/251806/iglt',
       'IBGL.MI':'uk/individual/en/products/251735/ishares-govt-bond-15-30yr-ucits-etf-ibgl'}

def parse(k,raw):
    a=unescape(raw.decode('utf8','replace'))
    if k.isnumeric():
        a=' '.join(re.sub('<[^>]*>',' ',a[a.find('分红送配详情'):]).split())
        rows=[(d,float(c)/10) for d,c in re.findall(r'(\d{4}-\d\d-\d\d) 每10份派现金([\d.]+)元',a)]
    else:
        i=a.index('"exDate":{')
        o=json.JSONDecoder().raw_decode(a[a.rindex('{',0,i):])[0]
        rows=[(datetime.strptime(str(d),'%Y%m%d').date().isoformat(),float(c))
              for d,c in zip(o['exDate']['value'],o['totalDistribution']['value'],strict=True)]
    assert len(rows)>4 and len(dict(rows))==len(rows)
    return {d:c for d,c in sorted(rows) if d<='2026-11-27'}

if __name__=='__main__':
    out={}
    for k,m in MARKET.items():
        url='https://fundf10.eastmoney.com/fhsp_'+k+'.html' if k.isnumeric() else 'https://www.ishares.com/'+PAGES[k]
        if len(sys.argv)>1:
            raw=(Path(sys.argv[1])/k).read_bytes()
        else:
            raw=urlopen(Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=40).read()
        div=parse(k,raw)
        rows=load(k)
        reported=dict(rows['events'].get('dividends',[]))
        old=set(div)-set(reported)
        print(k,len(div),len(reported),'missing',len(old),'off',sorted(set(div)-set(load('calendar')['days'][m])),
              'extra',sorted(set(reported)-set(div)), 'diff',max([abs(div[d]-reported[d]) for d in div.keys() & reported.keys()] or [0]))
        out[k]=dict(url=url,source_sha=hashlib.sha256(raw).hexdigest(),div=div)
    save('cash',**out)
