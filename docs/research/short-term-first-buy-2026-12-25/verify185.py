"""Read public PDFs locally. Manual cases were verified before trading returns."""
from parse185 import HERE,run,json
from collections import Counter
FIX={
 '1217155548':('2023-06-28',64992964,247000000,3.73,3.86), # reported as approximately 2.47亿元
 '1217432428':('2023-07-27',51200,918474.78,17.91,17.96),
 '1207915793':('2020-06-10',60000,1379300,22.98,22.99), # statement inserted at page break
 '1209194085':('2021-01-26',7174200,19972871,2.70,2.784), # inserted page footer
 '1211053802':('2021-09-14',34600,691308,19.98,19.98),
 '1214005905':('2022-07-11',20512,453520.32,22.11,22.11),
 '1214129794':('2022-07-25',525000,3926986,7.44,7.51), # page number 2 precedes quantity
 '1214984913':('2022-10-31',1632100,9998007,6.1,6.19), # high given as 6.19/share
}
def make():
    rows=run(True)
    for r in rows:
        if r['id'] in FIX:
            r.update(status='reviewed',trade=FIX[r['id']])
        if 'trade' in r:
            d,q,a,l,h=r['trade']
            assert d<=r['date'] and 0<l<=h and q>0
            assert l*.995<=a/q<=h*1.005,(r['id'],a/q,l,h)
    print(Counter(r['status'] for r in rows))
    (HERE/'checks.json').write_text(json.dumps(rows,indent=2,ensure_ascii=False)+'\n')
if __name__=='__main__':make()
