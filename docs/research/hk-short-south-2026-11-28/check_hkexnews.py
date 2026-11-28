"""核对：东财南向持股（RPT_MUTUAL_STOCK_HOLDRANKS，MUTUAL_TYPE=002）与港交所披露易（mutualmarket.aspx?t=hk）同一天逐股对比。
用法：python3 -I check_hkexnews.py <raw 目录> <日期 YYYY-MM-DD>"""
import re, html, json, sys, os
raw, day = sys.argv[1], sys.argv[2]
t = open(os.path.join(raw, "hkexnews-mutualmarket-hk.html"), encoding="utf-8", errors="ignore").read()
asof = re.search(r"Shareholding Date:\s*([0-9/]+)", re.sub("<[^>]+>", " ", t)).group(1).replace("/", "-")
hk = {}
for r in re.findall(r"<tr>(.*?)</tr>", t, re.S)[1:]:
    txt = re.sub(r"\s+", " ", html.unescape(re.sub("<[^>]+>", " ", r)))
    m = re.search(r"Stock Code:\s*(\d+).*?Shareholding in CCASS:\s*([\d,]+).*?Issued Shares/Units:\s*([\d.]*)\s*%?", txt)
    if not m: continue
    hk[m.group(1).zfill(5)] = (int(m.group(2).replace(",", "")), float(m.group(3)) if m.group(3) else None)
em = {}
d = json.load(open(os.path.join(raw, "em-hold", day + ".json")))
for x in d["data"]:
    if x["TRADE_DATE"][:10] == day and x.get("MUTUAL_TYPE") == "002":
        em[x["SECURITY_CODE"]] = (x["HOLD_SHARES"], x["HOLD_SHARES_RATIO"])
both = set(hk) & set(em)
sh_diff = [c for c in both if hk[c][0] != em[c][0]]
pct_diff = [c for c in both if em[c][1] is not None and hk[c][1] is not None and abs(hk[c][1] - em[c][1]) > 0.011]
res = {"hkexnews_asof": asof, "em_day": day, "hkexnews_n": len(hk), "em_n": len(em), "both": len(both),
       "only_hkexnews": len(set(hk) - set(em)), "only_em": len(set(em) - set(hk)),
       "only_hkexnews_examples": sorted(set(hk) - set(em))[:10], "only_em_examples": sorted(set(em) - set(hk))[:10],
       "shares_mismatch": len(sh_diff), "shares_mismatch_examples": [(c, hk[c], em[c]) for c in sorted(sh_diff)[:5]],
       "pct_mismatch_gt_0.01pp": len(pct_diff), "pct_mismatch_examples": [(c, hk[c], em[c]) for c in sorted(pct_diff)[:5]],
       "hkexnews_zero_holdings": sum(1 for v in hk.values() if v[0] == 0)}
print(json.dumps(res, ensure_ascii=False, indent=1))
json.dump(res, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "check-hkexnews.json"), "w"), ensure_ascii=False, indent=1)
