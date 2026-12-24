import React from 'react'
import { isChunkLoadError, reopen } from '../utils/reopen'

interface Props { children: React.ReactNode; resetKey?: string }
interface State { error: Error | null; reopening: boolean }

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, reopening: false }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error): void {
    console.error('[ErrorBoundary]', error)
    if (isChunkLoadError(error)) this.setState({ reopening: reopen(error) })
  }

  componentDidUpdate(prev: Props): void {
    // 切换路由后自动清除错误，不用手动刷新
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null, reopening: false })
  }

  render(): React.ReactNode {
    const { error, reopening } = this.state
    if (!error) return this.props.children
    if (reopening) return <div role="status" className="container page-loading">网站刚更新，正在重新打开…</div>
    return (
      <div role="alert" className="container page-loading">
        <p>{isChunkLoadError(error) ? '网站可能正在更新，过一分钟再打开。' : '这一页出错了，没打开。'}</p>
        <button type="button" className="btn btn-primary" onClick={() => { if (!reopen(error, true)) window.location.reload() }}>再试一次</button>
      </div>
    )
  }
}
