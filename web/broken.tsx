// A page that breaks closes alone: the person goes back, and the report names the error. Without this, React takes the whole app away (report 01f49168).
import { Component, type ReactNode } from 'react'
import { Ask } from './ui'
import { broke, openReport } from './report'

export class Safe extends Component<{ back: () => unknown; children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  componentDidCatch(e: unknown) { broke(e) }
  render() {
    if (!this.state.broken) return this.props.children
    const back = async () => { await this.props.back(); this.setState({ broken: false }) }
    return <Ask title="This page has a problem" text="Your songs are safe. A report tells us the reason." onClose={back} buttons={[['Report a Bug', openReport], ['Go Back', back]]} />
  }
}
