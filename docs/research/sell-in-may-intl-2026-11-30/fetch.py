"""L-104 取数与数据质量检查（不计算任何收益统计）。

- MSCI 国家指数月末点位（app2.msci.com 公开图表接口；只能取 2000-12 起），20 个市场 ×
  {GRTR 美元（主判定）、NETR 美元、STRD 美元、GRTR 本币}，存到 worktree 的 `.local/sell-in-may-intl/`
  （.gitignore 已忽略 `.local/`）。MSCI 数据受许可约束，**不提交进仓库**，只把来源、条数、首末日期与
  SHA-256 写进本目录 `inputs-manifest.json`。
- FRED TB3MS（美国 3 个月国库券，公共领域）与 OECD 3 个月同业利率（只记录可得性，未用于判定或报告）→ 本目录 `inputs-fred.json`（提交）。
- 质量检查：月份连续、点位为正、没有连续相同点位（停更）、与 Yahoo 国家 ETF 复权收盘月收益的相关系数
  （只用来确认代码对应的国家，相关 ≥ 0.85 才算对上）；|月收益| > 40% 的个数。不按月份分组，不算任何策略。

用法（worktree 根目录）：
  /Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/sell-in-may-intl-2026-11-30/fetch.py
"""
import hashlib
import io
import json
import pathlib
import time
import urllib.request

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CACHE = ROOT / ".local" / "sell-in-may-intl"
UA = {"User-Agent": "Mozilla/5.0 (research script)"}

# 名单规则见 SPEC 第 0 节：Bouman & Jacobsen (2002) 的 37 国 − 本项目已用过的 16 国 − MSCI 指数未连续计算到 2026-10 的俄罗斯。
# (英文名, 中文名, MSCI 代码, 本币, 核对用 Yahoo ETF, OECD 3 个月利率 FRED 代码或 None, 发达/新兴)
MARKETS = [
    ("Argentina", "阿根廷", "903200", "ARS", "ARGT", None, "EM"),
    ("Austria", "奥地利", "904000", "EUR", "EWO", "IR3TIB01EZM156N", "DM"),
    ("Brazil", "巴西", "907600", "BRL", "EWZ", "IR3TIB01BRM156N", "EM"),
    ("Chile", "智利", "915200", "CLP", "ECH", "IR3TIB01CLM156N", "EM"),
    ("Finland", "芬兰", "924600", "EUR", "EFNL", "IR3TIB01EZM156N", "DM"),
    ("Greece", "希腊", "930000", "EUR", "GREK", "IR3TIB01EZM156N", "EM"),
    ("Indonesia", "印尼", "105767", "IDR", "EIDO", "IR3TIB01IDM156N", "EM"),
    ("Ireland", "爱尔兰", "937200", "EUR", "EIRL", "IR3TIB01EZM156N", "DM"),
    ("Jordan", "约旦", "940000", "JOD", None, None, "FM"),
    ("Korea", "韩国", "941000", "KRW", "EWY", "IR3TIB01KRM156N", "EM"),
    ("Malaysia", "马来西亚", "105768", "MYR", "EWM", None, "EM"),
    ("Mexico", "墨西哥", "848400", "MXN", "EWW", "IR3TIB01MXM156N", "EM"),
    ("NewZealand", "新西兰", "955400", "NZD", "ENZL", "IR3TIB01NZM156N", "DM"),
    ("Philippines", "菲律宾", "860800", "PHP", "EPHE", None, "EM"),
    ("Portugal", "葡萄牙", "962000", "EUR", "PGAL", "IR3TIB01EZM156N", "DM"),
    ("Singapore", "新加坡", "998100", "SGD", "EWS", None, "DM"),
    ("SouthAfrica", "南非", "971000", "ZAR", "EZA", "IR3TIB01ZAM156N", "EM"),
    ("Taiwan", "台湾", "915800", "TWD", "EWT", None, "EM"),
    ("Thailand", "泰国", "105769", "THB", "THD", None, "EM"),
    ("Turkey", "土耳其", "979200", "TRY", "TUR", "IR3TIB01TRM156N", "EM"),
]
VARIANTS = [("GRTR", "USD"), ("NETR", "USD"), ("STRD", "USD"), ("GRTR", "LOCAL")]
START, END = "19970101", "20261130"


def get(url, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if k == tries - 1:
                raise
            time.sleep(2 + 3 * k)


def msci(code, variant, ccy):
    url = ("https://app2.msci.com/products/service/index/indexmaster/getLevelDataForGraph?"
           f"currency_symbol={ccy}&index_variant={variant}&start_date={START}&end_date={END}"
           f"&data_frequency=END_OF_MONTH&index_codes={code}")
    return get(url)


def levels(raw):
    j = json.loads(raw)
    if "indexes" not in j:
        return pd.Series(dtype=float)
    d = j["indexes"]["INDEX_LEVELS"]
    s = pd.Series({pd.Period(str(x["calc_date"])[:6], "M"): float(x["level_eod"]) for x in d}).sort_index()
    return s


def yahoo_monthly(tk):
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/{tk}?period1=946684800&period2=1798761600"
           "&interval=1mo&events=div")
    r = json.loads(get(url))["chart"]["result"][0]
    ts = pd.to_datetime(r["timestamp"], unit="s")
    c = r["indicators"]["adjclose"][0]["adjclose"]
    s = pd.Series(c, index=ts.to_period("M"))
    s = s[~s.index.duplicated(keep="last")].dropna()
    return s


def fred(series):
    raw = get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}")
    df = pd.read_csv(io.BytesIO(raw))
    df.columns = ["date", "v"]
    df["v"] = pd.to_numeric(df["v"], errors="coerce")
    df = df.dropna()
    return {r.date[:7]: float(r.v) for r in df.itertuples()}


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    manifest = {"source": "MSCI app2 getLevelDataForGraph END_OF_MONTH（2000-12 起）；Yahoo chart（只用于核对代码）；FRED",
                "fetched_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "markets": []}
    for en, zh, code, ccy, etf, oecd, cls in MARKETS:
        row = {"market": en, "zh": zh, "msci_code": code, "local_ccy": ccy, "class": cls, "variants": {}}
        for variant, cur in VARIANTS:
            c = ccy if cur == "LOCAL" else cur
            raw = msci(code, variant, c)
            fn = CACHE / f"{en}_{variant}_{cur}.json"
            fn.write_bytes(raw)
            s = levels(raw)
            if len(s) == 0:
                row["variants"][f"{variant}_{cur}"] = {"file": fn.name, "n": 0, "note": "接口无数据"}
                time.sleep(0.4)
                continue
            idx = s.index
            full = pd.period_range(idx[0], idx[-1], freq="M")
            r = s.pct_change().dropna()
            row["variants"][f"{variant}_{cur}"] = {
                "file": fn.name, "sha256": hashlib.sha256(raw).hexdigest(), "n": int(len(s)),
                "first": str(idx[0]), "last": str(idx[-1]), "missing_months": int(len(full) - len(s)),
                "nonpositive": int((s <= 0).sum()), "repeated_levels": int((s.diff() == 0).sum()),
                "abs_ret_gt_40pct": int((r.abs() > 0.40).sum()),
            }
            time.sleep(0.4)
        if etf:
            try:
                y = yahoo_monthly(etf).pct_change().dropna()
                m = levels((CACHE / f"{en}_GRTR_USD.json").read_bytes()).pct_change().dropna()
                j = pd.concat([y, m], axis=1, join="inner").dropna()
                row["etf_check"] = {"etf": etf, "months": int(len(j)), "corr": round(float(j.corr().iloc[0, 1]), 4),
                                    "first": str(j.index[0])}
            except Exception as e:  # noqa: BLE001
                row["etf_check"] = {"etf": etf, "error": str(e)[:120]}
        else:
            row["etf_check"] = {"etf": None, "note": "无美国上市国家 ETF；用 NETR/STRD 与 GRTR 的一致性核对"}
        manifest["markets"].append(row)
        print(en, code, row["variants"]["GRTR_USD"]["first"], row["variants"]["GRTR_USD"]["last"],
              row["variants"]["GRTR_USD"]["n"], row["etf_check"])
    fr = {"TB3MS": fred("TB3MS")}
    for s in sorted({m[5] for m in MARKETS if m[5]}):
        try:
            fr[s] = fred(s)
        except Exception as e:  # noqa: BLE001
            fr[s] = {"error": str(e)[:120]}
        time.sleep(0.4)
    (HERE / "inputs-fred.json").write_text(json.dumps(fr, ensure_ascii=False, sort_keys=True))
    manifest["fred"] = {k: ({"first": min(v), "last": max(v), "n": len(v)} if "error" not in v else v) for k, v in fr.items()}
    manifest["fred_sha256"] = hashlib.sha256((HERE / "inputs-fred.json").read_bytes()).hexdigest()
    (HERE / "inputs-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1))
    print(json.dumps(manifest["fred"], indent=0))


if __name__ == "__main__":
    main()
