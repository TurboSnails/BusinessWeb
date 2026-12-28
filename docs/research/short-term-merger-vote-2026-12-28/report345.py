"""Render the registered comparisons, with human interpretation kept in the report template."""

import gzip
import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def get(name):
    return json.loads((P / (name + ".json")).read_text())


def compressed(name):
    return pd.DataFrame(
        json.loads(gzip.decompress((P / (name + ".json.gz")).read_bytes()))
    )


def f(x):
    return "—" if x is None or pd.isna(x) else f"{x * 100:+.3f}".replace("-", "−")


def money(x):
    return f"{x:+,.0f}".replace("-", "−")


def row(*args):
    return "|" + "|".join(map(str, args)) + "|\n"


def tables():
    a = get("results")
    audit = get("audit")
    viewer = get("display")
    tests = a["tests"]
    tables = {
        k: ""
        for k in (
            "returns",
            "prices",
            "accounts",
            "stress",
            "cross",
            "examples",
            "years",
            "limits",
        )
    }
    e = pd.read_csv(P / "events.csv.gz", dtype={"id": str, "code": str})
    cross = compressed("cross")
    ids = set(cross.loc[cross.ok, "id"])
    for key, r in tests.items():
        v = r["checks"]
        s = v["reaction"]
        tables["prices"] += row(
            key,
            v["halted"],
            v["t0Delayed"],
            *[f(s[k]) for k in ["gap", "intra", "ret", "overnight"]],
            f(r["gross"]),
            f(r["net"]),
        )
        tables["returns"] += row(
            key,
            f"{r['n']} / {r['matched']}",
            r["dates"],
            f(r["net"]),
            *[f(r[k]["mean"]) for k in ["industry", "style", "tape"]],
            f"{r['holm']:.4f}",
        )
        tables["stress"] += row(
            key,
            f(v["dropTwo"]),
            f(v["no2015"]["net"]),
            f(r["late"]),
            f(r["industry"]["pre"]),
            f(r["industry"]["post"]),
            f(r["industry"]["double"]),
            f(r["industry"]["drop10"]),
        )
        book = r["account"]
        tables["accounts"] += row(
            key,
            book["counts"].get("buys", 0),
            money(book["net_profit"]),
            money(r["delay"]["nav"] - 1e6),
            money(r["double"]["nav"] - 1e6),
            f(book["maxdd"]),
            f(book["mean_exposure"]),
            money(book["net_profit"] - book["top10_profit"]),
        )
        lim = audit["accounts"][key]["limits"]
        tables["limits"] += row(
            key,
            r["statuses"].get("1", 0),
            lim["upper"]["n"],
            lim["lower"]["n"],
            lim["lower"]["buys"],
            money(lim["lower"]["pnl"]),
            lim["delayed"]["n"],
            lim["stuck"]["n"],
        )
        g = e[e[key]].dropna(subset=["industry", "style", "tape"])
        h = g[g.id.isin(ids)]
        official = h.groupby("day")[["net", "industry"]].mean()
        tables["cross"] += row(
            key,
            len(g),
            len(h),
            len(official),
            f(official.net.mean()),
            f(official.industry.mean()),
        )
        for v in viewer[key]["trades"]:
            c = v["csrc"]
            link = f"[{c['regDate']}]({c['url']})" if c else "未唯一匹配"
            tables["examples"] += row(
                key,
                f"[{v['code']}](https://static.cninfo.com.cn/{v['path']})",
                link,
                v["day"],
                v["buy"],
                v["sell"],
                money(v["profit"]),
            )
    for year, g in e.groupby(e.day.str[:4]):
        rec = [year]
        for k in ("A", "F"):
            d = (
                g[g[k]]
                .dropna(subset=["style", "industry", "tape"])
                .groupby("day")[["net", "industry"]]
                .mean()
            )
            rec.extend([len(d), f(d.net.mean()), f(d.industry.mean())])
        tables["years"] += row(*rec)
    return tables


def main():
    t = tables()
    tmpl = P / "report.tpl"
    if not tmpl.exists():
        for k, v in t.items():
            print(k, v)
        return
    text = tmpl.read_text()
    for k, v in t.items():
        token = "{{" + k + "}}"
        assert text.count(token) == 1
        text = text.replace(token, v.strip())
    (P / "RESULTS.md").write_text(text)


if __name__ == "__main__":
    main()
