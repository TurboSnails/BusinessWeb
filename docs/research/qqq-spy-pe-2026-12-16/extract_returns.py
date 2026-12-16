"""Fetch daily adjusted closes and RF. Re-running against later vintages may revise returns."""
import csv
import datetime as dt
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/'
FRENCH = 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_CSV.zip'


def get(url):
    return subprocess.check_output(['curl', '-fsSL', '--retry', '2', '--max-time', '30',
                                    '-A', 'Mozilla/5.0', url])


def prices(symbol):
    start = 1790812800 if symbol == 'BIL' else 1162339200  # Oct 2026 or Nov 2006
    data = json.loads(get(f'{YAHOO}{symbol}?interval=1d&period1={start}&period2=1796083200'))
    chart = data['chart']['result'][0]
    assert chart['meta']['dataGranularity'] == '1d'
    values = chart['indicators']['adjclose'][0]['adjclose']
    ends = {}
    for t, value in zip(chart['timestamp'], values, strict=True):
        date = dt.datetime.fromtimestamp(t, dt.timezone.utc).date().isoformat()
        assert value and value > 0
        ends[date[:7]] = (date, value)
    return ends


def extract():
    spy, qqq, bil = map(prices, ('SPY', 'QQQ', 'BIL'))
    assert len(spy) == 241 and list(spy) == list(qqq)
    assert list(bil) == ['2026-10', '2026-11']
    with zipfile.ZipFile(io.BytesIO(get(FRENCH))) as archive:
        lines = archive.read(archive.namelist()[0]).decode('latin1').splitlines()
    print(lines[0])
    rf = {line[:4]+'-'+line[4:6]:float(line.split(',')[-1])/100
          for line in lines if re.match(r'^\d{6},', line)}
    with (HERE/'prices.csv').open('w') as out:
        writer = csv.writer(out, lineterminator='\n')
        writer.writerow(['date', 'spy_adj', 'qqq_adj', 'ff_rf', 'bil_adj'])
        for month, (date, value) in spy.items():
            assert date == qqq[month][0]
            if month in bil:
                assert bil[month][0] == date
            writer.writerow([date, value, qqq[month][1],
                             f'{rf[month]:.6f}' if month < '2026-11' else '',
                             bil[month][1] if month in bil else ''])


if __name__ == '__main__':
    extract()
