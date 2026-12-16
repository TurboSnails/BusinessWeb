"""Rebuild PE input from public monthly chart series. The labels are months, not release dates."""
import calendar,csv,re,subprocess,sys
from pathlib import Path
def read(index,file):
    raw=Path(sys.argv[1],file).read_text() if len(sys.argv)>1 else subprocess.check_output(['curl','-fsSL','https://worldperatio.com/index/'+index+'/']).decode()
    chart=re.search(r'^detailPE_data = (.*)$',raw,re.M)[1]
    data={(int(y),int(m)+1):float(v) for y,m,v in re.findall(r'Date.UTC\((\d+), (\d+), 1\),([\d.]+)',chart)}
    print(index,len(data),min(data),max(data))
    return data
q,s=read('nasdaq-100','worldperatio.com'),read('sp-500','sp')
rows=[]
for n in range(1996*12,2026*12+11):
    y,m=divmod(n,12)
    m+=1
    rows.append([f'{y}-{m:02}-{calendar.monthrange(y,m)[1]}',q[y,m],s[y,m]])
with Path(__file__).with_name('pe.csv').open('w') as out:
    writer=csv.writer(out,lineterminator='\n')
    writer.writerow(['date','qqq','spy'])
    writer.writerows(rows)
