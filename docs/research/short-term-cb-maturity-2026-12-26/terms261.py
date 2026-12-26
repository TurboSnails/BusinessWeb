"""As-of contract terms. Ex-post settlement evidence is separate from limit decisions."""

from itertools import groupby

from fetch261 import DS, HERE, IX, load, read, roster, save


def build():
    ss = load("fields.csv")
    dates = {k: list(g) for k, g in groupby(ss, key=lambda x: x["code"])}
    out = []
    paid_extra = "1225516358"
    quotes = read(HERE / "quotes.json.gz")
    for k, r in roster().items():
        fields = dates.get(k, [])
        results = [x for x in fields if x["result"] == "1"]
        notes = [x for x in fields if x["result"] == "0"]
        trades = [x for x in notes if x["last"] and x["day"] <= x["last"]]
        final = trades[-1]["last"] if trades else ""
        paid = [x for x in fields if x["pay"]]
        net = [x for x in notes if x["net"]]
        for n in [0, 5]:
            d = DS[IX[final] - n] if final in IX else ""
            history = [x for x in notes if x["day"] < d]
            times = [x for x in history if x["last"]]
            prices = [x for x in history if x["gross"]]
            risks = [x for x in history if int(x["risk"])]
            status = "ok"
            if not quotes[k]:
                status = "no_active_market"
            elif not final:
                status = "missing_last"
            elif risks:
                status = "public_risk"
            elif not times or times[-1]["last"] != final:
                status = "no_prior_date"
            elif not prices:
                status = "no_prior_price"
            elif len({x["gross"] for x in prices}) > 1:
                status = "conflict"
            elif d not in IX:
                status = "bad_date"
            out.append(
                dict(
                    **r,
                    lead=n,
                    status=status,
                    entry=d,
                    last=final,
                    time_id=times[-1]["id"] if times else "",
                    price_id=prices[-1]["id"] if prices else "",
                    gross=prices[-1]["gross"] if prices else "",
                    risk=risks[0]["id"] if risks else "",
                    personal=net[-1]["net"] if net else "",
                    tax_id=net[-1]["id"] if net else "",
                    pay=paid[-1]["pay"] if paid else "",
                    result=results[-1]["id"]
                    if results
                    else (paid_extra if k == "113579" else ""),
                )
            )
    return out


if __name__ == "__main__":
    from collections import Counter

    x = build()
    save("terms.csv", x)
    for n in [0, 5]:
        rows = [r for r in x if r["lead"] == n]
        print(n, Counter(r["status"] for r in rows))
        for r in rows:
            if r["status"] in ("no_active_market",):
                continue
            q = read(HERE / "quotes.json.gz")[r["code"]]
            if (
                r["status"] not in ("ok", "no_prior_price", "no_prior_date")
                or not r["result"]
                or not r["pay"]
                or max(q) != r["last"]
            ):
                print(
                    r["code"],
                    r["name"],
                    r["status"],
                    r["last"],
                    max(q),
                    r["pay"],
                    r["result"],
                )
