#!/bin/sh
# 全部重跑（两条并行线，约 3 分钟）；最多 2 个计算进程。MSCI 文件、*_px.npz、新浪成交量需先在 /private/tmp/bwrb 就位。
cd "$(dirname "$0")" && P=/private/tmp/bwrb/alt/py && set -e
$P test_engine.py; $P test_terms.py; $P test_nolook.py
( set -e; $P s7_factor.py cn; $P s7_factor.py hk; ) & A=$!
( set -e; $P s1_cbond.py; $P s1b_capacity.py; $P s2_hk.py; $P s3_crypto.py; $P s4_style.py; $P s5_sim.py; $P s6_cntiming.py ) & B=$!
wait $A; wait $B
$P build_results.py; $P verify.py; $P verify_factor.py; $P verify2.py
