// 研究评级归档：站内（companySignals / 候选池提醒）与服务端每日提醒邮件共用。
// 归档规则只在 features/research/rating.ts 写一份，这里把档位映射成历史上沿用的中文五档（信号账本、提醒按这五档比较）。
import { parseRating, RATING_LEVEL_NAME } from '../research/rating.js'

export type RatingBucket = '优先关注' | '条件关注' | '观察' | '回避' | '未估值'

/** 各来源评级用语不一（逢低增持/买入/首选/核心配置…），统一归到五档；未识别的一律「观察」 */
export function ratingBucket(rating: string): RatingBucket {
  return RATING_LEVEL_NAME[parseRating(rating).level] as RatingBucket
}
