// 测试夹具：与 public/data/three-market-votes.json（2026-12-01 生成）同形的统一外壳文件，只保留展示用到的字段。
// A股：估值有利、趋势不利、资金面有利、全球有利 → 3 / 4，75%；港股：趋势缺数据 → 算不出。

export function threeMarketVotesFixture(): Record<string, unknown> {
  return {
    "schemaVersion": 1,
    "source": [
      {
        "id": "legulegu-index-basic-pe",
        "url": "https://legulegu.com/api/stockdata/index-basic-pe",
        "fetchedAt": "2026-12-01T22:47:09.068Z"
      },
      {
        "id": "eniu-hsi-pe",
        "url": "https://eniu.com/chart/peindex/hkhsi/t/all",
        "fetchedAt": "2026-12-01T22:47:09.068Z"
      },
      {
        "id": "hkma-hibor-daily",
        "url": "https://api.hkma.gov.hk/public/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity?pagesize=100&offset=0&sortby=end_of_date&sortorder=desc",
        "fetchedAt": "2026-12-01T22:47:09.068Z"
      },
      {
        "id": "index-history",
        "url": "data/index-history.json",
        "fetchedAt": null
      },
      {
        "id": "cn-market-data",
        "url": "data/cn-market-data.json",
        "fetchedAt": null
      },
      {
        "id": "macro-posture",
        "url": "data/macro-posture.json",
        "fetchedAt": null
      }
    ],
    "asOf": "2026-11-30",
    "generatedAt": "2026-12-01T22:47:09.068Z",
    "frequency": "monthly",
    "expectedLagDays": 45,
    "calendar": "cn",
    "units": {
      "rows[].markets.*.share": "ratio（有利票数 ÷ 4）",
      "rows[].markets.*.favorable": "张",
      "rows[].markets.*.inputs.pe.value": "倍（PE）",
      "rows[].markets.*.inputs.price.value": "点",
      "rows[].markets.*.inputs.rate.value": "%（短端利率）"
    },
    "currency": null,
    "status": "complete",
    "ledger": "L-117",
    "since": "2026-12",
    "firstJudge": "2030-01",
    "latestFirstJudge": "2032-01",
    "current": {
      "month": "2026-12",
      "markets": {
        "A": {
          "votes": {
            "valuation": false,
            "trend": true,
            "liquidity": false,
            "global": false
          },
          "favorable": 3,
          "share": 0.75,
          "inputs": {
            "pe": {
              "value": 12.85,
              "date": "2026-12-01",
              "source": "legulegu:index-basic-pe addTtmPe（沪深300 滚动市盈率）",
              "percentile": 0.6625
            },
            "price": {
              "value": 4082.27,
              "date": "2026-12-01",
              "source": "index-history.json indexes.csi300.monthly"
            },
            "rate": {
              "value": 1.4,
              "date": "2026-12-01",
              "source": "cn-market-data.json series.cnShibor3m（3M Shibor 月末结算值；研究用 FRED，见 CLARIFY-2）"
            },
            "ratePrev3": {
              "value": 1.43,
              "date": "2026-09-30",
              "source": "cn-market-data.json series.cnShibor3m（3M Shibor 月末结算值；研究用 FRED，见 CLARIFY-2）"
            },
            "tier": {
              "value": "lean-offense",
              "status": "estimate",
              "source": "macro-posture.json backtest.live.rows 月末正式定档"
            }
          }
        },
        "H": {
          "votes": {
            "valuation": false,
            "trend": null,
            "liquidity": false,
            "global": false
          },
          "favorable": null,
          "share": null,
          "inputs": {
            "pe": {
              "value": 12.76,
              "date": "2026-12-01",
              "source": "eniu.com/chart/peindex/hkhsi/t/all + data-raw/jixing-global/hk-daily.json 官方日报拼接",
              "percentile": 0.6125
            },
            "price": {
              "value": null,
              "date": null,
              "source": "index-history.json indexes.hsi.daily → lastByMonth（不用 hsi.monthly，见 CLARIFY-2 / TODO parseMonthly）"
            },
            "rate": {
              "value": 3.54857,
              "date": "2026-12-01",
              "source": "HKMA daily-figures-interbank-liquidity hibor_fixing_1m → 月末最后营业日（不用月度公报，避免发布滞后）"
            },
            "ratePrev3": {
              "value": 3.00518,
              "date": "2026-09-30",
              "source": "HKMA daily-figures-interbank-liquidity hibor_fixing_1m → 月末最后营业日（不用月度公报，避免发布滞后）"
            },
            "tier": {
              "value": "lean-offense",
              "status": "estimate",
              "source": "macro-posture.json backtest.live.rows 月末正式定档"
            }
          }
        }
      },
      "tierStatus": "estimate"
    },
    "rows": [],
    "returns": [],
    "missing": []
  }
}
