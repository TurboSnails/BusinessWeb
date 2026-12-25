"""Descriptive diagnostics only. The old-code overlap is ex post."""

import pandas as pd

from source216 import HERE, PRIOR, read, write


def summary(x):
    d = x.groupby("buy")[["net", "gross", "style", "industry", "tape"]].mean()
    a = x[x.status == 0]
    pair = a.groupby("buy")[["from_block", "gross"]].mean()
    r = dict(
        mixed=int(x.M.sum()),
        equal=int(x.equal.sum()),
        net_sold=int((x.sold > x.qty).sum()),
        n=len(x),
        days=len(d),
        codes=x.code.nunique(),
        **d.mean().to_dict(),
        median_delay=x.gap_days.median(),
        median_premium=x.premium.median(),
        higher_open=int((x.paid_more > 1e-8).sum()),
        median_paid_more=x.paid_more.median(),
        sold=len(a),
        paired_days=len(pair),
        original=pair.from_block.mean(),
        follow=pair.gross.mean(),
        drop3=d.net.sort_values(ascending=False).iloc[3:].mean(),
    )
    return {k: v if pd.notna(v) else None for k, v in r.items()}


def audit(e, old, rows):
    common = e.merge(old[["code", "buy"]], on=["code", "buy"], validate="1:1")
    p = old.loc[old.V].nlargest(3, "net")
    overlap = e.merge(p[["code", "buy"]], on=["code", "buy"], validate="1:1")
    assert (e.overlap == e.code.isin(old.code)).all()
    groups = {k: e[k] for k in "BIRMU"}
    v = e.fullV & e.V
    groups.update(
        discount=e.premium < -1e-8,
        par_or_more=e.premium >= -1e-8,
        same=e.same_factor,
        changed=~e.same_factor,
        matched=e["unique"] == e.lines,
        validV=e.fullV,
        V=v,
        other=e.fullV & ~v,
        prior=e.prior_valid & e.priorV,
        prior_other=e.prior_valid & ~e.priorV,
        nonoverlap=~e.overlap,
        V_nonoverlap=v & ~e.overlap,
        V_overlap=v & e.overlap,
        old=e.overlap,
        equal=e.equal,
        long_delay=e.gap_days > 10,
        usual_delay=e.gap_days <= 10,
        other_nonoverlap=e.fullV & ~v & ~e.overlap,
    )
    buys = [r for r in rows if r["qty"] > 0]
    undated_sells = {
        (r["code"], r["trade"]) for r in rows if not r["notice"] and r["qty"] < 0
    }
    return {
        "groups": {k: summary(e[ix]) for k, ix in groups.items()},
        "common": len(common),
        "top3_common": overlap[["code", "buy"]].to_dict("records"),
        "undated_sell_U": sum(
            (k, d) in undated_sells
            for k, d in zip(e[e.U].code, e[e.U].trade, strict=True)
        ),
        "multiple": sum(r["multiple"] for r in buys),
        "direct": sum(r["direct"] for r in buys),
        "direct_dated": sum(r["direct"] and bool(r["notice"]) for r in buys),
    }


if __name__ == "__main__":
    events, old = [
        pd.read_csv(p / "events.csv.gz", dtype={"code": str}) for p in (HERE, PRIOR)
    ]
    result = audit(events, old, read(HERE / "disclosures.json.gz"))
    write("audit.json", result)
    print({k: v for k, v in result.items() if k != "groups"})
    print(pd.DataFrame(result["groups"]).T.round(5).to_string())
