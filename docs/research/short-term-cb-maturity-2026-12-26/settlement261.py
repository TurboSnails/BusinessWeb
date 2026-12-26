"""Post-trade check from issuers' outstanding quantities and gross amounts."""

import re

from fetch261 import CACHE, f, load, save, sha256
from terms261 import build


def main():
    import pymupdf

    out = []
    idx = {r["id"]: r for r in load("notices.csv")}
    for r in build():
        if r["lead"] or not r["result"] or r["code"] == "113579":
            continue
        i = r["result"]
        t = (CACHE / (i + ".txt")).read_text().replace(",", "")
        amt = {
            float(a)
            for a in re.findall(
                r"(?:兑付|赎回)(?:总)?金额[^\d。;]{0,16}?(\d+(?:[.]\d+)?)元", t
            )
        }
        qty = {
            int(q)
            for q in re.findall(
                r"(?:兑付|赎回)(?:债券)?数量[^\d。;]{0,16}?(?:[\d.]+元\()?(\d+)(?:\.00)?张",
                t,
            )
        }
        if not amt or len(qty) != 1 or max(qty) == 0:
            print(r["code"], r["name"], i, qty, amt)
            continue
        v = max(amt) / max(qty)
        if not 100 < v <= 130 or (r["gross"] and abs(v - float(r["gross"])) > 0.0001):
            print("conflict", r["name"], i, qty, amt, r["gross"], v)
        out.append(
            {
                "code": r["code"],
                "id": i,
                "path": idx[i]["path"],
                "qty": max(qty),
                "cash": max(amt),
                "unit": round(v, 6),
                "sha256": idx[i]["sha256"],
            }
        )
    p = "finalpage/2026-08-28/1225516358.PDF"
    raw = f.load(f.PDF + p)
    with pymupdf.open(raw) as doc:
        assert "完成到期兑付" in re.sub(r"\s+", "", doc[139].get_text())
    out.append(
        {
            "code": "113579",
            "id": "1225516358",
            "path": p + "#page=140",
            "qty": "",
            "cash": "",
            "unit": "",
            "sha256": sha256(raw.read_bytes()).hexdigest(),
        }
    )
    save("payments.csv", out)
    print(len(out))


if __name__ == "__main__":
    main()
