"""比东财业绩表与巨潮首版的净利润、公告日；不读行情，报告期都在 2023-10 以前披露。还没跑成功过，见 HANDOFF.md。
用法（research-py 目录，需要本机 factor-data）：.venv/bin/python -I ../docs/research/earnings-gap-forward-2026-12-23/compare_eastmoney.py"""
import json,requests,urllib.parse,time,pandas as pd,numpy as np
def page(per,pn):
    q=urllib.parse.urlencode(dict(reportName="RPT_LICO_FN_CPD",columns="ALL",filter=f"(REPORTDATE='{per}')",pageSize=500,pageNumber=pn,sortColumns="SECURITY_CODE",sortTypes=1))
    return requests.get("https://datacenter-web.eastmoney.com/api/data/v1/get?"+q,headers={"User-Agent":"Mozilla/5.0","Referer":"https://data.eastmoney.com/"},timeout=30).json()["result"]
f=pd.read_parquet("factor-data/cn/fin_pit.parquet",filters=[("item","==","net_income_parent"),("avail_date","<",pd.Timestamp("2023-11-01"))])
for k in("report_period","announce_date","avail_date"): f[k]=pd.to_datetime(f[k])
f=f.sort_values(["code","report_period","avail_date","version"]).drop_duplicates(["code","report_period"])
for per in("2023-06-30","2022-12-31"):
    rows=[];r=page(per,1);rows+=r["data"]
    for pn in range(2,r["pages"]+1): time.sleep(.3); rows+=page(per,pn)["data"]
    e=pd.DataFrame(rows)
    if per=="2023-06-30": print(list(e.columns)); print({k:rows[0][k] for k in rows[0]})
    e["code"]=e.SECURITY_CODE.astype(str); print(per,len(e),"dup",e.code.duplicated().sum())
    e["nd"]=pd.to_datetime(e.NOTICE_DATE); e=e.drop_duplicates("code")
    m=e.merge(f[f.report_period==per],on="code"); 
    g=m[(~m.is_restated.astype(bool))&(m.announce_rule=="declared")]
    rel=(g.PARENT_NETPROFIT.astype(float)-g.value).abs()/g.value.abs().clip(lower=1)
    print("可比",len(g),"公告日相同 %",round(100*(g.nd==g.announce_date).mean(),2),"数值差<0.1% %",round(100*(rel<1e-3).mean(),2)); 
    d=(g.nd-g.announce_date).dt.days; print("日差分布",d[d!=0].describe().to_dict() if (d!=0).any() else "无")
