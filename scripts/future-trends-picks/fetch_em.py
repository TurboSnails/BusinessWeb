"""A 股业绩报表（东方财富数据中心 RPT_LICO_FN_CPD）：最新累计期、上年年报、上年同期，写 em_a.json。
最新累计期由 FT_PERIOD 指定（默认 2026-09-30，即前三季度）；上年同期取前一年同月日。"""
import json, os, subprocess, urllib.parse
PERIOD = os.environ.get('FT_PERIOD', '2026-09-30')
PRIOR = str(int(PERIOD[:4]) - 1) + PERIOD[4:]
FY = str(int(PERIOD[:4]) - 1) + '-12-31'
syms=[s for s in open('syms.txt').read().split() if s[:2] in ('sh','sz','bj')]
codes=[s[2:] for s in syms]
cols='SECURITY_CODE,SECURITY_NAME_ABBR,REPORTDATE,BASIC_EPS,DEDUCT_BASIC_EPS,TOTAL_OPERATE_INCOME,PARENT_NETPROFIT,WEIGHTAVG_ROE,YSTZ,SJLTZ,MGJYXJJE,XSMLL,YSHZ,SJLHZ,BPS,PUBLISHNAME'
out={'_period': {'cur': PERIOD[:7], 'prior': PRIOR[:7], 'fy': FY[:7]}}
for rd in (PERIOD, FY, PRIOR):
  for i in range(0,len(codes),50):
    c=codes[i:i+50]
    flt='(SECURITY_CODE in ("'+'","'.join(c)+'"))(REPORTDATE=\''+rd+'\')'
    url='https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_LICO_FN_CPD&columns='+cols+'&pageSize=100&filter='+urllib.parse.quote(flt)
    j=json.loads(subprocess.run(['curl','-s','-m','30',url],capture_output=True).stdout)
    for r in (j.get('result') or {}).get('data',[]):
      out.setdefault(r['SECURITY_CODE'],{})[rd[:7]]=r
json.dump(out,open('em_a.json','w'),ensure_ascii=False)
print(PERIOD, len(codes), len(out)-1, [c for c in codes if c not in out or PERIOD[:7] not in out[c]])
