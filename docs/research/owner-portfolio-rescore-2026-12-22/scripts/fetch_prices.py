import yfinance as yf, sys, time, csv
T=['AVGO','MRVL','CBRS','TSM','NTRA','AXP','GOOG','MSFT','RKLB','SLV','SI=F','SPY','QQQ','SMH','XLF','IWM','IGV']
cols={}
for t in T:
    f=yf.Ticker(t).history(start='2000-01-01',auto_adjust=False)
    s=f['Adj Close'].dropna(); cols[t]={d.date().isoformat():float(v) for d,v in s.items()}
    print(t,len(s),min(cols[t]),max(cols[t]),file=sys.stderr); time.sleep(.4)
days=sorted(d for d in set().union(*cols.values()) if d<='2026-12-21')
with open(sys.argv[1],'w') as o:
    w=csv.writer(o); w.writerow(['date']+T)
    for d in days: w.writerow([d]+[f'{cols[t][d]:.6g}' if d in cols[t] else '' for t in T])
