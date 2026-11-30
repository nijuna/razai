import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorBanner, Button } from '@ui/index';

interface Props {
  moduleLabel: string;
  children: ReactNode;
}
interface State {
  error: Error | null;
}

/** Keeps a failure in one module from blanking the whole workspace (design §13). */
export class RouteErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[${this.props.moduleLabel}]`, error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <ErrorBanner action={<Button size="sm" onClick={() => this.setState({ error: null })}>Retry</Button>}>
          {this.props.moduleLabel} could not be displayed: {this.state.error.message}
        </ErrorBanner>
      );
    }
    return this.props.children;
  }
}
