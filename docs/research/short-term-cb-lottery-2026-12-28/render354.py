"""Generate the report and standalone viewer from the verified tables."""

import json
import re

import pandas as pd
from fetch354 import HERE, read


def render():
    results = read(HERE / "results.json")
    proof = read(HERE / "proof.json")
    audit = read(HERE / "audit.json")["periods"]
    z = pd.read_csv(HERE / "issues.csv", dtype={"code": str})
    assert set(proof) == set(z.code) and all(
        v and all(v.values()) for v in proof.values()
    )
    z["offer"] = z.code.map(lambda k: proof[k]["offer"])
    for key in ["offer", "path", "draw"]:
        assert all(
            re.fullmatch(r"finalpage/[0-9-]+/\d+\.pdf", v, re.IGNORECASE)
            for v in z[key]
        )
    columns = [
        "code",
        "name",
        "sub",
        "pay",
        "listing",
        "days",
        "open",
        "gain",
        "expected",
        "rate",
        "zero",
        "multi",
        "draw",
        "path",
        "offer",
    ]
    data = {
        "periods": results["simulation"],
        "hits": {
            k: v["hitCounts"][:21] + [sum(v["hitCounts"][21:])]
            for k, v in audit.items()
        },
        "rows": z[columns].to_dict("records"),
    }
    raw = json.dumps(
        data, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).replace("<", "\\u003c")
    html = (HERE / "viewer.tpl").read_text().replace("__DATA__", raw)
    rows = []
    for k, v in data["periods"].items():
        label = k if k != "all" else "全段"
        p, m, h = v["quantiles"][:3]
        rows.append(
            f"|{label}|{v['n']}|{v['hands']:.2f}|{v['mean']:.2f}|{v['net']:,.2f}|{v['noHit']:.4%}|{p:,.0f} / {m:,.0f} / {h:,.0f}|"
        )
    examples = []
    sample = pd.concat(
        [z.nlargest(3, "expected"), z.nsmallest(2, "expected"), z.nlargest(1, "multi")]
    ).drop_duplicates("code")
    for r in sample.itertuples():
        examples.append(
            f"|[{r.name}](https://static.cninfo.com.cn/{r.draw})|{r.sub}|{r.open:.3f}|{1 - r.zero:.2%}|{r.multi:.2%}|{r.gain:+.2f}|{r.expected:+.2f}|"
        )
    doc = (
        (HERE / "report.tpl")
        .read_text()
        .replace("__YEARS__", "\n".join(rows))
        .replace("__EXAMPLES__", "\n".join(examples))
    )
    return html, doc


if __name__ == "__main__":
    html, doc = render()
    (HERE / "viewer.html").write_text(html)
    (HERE / "RESULTS.md").write_text(doc)
