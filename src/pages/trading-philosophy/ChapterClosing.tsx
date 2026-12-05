import React from 'react'
import { Rocket } from 'lucide-react'

/** 最后的话 */
export function ChapterClosing(): JSX.Element {
  return (
  <div style={{
    background: 'var(--accent-soft)',
    color: 'var(--text-primary)',
    padding: '28px 20px',
    borderRadius: 'var(--radius-lg)',
    border: '1px solid var(--border-subtle)',
    textAlign: 'center'
  }}>
    <div style={{ fontSize: '1.1rem', lineHeight: '1.8', marginBottom: '16px', opacity: 0.95 }}>
      <div style={{ fontWeight: '700', marginBottom: '12px' }}>
        "这套体系不会让你一夜暴富,但会让你十年不败。"
      </div>
      <div>
        "当别人恐惧时你贪婪的前提是:你真的看到了资金的脚印。"
      </div>
    </div>
    <div style={{
      marginTop: '24px',
      padding: '16px',
      background: 'var(--bg-card)',
      border: '1px solid var(--border-subtle)',
      borderRadius: '8px',
      fontSize: '1rem',
      fontWeight: '600'
    }}>
      现在,关掉所有学习资料,打开行情软件,开始你的1万小时刻意练习吧! <Rocket size={20} style={{ verticalAlign: 'middle' }} />
    </div>
  </div>
  )
}
