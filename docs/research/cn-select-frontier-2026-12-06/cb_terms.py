"""L-137 可转债条款解析（只解析发行条款文字，不涉及任何收益）。主实现 run.py 使用；replicate.py 另写一份不 import。"""
import json
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent

CN_NUM = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10}


def coupon_rates(txt):
    """利率说明 → 每年票面利率（%）列表。"""
    return [float(x) for x in re.findall(r"(\d+(?:\.\d+)?)\s*%", txt or "")]


def redeem_price(clause, rates):
    """到期赎回价（每 100 元面值，含最后一期利息）。解析不到返回 100 + 最后一年票息，并标记。"""
    t = (clause or "").replace("，", ",").replace("（", "(").replace("）", ")")
    m = re.search(r"到期赎回.{0,120}?(?:面值|票面面值|票面值)(?:的)?\s*(\d{3}(?:\.\d+)?)\s*%\s*(\(不含|（不含)?", t)
    if m:
        p = float(m.group(1))
        if m.group(2):  # 不含最后一期利息
            p += rates[-1] if rates else 0.0
        if 100 <= p <= 135:
            return p, True
    m = re.search(r"到期赎回.{0,120}?(\d{3}(?:\.\d+)?)\s*元", t)
    if m:
        p = float(m.group(1))
        if 100 <= p <= 135:
            # 「xxx 元(含最后一期利息)」为常见写法；写明不含的加最后一期
            tail = t[m.end():m.end() + 12]
            if "不含" in tail:
                p += rates[-1] if rates else 0.0
            return p, True
    return 100.0 + (rates[-1] if rates else 0.0), False


def call_trigger(clause):
    """有条件赎回触发比例（转股价的百分比），解析不到返回 130、并标记。"""
    t = clause or ""
    m = re.search(r"有条件赎回.{0,300}?(?:不低于|达到|超过|高于)(?:当期)?转股价(?:格)?的\s*(\d{3}(?:\.\d+)?)\s*%", t)
    if m:
        v = float(m.group(1))
        if 100 <= v <= 200:
            return v, True
    return 130.0, False


def load_terms():
    rows = json.loads((HERE / "inputs-cb-terms.json").read_text())["data"]
    out = {}
    for r in rows:
        rates = coupon_rates(r.get("INTEREST_RATE_EXPLAIN"))
        rp, ok1 = redeem_price(r.get("REDEEM_CLAUSE"), rates)
        ct, ok2 = call_trigger(r.get("REDEEM_CLAUSE"))
        out[r["SECURITY_CODE"]] = {
            "value_date": (r.get("VALUE_DATE") or "")[:10],
            "rates": rates, "years": len(rates), "redeem": rp, "redeem_parsed": ok1,
            "trigger": ct, "trigger_parsed": ok2,
        }
    return out


if __name__ == "__main__":
    T = load_terms()
    n = len(T)
    print("bonds", n, "redeem parsed", sum(v["redeem_parsed"] for v in T.values()),
          "trigger parsed", sum(v["trigger_parsed"] for v in T.values()),
          "years 5/6", sum(v["years"] in (5, 6) for v in T.values()))
    import collections
    print(collections.Counter(round(v["redeem"]) for v in T.values()).most_common(12))
    print(collections.Counter(v["trigger"] for v in T.values()).most_common(6))
    print(collections.Counter(v["years"] for v in T.values()))
