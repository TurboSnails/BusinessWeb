import React from 'react'

/**
 * 面板开头的三句白话：这是什么 / 怎么看 / 注意。每句一两句话，写数据本身是什么，不写结论。
 * terms 是本面板会用到的名词，折叠在「名词解释」里。
 */
export function PanelGuide({ what, how, watch, terms }: {
  what: React.ReactNode
  how: React.ReactNode
  watch?: React.ReactNode
  terms?: [string, React.ReactNode][]
}): JSX.Element {
  return <div className="usdc-guide" role="note" aria-label="新手说明">
    <dl>
      <div><dt>这是什么</dt><dd>{what}</dd></div>
      <div><dt>怎么看</dt><dd>{how}</dd></div>
      {watch && <div><dt>注意</dt><dd>{watch}</dd></div>}
    </dl>
    {terms && terms.length > 0 && <details className="usdc-guide__terms">
      <summary>名词解释（{terms.length}）</summary>
      <dl>{terms.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl>
    </details>}
  </div>
}

/** 口径、范围这类长说明默认折叠，需要时再展开 */
export function MethodNote({ summary = '数据口径与范围', children }: { summary?: string; children: React.ReactNode }): JSX.Element {
  return <details className="usdc-method">
    <summary>{summary}</summary>
    <div className="usdc-method__body">{children}</div>
  </details>
}
