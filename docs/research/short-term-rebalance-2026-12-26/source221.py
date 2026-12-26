"""Read official CSI rebalances by notice ID. Archive only dates, code sets and provenance."""

import hashlib
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import unquote

import pandas as pd
import requests
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
IDS = [
    1385,
    6150,
    2714,
    6687,
    6699,
    3242,
    2723,
    6750,
    3670,
    3596,
    4084,
    4272,
    3855,
    4003,
    12583,
    12590,
    11518,
    11859,
    11379,
    11529,
    11429,
    11514,
    12470,
    13888,
    14223,
    14497,
    14796,
]
URL = "https://www.csindex.com.cn/csindex-home/announcement/queryAnnouncementById?id={}&lang=cn"
BENCH = {"300": ("沪深300", "000300", 15), "500": ("中证500", "000905", 25)}


def load(url, p):
    if not p.exists():
        for i in range(3):
            time.sleep(0.5 + i)
            try:
                r = requests.get(
                    url, headers={"Referer": "https://www.csindex.com.cn/"}, timeout=35
                )
                r.raise_for_status()
                if p.suffix:
                    assert r.content.startswith((b"PK", b"\xd0\xcf", b"%PDF"))
                else:
                    assert r.json()["data"]
                p.write_bytes(r.content)
                break
            except requests.RequestException:
                if i == 2:
                    raise
    return hashlib.sha256(p.read_bytes()).hexdigest()


def flat(t):
    return re.sub(r"\s+", "", "".join(t.stripped_strings))


def extract_html(z, j):
    tables = [t for t in z.select("table") if not t.select("table")]

    def rows(prefix, skip):
        t = [v for v in tables if flat(v).startswith(prefix)][j]
        return [[flat(c) for c in tr.select("td,th")] for tr in t.select("tr")[skip:]]

    a = rows("调出", 2)
    reserve = [r[i] for r in rows("排序", 1) for i in [1, 4] if i < len(r) and r[i]]
    return {"I": [r[2] for r in a], "O": [r[0] for r in a], "B": reserve}


def excel(p):
    doc = pd.ExcelFile(p)
    out = {"300": {}, "500": {}}
    for tag, sheet in zip("IOB", ["调入", "调出", "备选名单"], strict=True):
        t = doc.parse(sheet, dtype=str)
        for k, (_, index, _) in BENCH.items():
            sel = t.iloc[:, 0].str.zfill(6) == index
            out[k][tag] = (
                t.loc[sel].iloc[:, 3 if tag == "B" else 2].str.zfill(6).tolist()
            )
    return out


def pdf(p):
    import pymupdf

    with pymupdf.open(p) as doc:
        txt = "\n".join(g.get_text() for g in doc)
    heads = re.split(r"(?:沪深|中证)\s*\d+\s*指数(?:样本调整|备选)名单", txt)

    def codes(k):
        return re.findall(r"(?m)^\s*(\d{6})\s*$", heads[k])

    assert len(heads) == 6
    return {
        k: {"I": codes(i)[1::2], "O": codes(i)[::2], "B": codes(i + 3)}
        for i, k in enumerate(BENCH, 1)
    }


def checked(data, index, n):
    sets = {k: sorted(v) for k, v in data.items()}
    assert len(sets["I"]) == len(sets["O"]) == (n or len(sets["I"])) > 0, (
        index,
        n,
        [len(sets[i]) for i in "IOB"],
    )
    assert len(sets["B"]) == BENCH[index][2], (index, len(sets["B"]))
    for v in sets.values():
        assert all(re.fullmatch("[036]\\d{5}", code) for code in v) and len(
            set(v)
        ) == len(v), v
    assert not (set(sets["I"]) & set(sets["O"]))
    return sets


def extract(uid, root):
    addr = URL.format(uid)
    path = root / f"ann{uid}"
    sha = load(addr, path)
    ann = json.loads(path.read_bytes())["data"]
    assert str(ann["id"]) == str(uid)
    day = ann["publishDate"]
    z = BeautifulSoup(ann["content"], "html.parser")
    txt = flat(z)
    year, month, number, action = re.search(
        r"(20\d\d)年(\d+)月(?:(\d+)日|第一个交易日)(调整|收[盘市]后生效)", txt
    ).groups()
    ref = f"{year}-{int(month):02}-{int(number or 1):02}"
    urls = list(
        dict.fromkeys(
            [v["fileUrl"] for v in ann["enclosureList"]]
            + [
                v["href"]
                for v in z.select("a[href]")
                if re.search(r"\.(?:xlsx?|pdf)$", v["href"], re.IGNORECASE)
                and v["href"].startswith("https://oss-ch.csindex.com.cn/")
            ]
        )
    )
    files = []
    variants = {}
    for i, u in enumerate(urls):
        p = root / (str(uid) + "_" + str(i) + "." + u.split(".")[-1])
        digest = load(u, p)
        dt = re.findall(r"/(20\d{6})", unquote(u))
        hint = dt[-1] if dt else ""
        files.append({"url": u, "sha256": digest, "hint": hint})
        variants[str(i)] = excel(p) if p.suffix != ".pdf" else pdf(p)
    data = {}
    for j, (k, (title, _, _)) in enumerate(BENCH.items()):
        if j and day < "2015-11":
            continue
        m = re.search(title + r"指数更换(\d+)只", txt)
        count = int(m.group(1)) if m else None
        if not j:
            assert count
        values = {}
        if "调出名单" in txt and (j == 0 or count):
            values["text"] = checked(extract_html(z, j), k, count)
        for h, x in sorted(
            variants.items(), key=lambda p: files[int(p[0])]["hint"] or "99999999"
        ):
            values[h] = checked(x[k], k, count)
        src = next(iter(values))
        selected = values[src]
        diff = {h: v for h, v in values.items() if v != selected}
        uncertain = False
        if src != "text":
            hint = files[int(src)]["hint"]
            uncertain = not hint or hint > day.replace("-", "")
        data[k] = {
            "source": src,
            "uncertain": uncertain,
            "expected": count,
            "checked": list(values),
            "different": diff,
            **selected,
        }
    return {
        "id": uid,
        "announced": day,
        "ref": ref,
        "after": action != "调整",
        "first_session": not number,
        "url": addr,
        "hash": sha,
        "files": files,
        "indices": data,
    }


def main(root):
    root.mkdir(parents=True, exist_ok=True)
    out = []
    for k in IDS:
        a = extract(k, root)
        print(
            k,
            a["announced"],
            [
                (j, x["source"], list(x["different"]), len(x["I"]))
                for j, x in a["indices"].items()
            ],
            flush=True,
        )
        out.append(a)
    (HERE / "notices.json").write_text(
        json.dumps(out, indent=2, ensure_ascii=False) + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
