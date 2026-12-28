"""Deterministic, conservative progress labels. No access to prices."""

import csv
import gzip
import io
import re
from collections import Counter
from datetime import date
from decimal import Decimal

from fetch376 import HERE, notices
from text376 import normalize, read

TITLE = r"更正|修订|取消|解除|解锁|展期|延期|终止|减持|出售|卖出|届满|清算|到期|过户|完成|完毕|质押|回购|变更"
MIX = r"大宗|协议转让|协议受让|非交易|过户|回购|(?:股票|收益)互换|股东赠予|非公开发行|定向增发"
DONE = r"(?:已|现|全部|方式|”|市场|计划|系统|账户)(?:经|全部)?完成[^,。；;]{0,18}(?:购买|买入|购入|建仓)|(?:购买|买入|购入|建仓)(?:公司股票|股票)?(?:已|全部|工作|已经|均已|现已|已全部){0,3}(?:完毕|完成|结束)(?!之日|后|时|前|的|之日起)|最后一笔(?:股票)?(?:买入|购买)|已进入锁定期|股票锁定期自|股票尚未出售|买入全部标的股票|已全部实施完毕|购买(?:本)?公司股票已实施完毕|建仓完毕"
ZERO = r"(?:尚未|暂未|还未|仍未|并未|未曾|未进行|未通过|计划未|没有)(?:(?!完|全部)[^,。;]{0,23}?)(?:购入|买入|购买|持有|增持|买卖)(?!完成|完毕)[^,。;]{0,11}?(?:股票|股份|标的股)|(?:尚未|暂未|仍未)(?:进行)?(?:公司|本公司|标的)?股票(?:的)?(?:买入|购买|交易)"
COUNT = r"(?<![\d.])(?<!\d,)(\d+(?:\.\d+)?)(万?)股(?!票|份)"
BUY = r"购入|购买|买入|增持|持有|购得|买进|持股数量|成交数量"
LIMIT = r"不超过|至多|上限|预计|拟|不低于|计划将|预计|将于|测算|假设|可购买|可买入|总股本(?:为|的)?$|约为|约$|预计|最多|出售|卖出|本月新增|累计减持"
MARKET = r"二级市场|竞价|交易系统"


def amounts(s):
    for m in re.finditer(COUNT, s):
        left = re.split(r"[。;!?]", s[: m.start()])[-1]
        if not re.search(BUY, left[-45:]) or re.search(LIMIT, left[-75:]):
            continue
        if re.search(
            r"总股本|注册资本|流通股|股本总数|股本总额|(?:上|下)限|剩余|尚未|暂未|每股|股东持有",
            left[-17:],
        ):
            continue
        amount = Decimal(m[1]) * (10000 if m[2] else 1)
        if amount > 0 and int(amount) == amount:
            yield int(amount), m.start()


def classify(title, s):
    def skip(reason):
        return "U", "", reason, ""

    if re.search(TITLE, normalize(title)):
        return skip("title")
    if not s:
        return skip("missing")
    if re.search(MIX, s):
        return skip("route")
    if re.search(DONE, s):
        return skip("finished")
    if re.search(
        r"终止实施|决定终止|已出售|已卖出|已减持|已解锁|存续期届满前|锁定期已", s
    ):
        return skip("exit")
    zero = re.search(ZERO, s)
    nums = list(amounts(s))
    if zero:
        if nums or re.search(
            r"(?:购买|买入|成交|持股)均价(?:为|约|:)?\d|已(?:经)?(?:购买|买入|持有)(?:本)?公司股",
            s,
        ):
            return skip("conflict")
        if re.search(
            r"本月|当月|期间未|本报告期|新增购买|继续购买|再次购买|再购买|新增买入",
            s[max(0, zero.start() - 26) : zero.end()],
        ):
            return skip("period")
        return "Z", 0, "zero", zero.start()
    if not re.search(MARKET, s):
        return skip("no_market")
    if len({n for n, _ in nums}) != 1:
        return skip("ambiguous" if nums else "no_qty")
    n, pos = nums[-1]
    if not re.search(MARKET, s[max(0, pos - 170) : pos + 70]):
        return skip("far_market")
    return "B", n, "bought", pos


def asof(r):
    stamp = r["pdf_url"].split("/")[-2]
    assert date.fromisoformat(stamp) and date.fromisoformat(r["ann_date"])
    return max(r["ann_date"], stamp)


def save(name, rows):
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=list(rows[0]), lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(out.getvalue().encode(), mtime=0)
    )


def cumulative(s, pos):
    # A period purchase without explicit aggregation is insufficient for comparisons.
    part = re.split(r"[。;]", s[:pos])[-1]
    if re.search(r"本月|当月|本期新增|该期间|本报告期|本次新增|本次买入", part[-90:]):
        return False
    return bool(
        re.search(r"累计|持有|首次|持股数量|合计持股", part[-75:])
        or (
            re.search(r"截[止至]", part[-155:])
            and not re.search(r"日至\d|日-\d|期间", part[-155:])
        )
    )


def label():
    out = []
    for r in notices():
        sha, s = read(r["ann_id"])
        cls, n, why, pos = classify(r["title"], s)
        if r["ann_id"] == "1201603257":
            # Page 2 has a header before the share count, and the page number
            # touched the first digit in normalized text. Keep the same B label.
            assert n == 25656831 and "公告25656831股" in s
            n = 5656831
            pos += 1
        out.append(
            dict(
                **r,
                date=asof(r),
                sha=sha,
                cls=cls,
                qty=n,
                reason=why,
                at=pos,
                comparable=int(cls == "Z" or (cls == "B" and cumulative(s, pos))),
            )
        )
    print(Counter(r["reason"] for r in out))
    save("labels", out)


if __name__ == "__main__":
    label()
