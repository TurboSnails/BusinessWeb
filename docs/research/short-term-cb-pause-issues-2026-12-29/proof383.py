"""Check issue limits, actual dates and online allotment rates against issuer PDFs."""

import hashlib
import json
import re
import unicodedata

import requests
from bridge383 import bridge
from fetch383 import ARCHIVE, CACHE, ROOT, download, read

BASE = ARCHIVE / "short-term-newcb-2026-12-25"
DAYS = json.loads((BASE / "calendar.json").read_bytes())


def text_from_file(file):
    h = hashlib.sha256(file.read_bytes()).hexdigest()
    dest = CACHE / (h + ".terms")
    if not dest.exists():
        import pymupdf

        with pymupdf.open(file) as pdf:
            s = "".join(
                re.sub(r"(?m)^\s*\d{1,2}\s*$", "", page.get_text())
                for page in pdf.pages(0, min(32, len(pdf)))
            )
        dest.write_text(re.sub(r"[\s,，]", "", unicodedata.normalize("NFKC", s)))
    return h, dest.read_text()


def day(d):
    y, m, t = map(int, d.split("-"))
    return f"{y}年0?{m}月0?{t}日"


def ratevalues(s):
    return re.findall(
        r"(?:网上(?:发行|申购)?|最终)?中签率(?:为|是|约为|为约|:|=|约|达|为:|确定为){0,2}([0-9]+[.]\d{4,16})%",
        s,
    )


def capok(s):
    return bool(
        re.search(
            r"(?:账户|帐户|投资者|单户|转债申购).{0,19}(?:上限|最高|最多|不得超过|不超过).{0,15}(?:1000手|1万张|10000张|100万元)",
            s,
        )
    )


def sources():
    reg = (
        read(ROOT / "register.json.gz")["items"]
        | read(ROOT / "summer.json.gz")["items"]
    )
    offers = (
        read(ROOT / "offers.json.gz")
        | read(ROOT / "updated.json.gz")
        | {
            k: {
                "path": r["offer"],
                "code": r["stock"],
                "date": r["offer"].split("/")[1],
            }
            for k, r in bridge().items()
        }
    )
    assert len(reg) == 127 and offers.keys() == reg.keys()
    search = read(ROOT / "search.json.gz") + read(ROOT / "summerSearch.json.gz")
    out = {}
    for k, a in reg.items():
        sub = a["PUBLIC_START_DATE"][:10]
        pay = DAYS[DAYS.index(sub) + 2]
        o = offers[k]
        assert o["date"] <= sub
        rows = [
            r
            for part in search
            for r in part["rows"]
            if r["stock"] == o["code"]
            and sub <= r["stamp"][:10] <= DAYS[DAYS.index(sub) + 6]
        ]
        assert rows, k
        out[k] = {
            "offer": o,
            "rates": sorted(rows, key=lambda r: ("更正" not in r["title"], r["path"])),
            "pay": pay,
            "sub": sub,
            "em": a["ONLINE_GENERAL_LWR"],
            "cap": a["ONLINE_GENERAL_AAU"],
        }
    return out


def main():
    mirrors = (
        json.loads((ROOT / "mirror.json").read_text())
        if (ROOT / "mirror.json").exists()
        else {}
    )
    out = {}
    for k, s in sources().items():
        o = s["offer"]
        h, x = (None, None) if mirrors.get(k) else text_from_file(download(o))
        proof = {
            "sub": s["sub"],
            "pay": s["pay"],
            "stock": o["code"],
            "offer": o["path"],
            "offerHash": h,
        }
        if mirrors.get(k):
            proof["mirror"] = mirrors[k]["url"]
            path = CACHE / (k + "-em.pdf")
            if not path.exists():
                doc = requests.get(proof["mirror"], timeout=40)
                doc.raise_for_status()
                assert hashlib.sha256(doc.content).hexdigest() == mirrors[k]["sha"]
                path.write_bytes(doc.content)
            h, x = text_from_file(path)
            assert h == mirrors[k]["sha"] and mirrors[k]["date"] <= s["sub"]
            proof["offerHash"] = h
        if x:
            proof.update(
                stockOK=o["code"] in x
                or (
                    k == "113508" and "新凤鸣集团股份有限公司" in x and "新凤转债" in x
                ),
                cap=(
                    capok(x)
                    if s["cap"] == 1000
                    else {5000: "5千手", 10000: "10万张", 2000: "2万张"}[s["cap"]] in x
                ),
                subOK=bool(re.search(day(s["sub"]), x)),
                payOK=bool(re.search(day(s["pay"]), x)),
            )
            if not all(proof.values()):
                print(
                    "check",
                    k,
                    [key for key, value in proof.items() if not value],
                    s["cap"],
                )
        else:
            print("missing", k)
        checks = []
        for r in s["rates"]:
            sha, text = text_from_file(download(r))
            vals = sorted(set(ratevalues(text or "")))
            checks.append({"path": r["path"], "sha256": sha, "values": vals})
        if (
            len(checks) > 1
            or len(checks[0]["values"]) != 1
            or abs(float(checks[0]["values"][0]) - s["em"]) > 1e-8
        ):
            print("rate", k, s["em"], [(r["path"], r["values"]) for r in checks])
        proof["notices"] = checks
        out[k] = proof
    (ROOT / "proof.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
