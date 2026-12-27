"""Trade after the date printed by the title index. No use of realized profit amounts."""

import gzip
import json
import re
import sys
import unicodedata
from collections import Counter
from hashlib import sha256
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
PRIOR = HERE.parent / "short-term-inquiry-2026-12-25"
sys.path.insert(0, str(PRIOR))
import study218 as prior
from study218 import CUT, H, Market, account, base, holm, l182, simulate

TESTS = ["J", "E", "L", "ES", "EW", "LS", "LW", "P4", "P7", "P10"]
EXCLUDE = "更正|补充|修正|修订|变更|取消|撤销|终止|说明会|澄清|风险提示|问询|回复|反馈|致歉|快报"


def digest():
    paths = [
        HERE / "PLAN.md",
        HERE / "announcements.json.gz",
        HERE / "preview295.py",
        HERE / "fetch295.py",
        PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        base.HERE / "l185.py",
        base.EARLIER / "scan.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()


def reason(code, title):
    s = re.sub(r"\s", "", unicodedata.normalize("NFKC", title))
    if not re.fullmatch(r"(?:00|30|60|68)[0-9]{4}", code):
        return "market"
    if "业绩预增" not in s:
        return "words"
    if re.search(EXCLUDE, s):
        return "excluded"
    return "ok"


def first(z):
    z = z.sort_values(["date", "id"]).copy()
    z["month"] = z.date.dt.month
    z["period"] = z.date.dt.strftime("%Y-%m")
    return z.drop_duplicates(["code", "period"]).reset_index(drop=True)


def arrange(m):
    pieces = json.loads(gzip.decompress((HERE / "announcements.json.gz").read_bytes()))
    bad = []
    days = []
    rows = []
    for p in pieces:
        n = len({r["id"] for r in p["rows"]})
        if set(p["counts"]) != {n} or n != len(p["rows"]):
            bad.append([p["a"], p["b"], p["counts"], len(p["rows"]), n])
        days.extend(pd.date_range(p["a"], p["b"]))
        rows.extend(p["rows"])
    full = pd.date_range("2010-01-01", "2023-07-31")
    assert days == list(full[full.month.isin([1, 4, 7, 10])])
    indexed = {r["id"]: r for r in rows}
    assert all(indexed[r["id"]] == r for r in rows)
    tags = {k: reason(r["code"], r["title"]) for k, r in indexed.items()}
    z = pd.DataFrame([r for k, r in indexed.items() if tags[k] == "ok"])
    z["date"] = pd.to_datetime(z.stamp.str[:10])
    z = first(z)
    z["t"] = m.days.searchsorted(z.date)
    z["j"] = m.codes.get_indexer(z.code)
    stats = {
        "raw": len(rows),
        "unique": len(indexed),
        "parts": len(pieces),
        "unresolved": bad,
        "filters": Counter(tags.values()),
        "first": len(z),
        "absent": int((z.j < 0).sum()),
    }
    z = z[z.j >= 0].reset_index(drop=True)
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = z.day != z.date
    z["midnight"] = z.stamp.str[11:19] == "00:00:00"
    pdf = pd.to_datetime(
        z.path.str.extract(r"([0-9]{4}-[0-9]{2}-[0-9]{2})")[0], errors="coerce"
    )
    z["pathGap"] = (pdf - z.date).dt.days
    assert not z.duplicated(["t", "j"]).any()
    assert (
        (z.buy > z.day).all()
        and (z.date <= z.day).all()
        and (z.date > m.days[z.t - 1]).all()
        and z.t.max() + 32 <= m.last
    )
    return z, stats


def flags(month, date_num, relative):
    jan = month == 1
    e = jan & (date_num <= 15)
    late = jan & ~e
    strong = relative > 0
    return {
        "J": jan,
        "E": e,
        "L": late,
        "ES": e & strong,
        "EW": e & ~strong,
        "LS": late & strong,
        "LW": late & ~strong,
        "P4": month == 4,
        "P7": month == 7,
        "P10": month == 10,
    }


def describe(e, m):
    use = e.dropna(subset=base.REFS)
    d = use.groupby("day")[
        ["gap", "intraday", "overnight", "ret", "net", "stress", "late_net"]
    ].mean()
    out = {"tape": d.mean().to_dict(), "peers": prior.summary(e, m.days), "clock": {}}
    for name, mask in [
        ("midnight", use.midnight),
        ("timed", ~use.midnight),
        ("later", use.stamp.str[11:19] >= "15:00:00"),
        ("pathSame", use.pathGap == 0),
        ("pathDifferent", use.pathGap != 0),
        ("holiday", use.weekend),
        ("session", ~use.weekend),
    ]:
        x = use[mask].groupby("day").net.mean()
        out["clock"][name] = {
            "n": int(mask.sum()),
            "days": len(x),
            "net": float(x.mean()) if len(x) else None,
        }
    return out


def csv(frame, name):
    frame.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def main():
    assert CUT <= pd.Timestamp("2023-11-01") and H == 10
    m = Market()
    assert m.days[-1] < CUT
    z, stats = arrange(m)
    print(stats, flush=True)
    v, s = base.raw_tape(m)
    e, controls = prior.extra(m, base.price(m, z, v, s), z, v, s)
    del v, s
    e = e.drop(columns=["other", "V", "priorV", "fullV", "prior_valid", *prior.RULES])
    for k, mask in flags(e.month, e.date.dt.day, e.relative).items():
        e[k] = mask
    print(e[TESTS].sum(), flush=True)
    assert (e.J.astype(int) + e.P4 + e.P7 + e.P10 == 1).all()
    csv(e, "events")
    csv(controls, "peers")
    ref = l182.matrix(m, "ref_close")
    op = l182.matrix(m, "open")
    out = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in holm({k: r["p"] for k, r in out.items()}).items():
        x = e[e[k]]
        r = out[k]
        r.update(holm=p, watch=bool(r["screen"] and p <= 0.05), audit=describe(x, m))
        orders[k], curves[k], r["account"] = account(m, x, ref, op)
        for name, delay, slip in [("base", 0, 1), ("delay", 1, 1), ("double", 0, 2)]:
            a = simulate(m, x, ref, op, delay, slip)
            if name == "base":
                assert (
                    abs(a["nav"] - r["account"]["nav"]) < 1e-6
                    and a["counts"] == r["account"]["counts"]
                )
            else:
                r[name] = a
        print(
            k,
            r["matched"],
            r["dates"],
            r["net"],
            r["account"]["net_profit"],
            r["watch"],
            flush=True,
        )
    csv(pd.concat(orders, names=["rule", "no"]).reset_index(), "orders")
    csv(pd.concat(curves, names=["rule", "date"]).reset_index(), "curves")
    yearly = pd.DataFrame(
        {k: {y: v["net"] for y, v in out[k]["by_year"].items()} for k in ["E", "L"]}
    ).dropna()
    delta = yearly.E - yearly.L
    timing = {
        "n": len(delta),
        "earlierWins": int((delta > 0).sum()),
        "mean": delta.mean(),
        "byYear": delta.to_dict(),
    }
    payload = {
        "hash": digest(),
        "stats": stats,
        "last": str(m.days[m.last].date()),
        "tests": out,
        "timing": timing,
    }
    (HERE / "results.json").write_text(
        json.dumps(payload, allow_nan=False, default=float, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
