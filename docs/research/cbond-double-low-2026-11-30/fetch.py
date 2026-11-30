"""L-093 取数：A 股可转债全样本（含已退市 / 已强赎 / 已到期 / 退债）逐日价格与转股溢价率 + 对照指数。

只取数、只做覆盖率计数，不计算任何组合收益、回撤或夏普（预注册冻结前运行）。
公开免费接口、无密钥、不带任何个人信息，串行限速（每次 0.3 秒，失败退避重试）。

来源
1. 东方财富数据中心 RPT_BOND_CB_LIST（全部发行过的可转债，含 DELIST_DATE 已摘牌者与 404xxx 退债）：
   https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_BOND_CB_LIST&columns=ALL
2. 东方财富数据中心 RPTA_WEB_KZZ_LS（单只转债逐日：收盘价 FCLOSE、转股价 SWAPPRICE、转股价值 SWAPVALUE、
   转股溢价率 SWAPOR、纯债价值 PUREBONDVALUE、剩余规模 SYFE（覆盖不全））：
   https://datacenter-web.eastmoney.com/api/data/get?type=RPTA_WEB_KZZ_LS&filter=(zcode="xxxxxx")
   已摘牌转债也保留全部历史（例：128100 搜特转债 2020-03-12 至 2023-08-10、123015 蓝盾转退至 2023-07-28）。
3. 东方财富 K 线 000832 中证转债（2012-09 起）；中证官网 index-perf：000832、H00300 沪深 300 全收益。
4. AkShare interest_rate_interbank_em 3 个月 Shibor（现金收益，夏普用）。

用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I \
      docs/research/cbond-double-low-2026-11-30/fetch.py
输出
  data-raw/cbond-double-low/raw/*.json（原始下载，只留本机，不入库）
  docs/research/cbond-double-low-2026-11-30/inputs.json.gz（压缩快照：清单、逐日收盘、月末排序字段、指数、Shibor）
  docs/research/cbond-double-low-2026-11-30/inputs-manifest.json（URL、取数时间、行数、SHA-256）
"""
import datetime as dt
import gzip
import hashlib
import json
import pathlib
import time

import requests

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = ROOT / "data-raw" / "cbond-double-low" / "raw"
RAW.mkdir(parents=True, exist_ok=True)
S = requests.Session()
S.headers["User-Agent"] = "Mozilla/5.0"
MAN = {}


def now():
    return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def get_json(url, params, tries=5):
    for t in range(tries):
        try:
            r = S.get(url, params=params, timeout=30)
            return r.json()
        except Exception as e:  # noqa: BLE001
            print("retry", t, url[:60], params.get("filter", ""), e, flush=True)
            time.sleep(5 * (t + 1))
    raise SystemExit("failed " + url)


def sha(obj):
    return hashlib.sha256(json.dumps(obj, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


# 1. 清单
LIST_URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
rows, pg = [], 1
while True:
    j = get_json(LIST_URL, dict(sortColumns="PUBLIC_START_DATE", sortTypes="-1", pageSize="500", pageNumber=str(pg),
                                reportName="RPT_BOND_CB_LIST", columns="ALL", source="WEB", client="WEB"))
    rows += j["result"]["data"]
    if pg >= j["result"]["pages"]:
        break
    pg += 1
    time.sleep(0.5)
(RAW / "cb_list.json").write_text(json.dumps(rows, ensure_ascii=False))
KEEP = ["SECURITY_CODE", "SECUCODE", "SECURITY_NAME_ABBR", "TRADE_MARKET", "LISTING_DATE", "DELIST_DATE", "RATING",
        "ACTUAL_ISSUE_SCALE", "VALUE_DATE", "EXPIRE_DATE", "BOND_EXPIRE", "PAY_INTEREST_DAY", "INTEREST_RATE_EXPLAIN",
        "CONVERT_STOCK_CODE", "SECURITY_SHORT_NAME", "INITIAL_TRANSFER_PRICE", "REDEEM_TYPE", "EXECUTE_REASON_HS",
        "NOTICE_DATE_HS", "EXECUTE_START_DATEHS", "EXECUTE_END_DATE", "ISSUE_PRICE", "PAR_VALUE"]
clist = [{k: r.get(k) for k in KEEP} for r in rows]
MAN["cb_list"] = {"url": LIST_URL + "?reportName=RPT_BOND_CB_LIST&columns=ALL", "fetched_at": now(), "rows": len(clist),
                  "sha256": sha(clist), "note": "全部发行过的可转债（含已摘牌、404 退债）；评级为发行时（或最近一次）评级，非逐日点时"}
print("list", len(clist), flush=True)

# 2. 逐只逐日
VA_URL = "https://datacenter-web.eastmoney.com/api/data/get"
KEEP_FROM = "2017-06-01"   # 快照只留 2017-06 起的行（主窗口 2018 起；404 退债全留）


def rnd(x):
    return None if x is None else round(float(x), 3)


codes = [r["SECURITY_CODE"] for r in clist if r["LISTING_DATE"] or str(r["SECURITY_CODE"]).startswith("404")]
daily = {}
missing = []
for i, c in enumerate(codes):
    f = RAW / f"va_{c}.json"
    if f.exists():
        data = json.loads(f.read_text())
    else:
        j = get_json(VA_URL, dict(sty="ALL", token="894050c76af8597a853f5b408b759f5d", st="date", sr="1", source="WEB",
                                  type="RPTA_WEB_KZZ_LS", filter=f'(zcode="{c}")', p="1", ps="8000"))
        data = (j.get("result") or {}).get("data") or []
        f.write_text(json.dumps(data, ensure_ascii=False))
        time.sleep(0.3)
    if not data:
        missing.append(c)
        continue
    rows_c = sorted((d for d in data if d["DATE"][:10] >= KEEP_FROM or c.startswith("404")), key=lambda d: d["DATE"])
    daily[c] = [[d["DATE"][:10], d.get("FCLOSE"), d.get("SWAPPRICE"), rnd(d.get("SWAPVALUE")), rnd(d.get("SWAPOR"))] for d in rows_c]
    if i % 100 == 0:
        print(i, c, len(data), flush=True)
MAN["cb_daily"] = {"url": VA_URL + '?type=RPTA_WEB_KZZ_LS&filter=(zcode="<code>")', "fetched_at": now(),
                   "bonds": len(daily), "rows": sum(len(v) for v in daily.values()), "missing": missing,
                   "fields": ["date", "close", "conv_price", "conv_value", "conv_premium_pct"],
                   "sha256": sha(daily), "note": "收盘价为交易所全价（含应计利息）；上市前与停牌日沿用旧值，使用时按上市日截断；快照只留 2017-06-01 起的行，转股价值与溢价率保留 3 位小数；"
                           "快照按列压缩（dates 为全局日期表下标），读取见 common_data.load_snapshot"}
print("daily", len(daily), "missing", len(missing), flush=True)

# 3. 指数
KL = "https://push2his.eastmoney.com/api/qt/stock/kline/get"

def cached(name, fn):
    """指数与 Shibor 首次下载后存 RAW/<name>.json，重跑时复用（中证官网频繁访问会拒绝）。"""
    f = RAW / f"{name}.json"
    if f.exists():
        return json.loads(f.read_text())
    v = fn()
    f.write_text(json.dumps(v))
    return v


def _em832():
    j = get_json(KL, dict(secid="1.000832", fields1="f1,f2,f3", fields2="f51,f53", klt="101", fqt="0", beg="0", end="20500101", lmt="10000"))
    return [[k.split(",")[0], float(k.split(",")[1])] for k in j["data"]["klines"]]


em832 = cached("em_000832", _em832)
MAN["em_000832"] = {"url": KL + "?secid=1.000832&klt=101", "fetched_at": now(), "rows": len(em832), "first": em832[0][0],
                    "last": em832[-1][0], "sha256": sha(em832), "note": "中证转债指数收盘"}
CS = "https://www.csindex.com.cn/csindex-home/perf/index-perf"
idx = {}


def _cs(code):
    out = {}
    for y0 in range(2012, 2027, 3):
        s, e = f"{y0}0101", f"{min(y0 + 2, 2026)}1231"
        j = get_json(CS, dict(indexCode=code, startDate=s, endDate=e))
        for r in j.get("data") or []:
            d = r["tradeDate"]
            out[d] = [f"{d[:4]}-{d[4:6]}-{d[6:]}", r["close"]]
        time.sleep(3)
    return sorted(out.values())


for code in ["000832", "H00300"]:
    idx[code] = cached(f"cs_{code}", lambda code=code: _cs(code))
    MAN[f"cs_{code}"] = {"url": CS + f"?indexCode={code}", "fetched_at": now(), "rows": len(idx[code]),
                         "first": idx[code][0][0], "last": idx[code][-1][0], "sha256": sha(idx[code])}
    print(code, len(idx[code]), flush=True)

# 4. Shibor 3M
import akshare as ak  # noqa: E402



def _shibor():
    d = ak.interest_rate_interbank_em(market="上海银行同业拆借市场", symbol="Shibor人民币", indicator="3月")
    return sorted([[str(r.iloc[0])[:10], float(r.iloc[1])] for _, r in d.iterrows()])


shibor = cached("shibor_3m", _shibor)
MAN["shibor_3m"] = {"url": "akshare.interest_rate_interbank_em(Shibor人民币, 3月)", "fetched_at": now(), "rows": len(shibor),
                    "sha256": sha(shibor)}

DATES = sorted({r[0] for v in daily.values() for r in v})
DPOS = {d: k for k, d in enumerate(DATES)}


def enc(xs, sc):
    """整数化（× sc）后按只差分；缺值保留 null、不打断差分基准。"""
    out, prev = [], None
    for x in xs:
        if x is None:
            out.append(None)
            continue
        q = int(round(float(x) * sc))
        out.append(q if prev is None else q - prev)
        prev = q
    return out


def dd(ds):
    return ds[:1] + [b - a for a, b in zip(ds, ds[1:])]


# 列式压缩：d 日期下标差分；c 收盘 × 1000、p 转股价 × 100、r 溢价率（%）× 100，各自差分。
# 转股价值不入快照：由 收盘 ÷ (1 + 溢价率 / 100) 还原（误差 < 0.01%）。
cols = {c: {"d": dd([DPOS[r[0]] for r in v]), "c": enc([r[1] for r in v], 1000), "p": enc([r[2] for r in v], 100),
            "r": enc([r[4] for r in v], 100)} for c, v in daily.items()}
snap = {"dates": DATES, "cb_list": clist, "cb_daily_cols": cols, "em_000832": em832, "cs_000832": idx["000832"], "cs_H00300": idx["H00300"],
        "shibor_3m": shibor}
with gzip.open(HERE / "inputs.json.gz", "wt", encoding="utf-8") as fh:
    json.dump(snap, fh, ensure_ascii=False, separators=(",", ":"))
MAN["snapshot_sha256"] = sha(snap)
(HERE / "inputs-manifest.json").write_text(json.dumps(MAN, ensure_ascii=False, indent=1) + "\n")
print("written")
