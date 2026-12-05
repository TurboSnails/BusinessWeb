"""取数（L-135）：沪深 300 日线开高低收（新浪）+ 中证官网 H00300 全收益与 000300 收盘/成交额。
用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/cn-timing-frontier-2026-12-06/fetch.py
→ inputs/*.json（原样快照，取数日 2026-12-06）。本机 Python urllib 访问中证接口会挂起，改用 curl。"""
import json
import pathlib
import subprocess
import time

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "inputs"
OUT.mkdir(exist_ok=True)


def get(url, referer):
    for a in range(5):
        r = subprocess.run(["curl", "-s", "-m", "60", "-A", "Mozilla/5.0", "-H", f"Referer: {referer}", url],
                           capture_output=True)
        if r.returncode == 0 and r.stdout:
            return r.stdout
        time.sleep(20 * (a + 1))
    raise RuntimeError(url)


def sina():
    b = get("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData"
            "?symbol=sh000300&scale=240&ma=no&datalen=10000", "https://finance.sina.com.cn/")
    (OUT / "sina-000300.json").write_bytes(b)


def csindex(code):
    rows = {}
    for y in range(2004, 2027, 4):
        j = json.loads(get(f"https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={code}"
                           f"&startDate={y}0101&endDate={y + 3}1231", "https://www.csindex.com.cn/"))
        for r in j.get("data") or []:
            if r.get("close") and r["close"] > 0:
                d = r["tradeDate"]
                rows[d] = [f"{d[:4]}-{d[4:6]}-{d[6:]}", r["close"], r.get("tradingValue")]
        time.sleep(6)
    (OUT / f"csindex-{code}.json").write_text(json.dumps({"source": "csindex index-perf，行：[日期, 收盘, 成交额(亿元)]",
                                                           "rows": [rows[k] for k in sorted(rows)]}))


if __name__ == "__main__":
    sina()
    for c in ["H00300", "000300"]:
        csindex(c)
