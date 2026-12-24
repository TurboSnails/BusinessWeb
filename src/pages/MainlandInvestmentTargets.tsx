import React from 'react'
import { PageTitle } from '../components/ui/PageTabs'
import AIDiffusion from '../components/AIDiffusion'
import PlainCard from '../components/PlainCard'
import { Page } from '../components/ui'

export default function MainlandInvestmentTargets(): JSX.Element {
  return (
    <Page>
      <PageTitle>A 股观察池</PageTitle>

      <PlainCard
        testId="ml-plain"
        title="这是 2026 年 1 月 9 日写的观察名单，之后没有更新"
        action="不要照着它买卖。想看哪家公司，先查它现在的情况。"
        rows={[
          { id: 'infra', label: '电力与液冷', word: '5 只，原文排第一', tone: 'mid' },
          { id: 'device', label: 'AI 眼镜和手机', word: '9 只', tone: 'mid' },
          { id: 'app', label: '医疗与金融应用', word: '5 只', tone: 'mid' },
          { id: 'hard', label: '芯片和智能驾驶', word: '9 只', tone: 'mid' },
        ]}
        note="名单里的预期和订单数字都是当时写下的，本页没有复核。"
      />

      <AIDiffusion />
    </Page>
  )
}
