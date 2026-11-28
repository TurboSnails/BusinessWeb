"""生成 data-raw/hk-short-south 的文件清单（SHA-256、行数、起止），供 SOURCES.md 使用。用法：python3 -I manifest_raw.py <raw 目录>"""
import hashlib, json, os, sys, glob
raw = sys.argv[1]
def sha(p): return hashlib.sha256(open(p, "rb").read()).hexdigest()
out = []
for f in ["em-south-deal-002.json", "em-south-deal-004.json", "em-south-deal-006.json"]:
    p = os.path.join(raw, f); d = json.load(open(p)); ds = sorted(x["TRADE_DATE"][:10] for x in d["data"])
    t = d["pages_log"][0]["t"]
    out.append((f, d["pages_log"][0]["url"].replace("pageNumber=1", "pageNumber={1..%d}" % len(d["pages_log"])), t, len(ds), ds[0], ds[-1], sha(p)))
hold = sorted(glob.glob(os.path.join(raw, "em-hold", "20*.json")))
if hold:
    rows = 0; h = hashlib.sha256()
    for p in hold:
        rows += json.load(open(p))["count"]; h.update(open(p, "rb").read())
    first = json.load(open(hold[0])); last = json.load(open(hold[-1]))
    out.append((f"em-hold/YYYY-MM-DD.json（{len(hold)} 个文件）", first["log"][0]["url"].replace(first["day"], "{日期}"), f'{first["log"][0]["t"]} 至 {last["log"][-1]["t"]}', rows, first["day"], last["day"], "合并哈希（按文件名顺序拼接）" + h.hexdigest()))
for f, url, n in [("hkexnews-mutualmarket-hk.html", "https://www3.hkexnews.hk/sdw/search/mutualmarket.aspx?t=hk", None),
                  ("sfc-aggregated-page.html", "https://www.sfc.hk/en/Regulatory-functions/Market/Short-position-reporting/Aggregated-reportable-short-positions-of-specified-shares", None),
                  ("wayback-cdx-dayquot-e.txt", "https://web.archive.org/cdx/search/cdx?url=hkex.com.hk/eng/stat/smstat/dayquot/d*&output=txt&fl=original,timestamp,statuscode,length&filter=statuscode:200&collapse=urlkey", None),
                  ("wayback-cdx-dayquot-c.txt", "（同上，chi 路径）", None),
                  ("wayback-cdx-ashtmain.txt", "https://web.archive.org/cdx/search/cdx?url=hkex.com.hk/eng/stat/smstat/ssturnover/ncms/ASHTMAIN.HTM&output=txt&fl=original,timestamp,statuscode,length&filter=statuscode:200&collapse=timestamp:8", None),
                  ("hkex-docs/CT15723E.pdf", "https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2023/CT15723E.pdf", None),
                  ("hkex-ams/FY_2023-Annual-Market-Stat_Eng.pdf", "https://www.hkex.com.hk/-/media/HKEX-Market/Market-Data/Statistics/Consolidated-Reports/Annual-Market-Statistics/FY_2023-Annual-Market-Stat_Eng.pdf", None)]:
    p = os.path.join(raw, f)
    if not os.path.exists(p): continue
    lines = sum(1 for _ in open(p, "rb")) if f.endswith(".txt") else None
    out.append((f, url, "2026-11-28", lines if lines is not None else "—", "—", "—", sha(p)))
print("| 文件 | URL / 参数 | 取数时间（UTC） | 行数 | 起 | 止 | SHA-256 |\n|---|---|---|---:|---|---|---|")
for r in out: print("| `" + r[0] + "` | " + " | ".join(str(x) for x in r[1:6]) + " | `" + str(r[6]) + "` |")
