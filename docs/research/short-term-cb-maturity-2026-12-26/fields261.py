"""Identify separately dated terms, individual payout and post-event evidence."""

import re
from bisect import bisect_left
from datetime import date

from fetch261 import CACHE, DS, load, roster, save, sha256

DT = r"(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})日?"
AMT = r"(?<![0-9.])(1[012]\d(?:[.]\d+)?)"


def dates(t):
    return {date(int(y), int(m), int(d)).isoformat() for y, m, d in re.findall(DT, t)}


def one(values):
    return next(iter(values)) if len(values) == 1 else ""


def parse(r, t):
    expiry = date.fromisoformat(r["expiry"])

    def close(v):
        return {d for d in v if abs((date.fromisoformat(d) - expiry).days) <= 35}

    assert r["code"] in t or r["name"] in t, r
    label = r"最后(?:一?个?)?交易日"
    a = close(
        dates(
            " ".join(
                re.findall(
                    label
                    + r"[:为是将在系即起定于()星期一二三四五、]*20\d\d年\d+月\d+日",
                    t,
                )
            )
        )
    )
    if not a:
        a = close(
            dates(
                " ".join(
                    re.findall(
                        r"20\d\d年\d+月\d+日[^,。;]{0,18}为[^,。;]{0,14}" + label, t
                    )
                )
            )
        )
    stop = close(
        dates(
            " ".join(
                re.findall(r"停止交易日[:为是将在系即起定于]*20\d\d年\d+月\d+日", t)
            )
        )
    )
    if not a and not stop:
        stop = close(
            dates(
                " ".join(
                    re.findall(
                        r"20\d\d年\d+月\d+日(?:起|\(含本日\)|开始|,)?[^。;]{0,15}停止交易",
                        t,
                    )
                )
            )
        )
    if not a and len(stop) == 1:
        a = {DS[bisect_left(DS, one(stop)) - 1]}
    pay = close(
        dates(
            " ".join(
                re.findall(
                    r"(?:兑付资金发放|兑付款发放|兑付资金到账|赎回款到账|兑付资金到帐|赎回资金到账|赎回资金发放|兑付到账|兑付日|兑付日期|兑付时间|赎回款发放)[^,。;]{0,18}?20\d\d年\d+月\d+日",
                    t,
                )
            )
        )
    )
    amount = {
        float(v)
        for v in re.findall(r"(?:面值|票面)(?:的|为|按|人民币)*" + AMT + "%", t)
        if float(v) > 100
    }
    amount.update(
        float(v)
        for v in re.findall(
            r"(?:兑付本息金额|到期兑付价格|到期赎回价格|到期兑付金额|兑付价格|赎回价格|合计兑付|合计赎回|本息兑付金额|到期赎回价)[^\d,。;]{0,17}"
            + AMT
            + "元",
            t,
        )
        if float(v) > 100
    )
    if r["id"] == "1225417805":
        # Page number between amount (bottom p.4) and unit (top p.5).
        assert "107.605/6元(税后)" in t
        t = t.replace("107.605/6元(税后)", "107.60元(税后)")
    net = set()
    for fragment in re.findall("个人投资者.{0,310}", t):
        found = re.findall(
            AMT + r"元(?:人民币)?(?:/张)?\(税后", fragment.split("居民企业")[0]
        )
        if found:
            net.add(float(found[0]))
    if not net:
        found = re.findall(AMT + r"元(?:人民币)?(?:/张)?\(税后", t)
        if len(found) == 1:
            net = {float(found[0])}
    risk = bool(
        re.search(
            "不能按期足额|无法按期足额|存在重大兑付风险|无法覆盖.{0,8}本息|无法兑付|不能按期兑付|无法按期兑付|无法按时兑付|无法足额兑付|不能按时兑付|可能存在兑付风险|不能足额兑付",
            t,
        )
    )
    return {
        "code": r["code"],
        "id": r["id"],
        "day": r["day"],
        "last": one(a),
        "gross": one(amount),
        "pay": one(pay),
        "net": one(net),
        "risk": int(risk),
        "result": int(
            "结果" in r["title"] or ("变动" in r["title"] and "兑付数量" in t)
        ),
        "conflict": int(len(a) > 1 or len(amount) > 1 or len(net) > 1 or len(pay) > 1),
    }


def main():
    rows = []
    for r in load("notices.csv"):
        p = CACHE / (r["id"] + ".txt")
        assert p.exists()
        t = p.read_text()
        if r["sha256"]:
            assert sha256(p.with_suffix(".pdf").read_bytes()).hexdigest() == r["sha256"]
        rows.append(parse(r, t))
    save("fields.csv", rows)
    for k, x in roster().items():
        rr = [r for r in rows if r["code"] == k]
        if not rr:
            continue
        vv = [{r[col] for r in rr if r[col]} for col in ["last", "gross", "pay", "net"]]
        if (
            not all(len(z) == 1 for z in vv)
            or any(r["conflict"] for r in rr)
            or not any(r["result"] for r in rr)
        ):
            print(
                k,
                x["name"],
                len(rr),
                rr[0]["id"],
                rr[-1]["id"],
                *[",".join(map(str, z)) or "-" for z in vv],
                sum(r["result"] for r in rr),
                sum(r["conflict"] for r in rr),
            )


if __name__ == "__main__":
    main()
