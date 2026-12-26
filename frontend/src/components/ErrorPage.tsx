import { Component, type ReactNode } from 'react'

/** Keeps a rendering error from leaving a blank page. The header stays, and the visitor can reload or go back. */
export class ErrorPage extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="mx-auto max-w-2xl px-4 py-20 sm:px-6">
        <h1 className="text-3xl font-bold">This page could not be shown</h1>
        <p className="mt-3 text-lg text-soft">Something went wrong in the browser. The check itself is saved on the server.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Reload</button>
          <a href="#/" className="btn btn-quiet">Back to start</a>
        </div>
      </div>
    )
  }
}
