"""Offline audit of L-378. All single-plan gains are in percentage points."""
import gzip
import json
from collections import Counter
from decimal import Decimal as D, ROUND_HALF_UP
from hashlib import sha256
from statistics import mean

from capture403 import HERE, OLD, PCF, read

PRICES = HERE.parent / "short-term-twins-2026-12-25/prices.json.gz"
ORIGINAL = OLD.with_name("results.json")
CODE = "513520"


def decimal(s):
    return D(str(s).replace(",", ""))


def parse(d, item):
    response = item.get("response", {})
    if response.get("status") != 1:
        return None
    data = response.get("data") or {}
    values = {r["label"]: r.get("value")
              for key in ("baseInfoContent", "firstContent", "secondContent")
              for r in data.get(key, [])}
    if (data.get("secondDate") != d or not data.get("fileName")
            or values.get("最新公告日期") != d or values.get("基金代码") != CODE
            or not data.get("firstDate") or data["firstDate"] >= d
            or not values.get("基金份额净值(单位:元)")):
        return None
    nav = decimal(values["基金份额净值(单位:元)"])
    if nav <= 0:
        return None
    basket = decimal(values["最小申购、赎回单位资产净值(单位:元)"])
    unit = decimal(values["最小申购、赎回单位(单位:份)"])
    return dict(quoted=d, asof=data["firstDate"], file=data["fileName"],
                nav=str(nav), units=int(unit), basket=str(basket))


def high(close, nav):
    return decimal(close) >= decimal(nav)*D("1.03")


def reproduce(rows, days, prices, listings):
    out = []
    for i, r in enumerate(rows, 3):
        s, t, entry = days[i-3], days[i], days[i+1]
        assert (s, t, entry) == (r["source"], r["date"], r["entry"])
        assert r["status"] in ("cash", "sold")
        assert high(prices[s], r["unit"]) == r["high"]
        candidates = [listings[d] for d in days[i-2:i+1]
                      if listings.get(d) and listings[d]["asof"] == s]
        doc = candidates[0] if candidates else None
        ok = bool(doc)
        chosen = ok and high(prices[s], doc["nav"])
        lead = i-days.index(doc["quoted"]) if doc else None
        fresh = listings.get(entry)
        has_fresh = fresh is not None and fresh["asof"] == t
        x = dict(r, latestClose=prices[t], proof=doc, lead=lead,
                 conflict=len({decimal(z["nav"]) for z in candidates}) > 1,
                 equal=ok and decimal(r["unit"]) == decimal(doc["nav"]),
                 confirmed=chosen, earlier=chosen and lead > 0,
                 freshNav=fresh["nav"] if has_fresh else None,
                 stillHigh=high(prices[t], fresh["nav"]) if has_fresh else None)
        if ok:
            precise = decimal(doc["basket"])/doc["units"]
            x["basketConsistent"] = precise.quantize(D("0.0001"), rounding=ROUND_HALF_UP) == decimal(doc["nav"])
            x["preciseHigh"] = high(prices[s], precise)
            x["boundary"] = abs(decimal(prices[s])/D("1.03") - decimal(doc["nav"])) <= D(".00005")
        if r["status"] == "sold":
            assert r["buy"] == int(decimal(prices[entry])*1000)
            assert r["sell"] == int(decimal(prices[r["exit"]])*1000)
            x["stress"] = 100*(1-(r["sell"]-1)*999/((r["buy"]+1)*1001))
        else:
            x["stress"] = 0.
        out.append(x)
    return out


def summary(rows):
    return dict(n=len(rows), missed=sum(r["gain"] < 0 for r in rows),
                avoided=sum(r["gain"] > 0 for r in rows),
                cash=sum(r["status"] == "cash" for r in rows),
                **{key: mean(r[key] for r in rows) if rows else None
                   for key in ("gain", "free", "strict", "stress")})


def fee(amount):
    return max(D("5"), amount / 1000)


def execute(cash, previous, buy, sell):
    cap = decimal(previous)*D("1.1")
    if buy > cap:
        return cash, 0
    qty = int(cash/(cap*100))*100
    while qty and qty*cap + fee(qty*cap) > cash:
        qty -= 100
    if not qty:
        return cash, 0
    free = cash - qty*buy - fee(qty*buy)
    assert free >= 0
    return free + qty*sell - fee(qty*sell), qty


def account(rows, offset, skip):
    capital = D("100000")
    nav, end = 1., ""
    bought = skipped = misses = n = 0
    for r in rows[offset::6]:
        if r["status"] == "cash" or r["date"] < end:
            continue
        end = r["exit"]
        n += 1
        if skip and r[skip]:
            skipped += 1
            continue
        nav *= 1 - r["gain"]/100
        capital, qty = execute(capital, r["latestClose"], D(r["buy"])/1000, D(r["sell"])/1000)
        bought += qty > 0
        misses += qty == 0
    return dict(endCNY=round(float(capital), 2), fractionalPct=(nav-1)*100,
                n=n, bought=bought, skipped=skipped, unfilled=misses)


def phases(rows):
    old = json.loads(ORIGINAL.read_text())[CODE]["phases"]
    output = []
    for offset, expected in enumerate(old):
        full = account(rows, offset, None)
        rule = account(rows, offset, "high")
        pcf = account(rows, offset, "confirmed")
        assert abs(full["fractionalPct"]-expected["base"]) < 1e-9
        assert abs(rule["fractionalPct"]-expected["rule"]) < 1e-9
        output.append(dict(first=rows[offset]["date"], full=full, old=rule, pcf=pcf,
                           differenceCNY=round(pcf["endCNY"]-full["endCNY"], 2)))
    return output


def run():
    archive = read(PCF)["records"]
    listings = {d: parse(d, record) for d, record in archive.items()}
    source = read(PRICES)
    days = [r[0] for r in source["510300"]["rows"] if r[0] >= "2022-06-01"]
    prices = {r[0]: r[2] for r in source[CODE]["rows"]}
    assert sorted(archive) == days[1:-5]
    audit = reproduce(read(OLD)[CODE], days, prices, listings)
    original = [r for r in audit if r["high"]]
    verified = [r for r in audit if r["confirmed"]]
    available = [r for r in audit if r["proof"]]
    invalid = [d for d, proof in listings.items() if not proof]
    result = dict(requested=len(archive), invalid=invalid, plans=len(audit),
                  supported=len(available), equal=sum(r["equal"] for r in audit),
                  conflicts=sum(r["conflict"] for r in audit),
                  changed=[r["date"] for r in audit if r["confirmed"] != r["high"]],
                  mismatched=[r["date"] for r in available if not r["equal"]],
                  basketMismatch=[r["source"] for r in available if not r["basketConsistent"]],
                  boundary=[r["date"] for r in available if r["boundary"]],
                  preciseChanges=[r["date"] for r in available
                                  if r["basketConsistent"] and r["preciseHigh"] != r["confirmed"]],
                  daysBefore=Counter(r["lead"] for r in available),
                  original=summary(original), verified=summary(verified),
                  originalSupported=summary([r for r in original if r["proof"]]),
                  unsupported=summary([r for r in original if not r["proof"]]),
                  earlier=summary([r for r in audit if r["earlier"]]),
                  fresh={name: summary([r for r in original if r["stillHigh"] is value])
                         for value, name in [(True, "high"), (False, "low"), (None, "missing")]},
                  phases=phases(audit),
                  inputs={f.name: sha256(f.read_bytes()).hexdigest() for f in [PCF, OLD, PRICES, ORIGINAL]})
    return result, audit


if __name__ == "__main__":
    results, events = run()
    (HERE/"results.json").write_text(json.dumps(results, indent=2, allow_nan=False)+"\n")
    raw = json.dumps(events, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    (HERE/"audit.json.gz").write_bytes(gzip.compress(raw.encode(), mtime=0))
