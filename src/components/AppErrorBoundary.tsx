import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { children: ReactNode; }
interface State { hasError: boolean; error: Error | null; }

export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Watchlog encountered a rendering error.', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return <main role="alert" className="app-error-fallback">
        <h1>Watchlog ran into a problem</h1>
        <p>Reload the page to continue. Changes saved before the problem remain available.</p>
        {this.state.error && <p className="app-error-detail">{this.state.error.message}</p>}
        <button type="button" onClick={() => window.location.reload()}>Reload Watchlog</button>
      </main>;
    }
    return this.props.children;
  }
}
