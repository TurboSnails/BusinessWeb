"""Post-trade arithmetic, never available to place orders."""

from fetch261 import load, save
from run261 import FAC, FEE


def main():
    out = []
    for r in load("trades.csv"):
        if r["mode"] != "base" or r["rule"] != "A":
            continue
        op = float(r["price"])
        g = float(r["gross"])
        a = float(r["personal"])
        est = float(r["forecast"])
        assert op > 0
        out.append(
            {
                "code": r["code"],
                "name": r["name"],
                "day": r["entry"],
                "op": op,
                "gross": g,
                "estimated": est,
                "net": a,
                "explicit": r["explicit"],
                "below_g": int(op < g),
                "below_net": int(op < a),
                "after_fee": int(op * (1 + FEE) < a),
                "after_all": int(op * (1 + FEE) * (1 + 15 * FAC) < a),
                "break_even_bp": (a / op / (1 + 15 * FAC) - 1) * 10000,
            }
        )
    save("frontier.csv", out)
    for flag in ("True", "False"):
        x = [v for v in out if v["explicit"] == flag]
        print(
            flag,
            len(x),
            *[
                sum(r[c] for r in x)
                for c in ("below_g", "below_net", "after_fee", "after_all")
            ],
            max(x, key=lambda r: r["break_even_bp"]),
        )
    for k in "ABCD":
        x = [
            v
            for v in load("trades.csv")
            if v["rule"] == k and v["mode"] == "base" and int(v["qty"])
        ]
        print(
            k,
            "before tax",
            sum(float(v["cost"]) * float(v["pretax"]) for v in x),
            "model",
            sum(float(v["cost"]) * float(v["formula"]) for v in x),
            "gross",
            sum(float(v["qty"]) * (float(v["gross"]) - float(v["price"])) for v in x),
        )


if __name__ == "__main__":
    main()
