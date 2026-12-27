import gzip
import json

from cash287 import ROOT


def build():
    with gzip.open(ROOT / "daily.json.gz") as f:
        regular = json.load(f)
    with gzip.open(ROOT / "stress.json.gz") as f:
        risk = json.load(f)
    data = {}
    for k in ["1%", "0.1%", "full"]:
        for case in ["均价", "不利价"] if k != "full" else ["开盘"]:
            rows = regular[k] if case != "不利价" else risk[k]["daily"]
            label = f"近期 · {k} · {case}" if k != "full" else "全期 · 开盘"
            points = []
            x = y = p = 0
            for r in rows:
                x += r["x"]
                y += r["y"]
                p += r["D"]
                points.append(
                    [r["day"], round(x, 4), round(y, 4), round(p, 4), int(r["window"])]
                )
            data[label] = points
    return (
        (ROOT / "viewer.tpl")
        .read_text()
        .replace(
            "__DATA__", json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        )
    )


if __name__ == "__main__":
    (ROOT / "viewer.html").write_text(build())
