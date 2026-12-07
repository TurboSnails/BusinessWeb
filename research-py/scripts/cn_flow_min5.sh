#!/bin/bash
# 5 分钟线下载监督脚本：把代码分成 16 片，同时最多跑 MAXJ 个 baostock 会话（服务器约 7 个并发登录上限，
# 超过会登录失败）。某片异常退出会自动重启；片内已有文件自动跳过，所以可随时中断后重跑本脚本续传。
# 用法：nohup bash scripts/cn_flow_min5.sh > factor-data/cn-flow-min5-supervisor.out 2>&1 &
cd "$(dirname "$0")/.." || exit 1
N=16
MAXJ=${MAXJ:-7}
while :; do
  alldone=1
  running=$(pgrep -f "cn_flow min5 --shard" | wc -l)   # 含 uv 包装进程，折半
  running=$(( (running + 1) / 2 ))
  for i in $(seq 0 $((N - 1))); do
    [ -f "factor-data/cn/min5/.shard-$i-done" ] && continue
    alldone=0
    if pgrep -f "cn_flow min5 --shard $i/$N" > /dev/null; then continue; fi
    if [ "$running" -lt "$MAXJ" ]; then
      echo "$(date '+%F %T') start shard $i/$N"
      ( uv run python -m factorlab.sources.cn_flow min5 --shard "$i/$N" > "factor-data/cn-flow-min5-$i.out" 2>&1 \
          && touch "factor-data/cn/min5/.shard-$i-done" ) &
      running=$((running + 1))
      sleep 15
    fi
  done
  [ "$alldone" = 1 ] && { echo "$(date '+%F %T') all shards done"; break; }
  sleep 60
done
