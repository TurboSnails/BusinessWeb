"""Spot-check original filing dates and cumulative values using Eastmoney's current public table."""
import json
import time
import hashlib
import subprocess
from urllib.parse import urlencode
import pandas as pd
from scan import CUT, HERE, store

URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
COLS = "SECURITY_CODE,NOTICE_DATE,PARENT_NETPROFIT,UPDATE_DATE"


def fetch(period):
    data = []
    for pn in range(1, 51):
        params = dict(reportName="RPT_LICO_FN_CPD", columns=COLS, pageSize=180, pageNumber=pn,
                      filter=f"(REPORTDATE='{period}')(SECURITY_TYPE_CODE=\"058001001\")",
                      sortColumns="SECURITY_CODE", sortTypes=1)
        url = URL+"?"+urlencode(params)
        cache = store.market_dir("cn")/"derived"/"L162"
        cache.mkdir(parents=True, exist_ok=True)
        path = cache / (hashlib.sha256(url.encode()).hexdigest()+".json")
        if path.exists():
            result = json.loads(path.read_bytes())
        else:
            body = subprocess.check_output(["curl", "--compressed", "-fsS", "--max-time", "15",
                                            "--retry", "2", "--retry-all-errors", url])
            result = json.loads(body)["result"]
            path.write_text(json.dumps(result))
            time.sleep(.3)
        if pn == 1:
            count, pages = result["count"], result["pages"]
        assert result["count"] == count and result["pages"] == pages
        data.extend(result["data"])
        print(period, pn, pages, len(data), flush=True)
        if pn == pages:
            break
    assert len(data) == count and pn == pages
    return pd.DataFrame(data)


def compare(e, f):
    e = e.rename(columns={"SECURITY_CODE":"code"})
    e["date"] = pd.to_datetime(e.NOTICE_DATE)
    unique = e.drop_duplicates(["code","date","PARENT_NETPROFIT"])
    conflicts = unique[unique.duplicated("code", keep=False)].code.unique()
    good = unique[~unique.code.isin(conflicts)]
    m = f.merge(good, on="code", validate="1:1")
    missing = m.PARENT_NETPROFIT.isna() | m.date.isna()
    rel = (m.PARENT_NETPROFIT-m.value).abs()/m.value.abs().clip(lower=1)
    return dict(total=len(e), codes=int(e.code.nunique()), conflicts=len(conflicts), eligible=len(f),
                matched=len(m), missing=int(missing.sum()), same_date=int((m.date==m.announce_date).sum()),
                close_profit=int((rel < .001).sum()), both=int(((rel < .001)&(m.date==m.announce_date)).sum()),
                revised_later=int((pd.to_datetime(m.UPDATE_DATE)>m.date).sum()))


if __name__ == "__main__":
    f = pd.read_parquet(store.market_dir("cn")/"fin_pit.parquet",
                        filters=[("item","==","net_income_parent"),("avail_date","<",CUT)])
    f = f.sort_values(["avail_date","version"]).drop_duplicates(["code","report_period"])
    f = f[(~f.is_restated) & (f.doc_type=="periodic") & (f.announce_rule=="declared")]
    out = {}
    for period in ["2023-06-30", "2022-12-31"]:
        out[period] = compare(fetch(period), f[f.report_period==period])
        print(out[period])
    (HERE/"source.json").write_text(json.dumps(out,indent=2)+"\n")
