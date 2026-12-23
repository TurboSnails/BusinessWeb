"""抓新浪可转债日线（开高低收量），2023-10-31 之后的行不落盘。单线程、间隔 1.5–2 秒、可续跑；连续 5 次失败即停。
请求由 akshare 发出，只含转债代码。运行（仓库根目录）：research-py/.venv/bin/python -I <本文件>"""
import gzip, json, random, signal, sys, time
from pathlib import Path

import akshare as ak
import pandas as pd

ROOT = Path(__file__).resolve().parents[5]
OUT = ROOT / "research-py/factor-data/cn/cb"
PARTS = OUT / "sina_parts"
PARTS.mkdir(parents=True, exist_ok=True)
CUT = "2023-10-31"

snap = json.load(gzip.open(ROOT / "docs/research/cbond-double-low-2026-11-30/inputs.json.gz"))
todo = sorted(r["SECURITY_CODE"] for r in snap["cb_list"]
              if r["LISTING_DATE"] and r["LISTING_DATE"][:10] <= CUT and r["SECURITY_CODE"][:2] in ("11", "12"))
# 1260xx 是 2007–2009 年沪市分离交易可转债（2016 年前全部退市），新浪无数据；不请求，记进 missing
skipped = [c for c in todo if c.startswith("1260")]
print("目标", len(todo), "跳过 1260", len(skipped), flush=True)


def _timeout(*_):
    raise TimeoutError("单次请求超过 60 秒")


signal.signal(signal.SIGALRM, _timeout)     # akshare 的请求不设超时，卡住时靠它跳出
fails = 0
for k, c in enumerate(todo, 1):
    f, e = PARTS / f"{c}.parquet", PARTS / f"{c}.empty"
    if c in skipped or f.exists() or e.exists():
        continue
    sym = ("sh" if c.startswith("11") else "sz") + c
    try:
        signal.alarm(60)
        x = ak.bond_cb_daily_sina(symbol=sym)
        signal.alarm(0)
        if x is None or not len(x):
            raise ValueError("空返回")
        x["date"] = x["date"].astype(str)
        x = x[x["date"] <= CUT]
        if len(x):
            x[["date", "open", "high", "low", "close", "volume"]].assign(code=c).to_parquet(f.with_suffix(".tmp"), index=False)
            f.with_suffix(".tmp").rename(f)
        else:
            e.write_text("截断后无行")
        fails = 0
    except Exception as err:  # noqa: BLE001
        signal.alarm(0)
        fails += 1
        print("失败", sym, type(err).__name__, str(err)[:120], flush=True)
        if fails >= 5:
            print("连续 5 次失败，停止", flush=True)
            sys.exit(2)
        time.sleep(10)
    if k % 25 == 0:
        print("进度", k, len(todo), flush=True)
    time.sleep(random.uniform(1.5, 2.0))

parts = [pd.read_parquet(p) for p in sorted(PARTS.glob("*.parquet"))]
df = pd.concat(parts, ignore_index=True).sort_values(["code", "date"])
assert df["date"].max() <= CUT
df.to_parquet(OUT / "sina_daily.parquet", index=False)
man = df.groupby("code")["date"].agg(rows="size", first="min", last="max").reset_index()
man.to_csv(OUT / "sina_manifest.csv", index=False)
missing = sorted(set(todo) - set(man.code))
(OUT / "sina_missing.json").write_text(json.dumps(missing))
print("完成", len(man), "只", len(df), "行；缺", len(missing), missing[:20], flush=True)
