"""L-133 取数与数据质量检查（不计算任何收益统计、不按月份分组）。

1. MSCI 国家指数（标准指数，GRTR 含毛股息，美元）月末点位，app2.msci.com 公开图表接口（2000-12 起）。
   候选代码池 = 「9 + ISO 数字码 + 00」规则下 L-104 名单之外的国家 + MSCI 改码的 1057xx 段与已知个别代码。
   每个返回数据的代码用美国上市国家 ETF 复权月收益相关系数确认对应国家（≥ 0.85 才算对上）；
   没有 ETF 的，用 MSCI 官网索引页标题（WebSearch 结果）确认，写进 manifest。
   MSCI 数据受许可约束，不提交：缓存在 worktree `.local/l133/msci/`，只把来源、条数、首末月份、SHA-256 写进
   本目录 `inputs-manifest.json`。
2. 美联储 FOMC 历史日程页（公共领域）→ `fomc-dates.json`（只含预定会议的公告日；不含临时会议、电话会议、表决通报）。
3. FRED TB3MS（现金）→ `inputs-fred.json`（提交）。

用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/options-calendar-frontier-2026-12-06/fetch.py
"""
import hashlib
import io
import json
import pathlib
import re
import ssl
import time
import urllib.request

import certifi
import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CACHE = ROOT / ".local" / "l133" / "msci"
FED = ROOT / ".local" / "l133"
UA = {"User-Agent": "Mozilla/5.0 (research script)"}
CTX = ssl.create_default_context(cafile=certifi.where())

# (MSCI 代码, 候选名称/备注) —— 名称以 ETF 相关或官网页标题确认后为准
POOL = [
    ("935600", "India"), ("937600", "Israel?"), ("961600", "Poland"), ("920000", "Czech Republic"),
    ("934800", "Hungary"), ("917000", "Colombia"), ("960400", "Peru"), ("958600", "Pakistan"),
    ("914400", "Sri Lanka"), ("105765", "Morocco"), ("105766", "Egypt"),
    ("105770", "?"), ("105771", "?"), ("105772", "?"), ("105773", "?"), ("105774", "?"), ("105775", "?"),
    ("105776", "?"), ("105777", "?"), ("105778", "?"), ("105779", "?"),
    ("133713", "Kuwait"), ("133715", "Qatar"), ("133717", "UAE"), ("705405", "Saudi Arabia"),
] + [(str(c), "?") for c in (133710, 133711, 133712, 133714, 133716, 133718, 133719, 133720, 106330, 106331, 106332, 106333, 106334, 106335, 106336, 106337, 106338, 106339)]
# 核对用 ETF（Yahoo 复权月收益）：用于识别代码对应的国家
ETFS = {"INDA": "India", "EIS": "Israel", "EPOL": "Poland", "GXG": "Colombia", "EPU": "Peru", "PAK": "Pakistan",
        "EGPT": "Egypt", "QAT": "Qatar", "UAE": "UAE", "KSA": "Saudi Arabia", "VNM": "Vietnam", "KWT": "Kuwait",
        "EPHE": "Philippines", "EIDO": "Indonesia", "EWM": "Malaysia", "THD": "Thailand", "TUR": "Turkey",
        "EZA": "South Africa", "ECH": "Chile", "EWZ": "Brazil", "EWW": "Mexico", "EWY": "Korea", "EWT": "Taiwan",
        "ARGT": "Argentina", "GREK": "Greece", "NGE": "Nigeria", "FXI": "China", "EWS": "Singapore"}
START, END = "19970101", "20261130"


def get(url, tries=8):
    last = None
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60, context=CTX) as r:
                raw = r.read()
            if raw.lstrip().startswith(b"<html"):
                raise RuntimeError("503 html")
            return raw
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(6 + 4 * k)
    raise RuntimeError(f"{url}: {last}")


def msci(code):
    url = ("https://app2.msci.com/products/service/index/indexmaster/getLevelDataForGraph?"
           f"currency_symbol=USD&index_variant=GRTR&start_date={START}&end_date={END}"
           f"&data_frequency=END_OF_MONTH&index_codes={code}")
    return get(url)


def levels(raw):
    j = json.loads(raw)
    d = j.get("indexes", {}).get("INDEX_LEVELS", [])
    return pd.Series({pd.Period(str(x["calc_date"])[:6], "M"): float(x["level_eod"]) for x in d}, dtype=float).sort_index()


def yahoo_monthly(tk):
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/{tk}?period1=946684800&period2=1798761600"
           "&interval=1mo&events=div")
    r = json.loads(get(url, tries=3))["chart"]["result"][0]
    ts = pd.to_datetime(r["timestamp"], unit="s")
    s = pd.Series(r["indicators"]["adjclose"][0]["adjclose"], index=ts.to_period("M"))
    return s[~s.index.duplicated(keep="last")].dropna()


def fred(series):
    raw = get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}")
    df = pd.read_csv(io.BytesIO(raw))
    df.columns = ["date", "v"]
    df["v"] = pd.to_numeric(df["v"], errors="coerce")
    return {r.date[:7]: float(r.v) for r in df.dropna().itertuples()}


MONTHS = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August",
                                       "September", "October", "November", "December"], 1)}


def fomc_dates():
    """预定会议的公告日（会议最后一天）。1994–2020 用 fomchistorical{y}.htm，2021 起用 fomccalendars.htm。"""
    out = []
    for y in range(1994, 2021):
        p = FED / f"fomc{y}.htm"
        if not p.exists():
            p.write_bytes(get(f"https://www.federalreserve.gov/monetarypolicy/fomchistorical{y}.htm"))
        html = p.read_text(errors="ignore")
        for h in re.findall(r"<h5[^>]*>([^<]*Meeting - \d{4}[^<]*)</h5>", html):
            if "unscheduled" in h.lower() or "cancelled" in h.lower():
                continue
            m2 = re.match(r"\s*[A-Za-z]+\s+\d+-([A-Za-z]+)\s+(\d+)\s+Meeting", h)  # 如 January 31-February 1
            if m2:
                out.append(f"{y}-{MONTHS[m2.group(1)]:02d}-{int(m2.group(2)):02d}")
                continue
            m = re.match(r"\s*([A-Za-z]+)(?:/([A-Za-z]+))?\s+(\d+)(?:-(\d+))?\s+Meeting", h)
            mon1, mon2, d1, d2 = m.groups()
            mon = mon2 or mon1
            day = int(d2 or d1)
            mon = {"Jan": "January", "Feb": "February", "Apr": "April", "Jul": "July", "Aug": "August",
                   "Oct": "October", "Nov": "November", "Dec": "December", "Mar": "March", "Jun": "June",
                   "Sep": "September", "May": "May"}.get(mon, mon)
            out.append(f"{y}-{MONTHS[mon]:02d}-{day:02d}")
    p = FED / "fomccal.htm"
    if not p.exists():
        p.write_bytes(get("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"))
    html = p.read_text(errors="ignore")
    blocks = re.split(r'<h4><a id="\d+">(\d{4}) FOMC Meetings</a></h4>', html)
    for i in range(1, len(blocks), 2):
        y = int(blocks[i])
        if y < 2021 or y > 2026:
            continue
        rows = re.findall(r"fomc-meeting__month[^>]*><strong>([^<]+)</strong>.*?fomc-meeting__date[^>]*>([^<]+)<",
                          blocks[i + 1], re.S)
        for mon, d in rows:
            if "notation" in d.lower() or "unscheduled" in d.lower():
                continue
            mon = mon.split("/")[-1]
            mon = {"Apr": "April", "Jan": "January", "Feb": "February", "Oct": "October", "Nov": "November",
                   "May": "May"}.get(mon, mon)
            day = int(re.findall(r"\d+", d)[-1])
            out.append(f"{y}-{MONTHS[mon]:02d}-{day:02d}")
    return sorted(set(out))


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    etf = {}
    for tk in ETFS:
        try:
            etf[tk] = yahoo_monthly(tk).pct_change().dropna()
        except Exception as e:  # noqa: BLE001
            print("ETF", tk, "失败", str(e)[:80])
        time.sleep(0.3)
    manifest = {"source": "MSCI app2 getLevelDataForGraph GRTR USD END_OF_MONTH（2000-12 起）；Yahoo chart 国家 ETF（只用于识别代码）",
                "fetched_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "codes": []}
    for code, note in POOL:
        fn = CACHE / f"{code}_GRTR_USD.json"
        if fn.exists() and fn.read_bytes().lstrip().startswith(b"{"):
            raw = fn.read_bytes()  # 复用缓存（接口经常 503）
        else:
            try:
                raw = msci(code)
            except Exception as e:  # noqa: BLE001
                manifest["codes"].append({"code": code, "note": note, "error": str(e)[-60:]})
                print(code, note, "取数失败")
                continue
            fn.write_bytes(raw)
        s = levels(raw)
        row = {"code": code, "note": note, "file": fn.name, "sha256": hashlib.sha256(raw).hexdigest(), "n": int(len(s))}
        if len(s):
            full = pd.period_range(s.index[0], s.index[-1], freq="M")
            r = s.pct_change().dropna()
            row.update({"first": str(s.index[0]), "last": str(s.index[-1]), "missing_months": int(len(full) - len(s)),
                        "nonpositive": int((s <= 0).sum()), "repeated_levels": int((s.diff() == 0).sum()),
                        "abs_ret_gt_40pct": int((r.abs() > 0.40).sum())})
            best = []
            for tk, y in etf.items():
                j = pd.concat([y, r], axis=1, join="inner").dropna()
                if len(j) >= 24:
                    best.append((round(float(j.corr().iloc[0, 1]), 4), tk, ETFS[tk], int(len(j))))
            best.sort(reverse=True)
            row["etf_top3"] = best[:3]
        manifest["codes"].append(row)
        print(code, note, row.get("first"), row.get("last"), row["n"], row.get("etf_top3", [])[:2])
        time.sleep(2)
    (HERE / "inputs-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1))
    fr = {"TB3MS": fred("TB3MS")}
    (HERE / "inputs-fred.json").write_text(json.dumps(fr))
    fd = fomc_dates()
    (HERE / "fomc-dates.json").write_text(json.dumps({"source": "federalreserve.gov fomchistorical{1994..2020}.htm + fomccalendars.htm（2021–2026）；预定会议公告日",
                                                      "dates": fd}, indent=0))
    print("FOMC", len(fd), fd[:3], fd[-3:])


if __name__ == "__main__":
    main()
