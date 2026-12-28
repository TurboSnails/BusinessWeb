import json

from reserve357 import CASES, HERE, load


def render():
    data = json.loads((HERE / "results.json").read_text())
    audit = json.loads((HERE / "audit.json").read_text())
    t = (HERE / "report.tpl").read_text()
    labels = ["独立起号", "千号整块", "延后三天", "同日中签集中"]

    def rows(key, items):
        nonlocal t
        t = t.replace(
            "__" + key + "__", "\n".join("|" + "|".join(row) + "|" for row in items)
        )

    rows(
        "TABLE",
        (
            [f"{r['limit']:,} 元"]
            + [f"{data[c]['summary'][j]['risk']:.4%}" for c in CASES]
            for j, r in enumerate(data["base"]["summary"])
        ),
    )
    rows(
        "UPPER",
        (
            [l, f"{data[c]['maximum']:,} 元", data[c]["date"]]
            for c, l in zip(CASES, labels)
        ),
    )
    rows(
        "TOP",
        (
            [
                r["date"],
                f"{r['first'][2]:.4%}",
                f"{r['point'][2]:.4%}",
                f"{1000 * r['old'][2]:,.0f}",
                f"{1000 * r['new'][2]:,.0f}",
            ]
            for r in sorted(data["base"]["series"], key=lambda r: -r["first"][2])[:5]
        ),
    )
    rows(
        "QUEUE",
        (
            [label]
            + [
                f"{p:.3%}（{se * 100:.3f}）"
                for p, se in zip(audit[c]["risk"], audit[c]["se"])
            ]
            for label, c in [
                ("同日共用", "queue"),
                ("全程固定", "fixed"),
                ("逐券独立", "random"),
            ]
        ),
    )
    names = {}
    for r in load():
        names.setdefault(r["pay"], []).append(r["name"])
    payload = json.dumps(
        dict(data=data, names=names, audit=audit),
        ensure_ascii=False,
        separators=(",", ":"),
    ).replace("<", "\\u003c")
    return t, (HERE / "viewer.tpl").read_text().replace("__DATA__", payload)


if __name__ == "__main__":
    for name, body in zip(("RESULTS.md", "viewer.html"), render()):
        (HERE / name).write_text(body)
