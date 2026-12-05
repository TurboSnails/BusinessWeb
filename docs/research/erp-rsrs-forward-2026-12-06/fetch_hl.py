"""L-140 核对用：中证指数官网 index-perf 的 000300 日开高低收（2005 起），与 L-135 用的新浪序列逐日核对。
用法（仓库根目录）：python3 -I docs/research/erp-rsrs-forward-2026-12-06/fetch_hl.py → inputs/csindex-000300-ohlc.json（取数日 2026-12-06）。
只保存 000300 价格指数开高低收（中证官网公开数据），本机 Python urllib 访问中证接口会挂起，照 L-135 fetch.py 用 curl。"""
import json
import pathlib
import subprocess
import time

OUT = pathlib.Path(__file__).resolve().parent / "inputs"
OUT.mkdir(exist_ok=True)


def get(url):
    for a in range(5):
        r = subprocess.run(["curl", "-s", "-m", "60", "-A", "Mozilla/5.0", "-H", "Referer: https://www.csindex.com.cn/", url],
                           capture_output=True)
        if r.returncode == 0 and r.stdout:
            return r.stdout
        time.sleep(20 * (a + 1))
    raise RuntimeError(url)


def main():
    rows = {}
    for y in range(2004, 2027, 4):
        j = json.loads(get(f"https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=000300"
                           f"&startDate={y}0101&endDate={y + 3}1231"))
        for r in j.get("data") or []:
            if r.get("close") and r["close"] > 0:
                d = r["tradeDate"]
                rows[d] = [f"{d[:4]}-{d[4:6]}-{d[6:]}", r.get("open"), r.get("high"), r.get("low"), r["close"]]
        time.sleep(6)
    (OUT / "csindex-000300-ohlc.json").write_text(json.dumps({"source": "csindex index-perf 000300，行：[日期, 开, 高, 低, 收]",
                                                              "rows": [rows[k] for k in sorted(rows)]}))
    print(len(rows))


if __name__ == "__main__":
    main()
