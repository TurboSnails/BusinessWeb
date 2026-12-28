import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent


def render():
    rows = pd.read_csv(ROOT / "issues.csv", dtype={"code": str})
    r = json.loads((ROOT / "results.json").read_text())
    audit = json.loads((ROOT / "audit.json").read_text())
    assert r["support"]
    groups = []
    for k, v in r["parts"].items():
        label = {"all": "全段", "later": "去 2019", "SH": "沪市", "SZ": "深市"}.get(
            k, k
        )
        groups.append(
            f"|{label}|{v['n']}|{v['hands']:.2f}|{v['below']}|{v['net']:,.2f}|{v['mean']:.2f}|{v['lot']:.2f}|"
        )
    top = []
    for z in [rows.nlargest(5, "expected"), rows.nsmallest(5, "expected")]:
        for a in z.itertuples():
            top.append(
                f"|{a.sub}|[{a.name}](https://static.cninfo.com.cn/{a.notice})|{a.hands:.4f}|{a.opening:.3f}|{a.gain:+.2f}|{a.expected:+,.2f}|"
            )
    report = (
        (ROOT / "report.tpl")
        .read_text()
        .replace("__GROUPS__", "\n".join(groups))
        .replace("__EXTREMES__", "\n".join(top))
    )
    payload = json.dumps(
        dict(rows=rows.to_dict("records"), audit=audit),
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    ).replace("<", "\\u003c")
    html = (ROOT / "viewer.tpl").read_text().replace("__DATA__", payload)
    return report, html


if __name__ == "__main__":
    for name, content in zip(("RESULTS.md", "viewer.html"), render()):
        (ROOT / name).write_text(content)
