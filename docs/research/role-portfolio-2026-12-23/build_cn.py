import sys, shutil
H='/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/cn'; sys.path.insert(0,H)
import broad as B
from lib import *
r=(B.E('510300').P/B.E('510880').P).dropna(); m=r.rolling(20).mean(); B.BULL=(r>m)[m.notna()]
B.L004('L-004/etf4-510880','④ 510880 分母',B.FOUR,'2018-01-02'); B.L152('L-152/yearly-510880','每年恢复 510880','2020-01-02',True,CASH)
