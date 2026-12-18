#!/usr/bin/env python3
"""从 FactSet Earnings Insight 公开周报抽取标普 500 盈利读数，追加到 data-raw/market-radar/factset-earnings-insight.json。

每期抽：头条季度的盈利同比（混合 blended / 预估 estimated）、下一季度预估、各日历年盈利增长、
前瞻 12 个月 EPS 较上季末的变化、前瞻 12 个月市盈率。node scripts/us-market-data.mjs 读这份文件并入
us-market-data.json 的 spxEarningsNow / spxEarningsNextQuarter / spxEarningsThisYear / spxEarningsNextYear /
spxForwardEpsChange / spxFactSetFpe（前瞻市盈率只追加已有最新日期之后的周报，旧的月度点不动）。

  python3 scripts/factset-earnings-insight.py                  # 日常：从已记录的最新一期之后逐日探测到今天
  python3 scripts/factset-earnings-insight.py --since 2025-01-01   # 回补：每周先试周五，再试周四、三、二、一

需要 pypdf（scripts/requirements-market-cycle.txt）。FactSet 的 CDN 对密集请求会返回 429：单线程，每次间隔 3 秒，
429 时等 90 秒重试一次，仍失败就停在这里，已抓到的先保存。
"""
import argparse
import datetime as dt
import io
import json
import logging
import os
import re
import sys
import time
import urllib.error
import urllib.request

import pypdf

logging.disable(logging.WARNING)
BASE = 'https://advantage.factset.com/hubfs/Website/Resources%20Section/Research%20Desk/Earnings%20Insight/EarningsInsight_'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTPUT = os.path.join(ROOT, 'data-raw', 'market-radar', 'factset-earnings-insight.json')
NUM = r'(-?\d+(?:\.\d+)?)'

HEADLINE = re.compile(r'For (Q[1-4]) (\d{4}),? the (blended|estimated) \(year-over-year\) earnings growth rate for the S&P 500 is ' + NUM + '%')
FPE = re.compile(r'forward 12-month P/E ratio for the S&P 500 is (\d{1,2}\.\d)')
EPS_CHANGE = re.compile(r'Since the end of the (first|second|third|fourth) quarter \(([A-Z][a-z]+ \d{1,2})\), the price of the index has '
                        r'(?:increased|decreased) by [\d.]+%,? while the forward 12-month EPS estimate has (increased|decreased) by (\d+(?:\.\d+)?)%')
CY = re.compile(r'For CY (\d{4}),? (?:S&P 500 companies (?:are expected|are predicted|reported|are projected) to report year-over-year growth in earnings of'
                r'|S&P 500 companies reported year-over-year (?:earnings )?growth(?: in earnings)? of'
                r'|analysts are (?:projecting|predicting|expecting) (?:\(year-over-year\) )?earnings growth of) ' + NUM + '%')
QUARTER = re.compile(r'For (Q[1-4]) (\d{4}),? analysts are (?:projecting|predicting|expecting) (?:\(year-over-year\) )?earnings growth of ' + NUM + '%')


def next_quarter(q, year):
    n = int(q[1])
    return ('Q1', year + 1) if n == 4 else (f'Q{n + 1}', year)


def parse_text(day, text):
    """一期周报的读数；头条或前瞻市盈率都没有时返回 None（不是周报正文或版式大改）。"""
    text = re.sub(r'\s+', ' ', text)
    head = HEADLINE.search(text)
    fpe = FPE.search(text)
    if not head and not fpe:
        return None
    row = {'date': day.isoformat(), 'url': BASE + day.strftime('%m%d%y') + '.pdf'}
    if head:
        q, year = head.group(1), int(head.group(2))
        row.update(quarter=f'{q} {year}', kind=head.group(3), growth=float(head.group(4)))
        nq, ny = next_quarter(q, year)
        for match in QUARTER.finditer(text):
            if (match.group(1), int(match.group(2))) == (nq, ny):
                row.update(nextQuarter=f'{nq} {ny}', nextGrowth=float(match.group(3)))
                break
    if fpe:
        row['fpe'] = float(fpe.group(1))
    eps = EPS_CHANGE.search(text)
    if eps:
        value = float(eps.group(4))
        row['epsChange'] = {'quarter': eps.group(1), 'since': eps.group(2), 'value': -value if eps.group(3) == 'decreased' else value}
    years = {}
    for match in CY.finditer(text):
        years.setdefault(match.group(1), float(match.group(2)))
    if years:
        row['cy'] = years
    return row


def get(url):
    for attempt in range(2):
        time.sleep(3)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=90) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code == 429 and attempt == 0:
                time.sleep(90)
                continue
            if error.code == 429:
                raise RuntimeError('FactSet 限流（429）')
            return None
        except OSError:
            return None
    return None


def fetch(day):
    data = get(BASE + day.strftime('%m%d%y') + '.pdf')
    if not data or not data.startswith(b'%PDF'):
        return None
    text = ' '.join((page.extract_text() or '') for page in pypdf.PdfReader(io.BytesIO(data)).pages)
    return parse_text(day, text)


def load():
    try:
        with open(OUTPUT, encoding='utf-8') as handle:
            return {row['date']: row for row in json.load(handle)}
    except FileNotFoundError:
        return {}


def save(rows):
    os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
    body = json.dumps(sorted(rows.values(), key=lambda row: row['date']), ensure_ascii=False, indent=1) + '\n'
    try:
        with open(OUTPUT, encoding='utf-8') as handle:
            if handle.read() == body:
                return False
    except FileNotFoundError:
        pass
    with open(OUTPUT, 'w', encoding='utf-8') as handle:
        handle.write(body)
    return True


def weekly_candidates(since, until):
    """回补：每周一期，先试周五，再试周四、三、二、一（节假日周会提前发布）。"""
    monday = since - dt.timedelta(days=since.weekday())
    while monday <= until:
        yield [d for d in (monday + dt.timedelta(days=k) for k in (4, 3, 2, 1, 0)) if since <= d <= until]
        monday += dt.timedelta(days=7)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--since', help='回补起点 YYYY-MM-DD；缺省从已记录的最新一期次日开始逐日探测')
    args = parser.parse_args()
    rows = load()
    today = dt.date.today()
    added = []
    try:
        if args.since:
            for week in weekly_candidates(dt.date.fromisoformat(args.since), today):
                if any(d.isoformat() in rows for d in week):
                    continue
                for day in week:
                    row = fetch(day)
                    if row:
                        rows[row['date']] = row
                        added.append(row['date'])
                        print(day, row.get('quarter'), row.get('growth'), row.get('fpe'), flush=True)
                        break
        else:
            latest = max(rows) if rows else (today - dt.timedelta(days=14)).isoformat()
            day = max(dt.date.fromisoformat(latest) + dt.timedelta(days=1), today - dt.timedelta(days=21))
            while day <= today:
                if day.weekday() < 5:
                    row = fetch(day)
                    if row:
                        rows[row['date']] = row
                        added.append(row['date'])
                        print(day, row.get('quarter'), row.get('growth'), row.get('fpe'), flush=True)
                day += dt.timedelta(days=1)
    except RuntimeError as error:
        print(f'⚠ {error}，先保存已抓到的 {len(added)} 期', file=sys.stderr)
    changed = save(rows)
    print(f'新增 {len(added)} 期，共 {len(rows)} 期' + ('' if changed else '（文件无变化）'))


if __name__ == '__main__':
    main()
