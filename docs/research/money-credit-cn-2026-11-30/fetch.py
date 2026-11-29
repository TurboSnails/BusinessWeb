"""L-082 取数：货币、信用、两融与指数全收益 → 同目录 inputs.json（冻结快照，运行时校验 SHA-256）。

来源全部是公开免费接口，串行、每次间隔 3–5 秒，User-Agent 为通用浏览器串或 research-script/1.0，不带任何个人信息。
本脚本只保存原始序列，不计算任何收益、回撤或夏普。

- 新浪 M1、M2（AkShare macro_china_money_supply_sina，统计月；L-057 同源）
- 东方财富 M1、M2（AkShare macro_china_money_supply_em，2008 起；核对用）
- BIS 信贷 / GDP 缺口（data.bis.org 批量文件 WS_CREDIT_GAP_csv_flat.zip，中国、私人非金融部门、全部贷方）
- 上交所、深交所融资融券余额（AkShare stock_margin_sse_js / stock_margin_szse_js，2010-03-31 起逐日）
- 社融增量（AkShare macro_china_social_financing，商务部，2015 起）、新增人民币贷款（macro_china_new_financial_credit，2008 起）、
  季度 GDP 累计值（macro_china_gdp，2006 起）——只用于探索
- 中证官网 index-perf 日收盘：H00300 沪深 300 全收益、H00906 中证 800 全收益、000985 中证全指（价格，两融归一用）
- 3 个月 Shibor（AkShare interest_rate_interbank_em，现金收益）

用法（worktree 根目录）：/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/money-credit-cn-2026-11-30/fetch.py
"""
import datetime as dt
import io
import json
import pathlib
import time
import urllib.request
import zipfile

import ssl

import akshare as ak
import certifi

CTX = ssl.create_default_context(cafile=certifi.where())

HERE = pathlib.Path(__file__).resolve().parent
UA = {"User-Agent": "Mozilla/5.0"}


def num(x):
    try:
        v = float(x)
        return None if v != v else v
    except (TypeError, ValueError):
        return None


out = {"fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "akshare": ak.__version__, "series": {}}
S = out["series"]

# 1. 新浪 M1、M2
d = ak.macro_china_money_supply_sina()
rows = []
for _, r in d.iterrows():
    y, m = str(r["统计时间"]).split(".")
    rows.append([f"{int(y):04d}-{int(m):02d}", num(r["货币(狭义货币M1)"]), num(r["货币(狭义货币M1)同比增长"]),
                 num(r["货币和准货币（广义货币M2）"]), num(r["货币和准货币（广义货币M2）同比增长"])])
rows.sort()
S["money_sina"] = {"fields": ["month", "m1", "m1_yoy", "m2", "m2_yoy"], "rows": [x for x in rows if x[0] >= "1995-01"]}
print("money_sina", len(S["money_sina"]["rows"]), flush=True)
time.sleep(4)

# 2. 东方财富 M1、M2（核对）
d = ak.macro_china_money_supply_em()
rows = []
for _, r in d.iterrows():
    s = str(r.iloc[0])
    y, m = s[:4], s[5:7]
    rows.append([f"{y}-{m}", num(r["货币(M1)-同比增长"]), num(r["货币和准货币(M2)-同比增长"])])
rows.sort()
S["money_em"] = {"fields": ["month", "m1_yoy", "m2_yoy"], "rows": rows}
print("money_em", len(rows), rows[0], rows[-1], flush=True)
time.sleep(4)

# 3. BIS 信贷缺口
req = urllib.request.Request("https://data.bis.org/static/bulk/WS_CREDIT_GAP_csv_flat.zip", headers={"User-Agent": "research-script/1.0"})
raw = urllib.request.urlopen(req, timeout=120, context=CTX).read()
z = zipfile.ZipFile(io.BytesIO(raw))
txt = z.read(z.namelist()[0]).decode("utf-8")
bis = {}
import csv
for r in csv.DictReader(io.StringIO(txt)):
    if not r["BORROWERS_CTY:Borrowers' country"].startswith("CN:"):
        continue
    kind = r["CG_DTYPE:Credit gap data type"][0]  # A 实际比率、B 趋势、C 缺口
    bis.setdefault(r["TIME_PERIOD:Time period or range"], {})[kind] = num(r["OBS_VALUE:Observation Value"])
S["bis_gap_cn"] = {"fields": ["quarter", "ratio_A", "trend_B", "gap_C"], "fileDate": z.infolist()[0].date_time[:3],
                   "rows": [[q, v.get("A"), v.get("B"), v.get("C")] for q, v in sorted(bis.items())]}
print("bis", len(bis), flush=True)
time.sleep(4)

# 4. 两融
for name, fn in [("margin_sse", ak.stock_margin_sse_js), ("margin_szse", ak.stock_margin_szse_js)]:
    d = fn()
    rows = [[str(r["日期"])[:10], num(r["融资余额"]), num(r["融资融券余额"])] for _, r in d.iterrows()]
    rows.sort()
    S[name] = {"fields": ["date", "fin_balance_yuan", "total_balance_yuan"], "rows": rows}
    print(name, len(rows), rows[0], rows[-1], flush=True)
    time.sleep(4)

# 5. 探索用：社融增量、新增人民币贷款、GDP
d = ak.macro_china_social_financing()
S["tsf_flow"] = {"fields": ["month", "tsf_flow_100m"], "rows": sorted([[f"{str(r['月份'])[:4]}-{str(r['月份'])[4:6]}", num(r["社会融资规模增量"])] for _, r in d.iterrows()])}
time.sleep(4)
d = ak.macro_china_new_financial_credit()
S["new_loans"] = {"fields": ["month", "new_loans_100m"], "rows": sorted([[f"{str(r['月份'])[:4]}-{str(r['月份'])[5:7]}", num(r["当月"])] for _, r in d.iterrows()])}
time.sleep(4)
d = ak.macro_china_gdp()
S["gdp_cum"] = {"fields": ["period", "gdp_cum_100m"], "rows": [[str(r["季度"]), num(r["国内生产总值-绝对值"])] for _, r in d.iterrows()]}
print("tsf", len(S["tsf_flow"]["rows"]), "loans", len(S["new_loans"]["rows"]), "gdp", len(S["gdp_cum"]["rows"]), flush=True)
time.sleep(4)

# 6. 指数（中证官网）
URL = "https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={c}&startDate={s}&endDate={e}"
for code in ["H00300", "H00906", "000985"]:
    rows, dropped = {}, 0
    for y0 in range(2005, 2027, 4):
        s, e = f"{y0}0101", f"{min(y0 + 3, 2026)}1231"
        for attempt in range(3):
            try:
                body = json.load(urllib.request.urlopen(urllib.request.Request(URL.format(c=code, s=s, e=e), headers=UA), timeout=60, context=CTX))
                break
            except Exception as ex:  # noqa: BLE001
                print("retry", code, s, ex, flush=True)
                time.sleep(30)
        assert str(body["code"]) == "200", body
        for r in body["data"]:
            dd = r["tradeDate"]
            if dd == s or dt.date(int(dd[:4]), int(dd[4:6]), int(dd[6:])).weekday() >= 5:
                dropped += 1
                continue
            rows[dd] = [f"{dd[:4]}-{dd[4:6]}-{dd[6:]}", r["close"]]
        time.sleep(5)
    S[f"idx_{code}"] = {"fields": ["date", "close"], "dropped": dropped, "rows": sorted(rows.values())}
    print(code, len(rows), flush=True)

# 7. Shibor 3M
d = ak.interest_rate_interbank_em(market="上海银行同业拆借市场", symbol="Shibor人民币", indicator="3月")
S["shibor_3m"] = {"fields": ["date", "rate_pct"], "rows": sorted([[str(r.iloc[0])[:10], num(r.iloc[1])] for _, r in d.iterrows()])}
print("shibor", len(S["shibor_3m"]["rows"]), flush=True)

(HERE / "inputs.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print("written")
