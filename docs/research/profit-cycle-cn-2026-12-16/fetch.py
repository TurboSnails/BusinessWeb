"""L-150 取数：组装输入快照 → 同目录 inputs.json（运行时校验 SHA-256）。

只保存原始序列，不计算任何收益、回撤或夏普。
- 东方财富 PPI 同比（datacenter RPT_ECONOMY_PPI，国家统计局镜像，2006-01 起）：本研究唯一新取的数据；
  通用 User-Agent，单次请求，不带任何个人信息。
- 其余全部摘自仓库里已冻结的快照（记录来源文件 SHA-256）：
  * L-082 `money-credit-cn-2026-11-30/inputs.json`：H00300 / H00906 全收益日收盘、3 个月 Shibor、新浪 M1 / M2 同比
  * L-102 `cn-us-allocation-2026-11-30/inputs.json.gz`：000300 价格日收盘（含中证官网 PE，2011-06 起）、
    乐咕沪深 300 滚动 / 静态市盈率与市净率（月末，2005-04 起）

用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/profit-cycle-cn-2026-12-16/fetch.py
"""
import gzip
import hashlib
import json
import pathlib
import ssl
import time
import urllib.request

import certifi

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CTX = ssl.create_default_context(cafile=certifi.where())


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


out = {"fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "sources": {}, "series": {}}
S = out["series"]

# 1) 东方财富 PPI
url = ("https://datacenter-web.eastmoney.com/api/data/v1/get?columns=REPORT_DATE%2CTIME%2CBASE%2CBASE_SAME"
       "&pageNumber=1&pageSize=2000&sortColumns=REPORT_DATE&sortTypes=1&source=WEB&client=WEB&reportName=RPT_ECONOMY_PPI")
req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
js = json.loads(urllib.request.urlopen(req, context=CTX, timeout=30).read().decode("utf-8"))
rows = sorted({r["REPORT_DATE"][:7]: [r["REPORT_DATE"][:7], r["BASE_SAME"]] for r in js["result"]["data"]}.values())
S["ppi_em"] = {"fields": ["month", "ppi_yoy"], "rows": rows}
out["sources"]["ppi_em"] = url
print("ppi_em", len(rows), rows[0], rows[-1])

# 2) L-082 快照
p82 = ROOT / "docs/research/money-credit-cn-2026-11-30/inputs.json"
d82 = json.loads(p82.read_text())["series"]
for k in ("idx_H00300", "idx_H00906", "shibor_3m", "money_sina"):
    S[k] = d82[k]
out["sources"]["L-082"] = {"file": str(p82.relative_to(ROOT)), "sha256": sha(p82)}

# 3) L-102 快照
p102 = ROOT / "docs/research/cn-us-allocation-2026-11-30/inputs.json.gz"
d102 = json.loads(gzip.open(p102).read())
S["csi_000300"] = {"fields": ["date", "close", "pe_csindex"], "rows": d102["csi_000300"]}
S["lg_pe_csi300"] = {"fields": ["date", "pe_ttm", "pe_static"], "rows": d102["lg_pe_csi300"]}
S["lg_pb_csi300"] = {"fields": ["date", "pb"], "rows": d102["lg_pb_csi300"]}
out["sources"]["L-102"] = {"file": str(p102.relative_to(ROOT)), "sha256": sha(p102)}

buf = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
(HERE / "inputs.json").write_bytes(buf)
print("inputs.json sha256", hashlib.sha256(buf).hexdigest(), len(buf))
