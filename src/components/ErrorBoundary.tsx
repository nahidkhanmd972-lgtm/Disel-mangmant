import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App error boundary caught:', error, info.componentStack);
  }

  handleReload = () => {
    this.setState({ hasError: false });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#060B16] p-5 text-white">
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-amber-400/40 bg-[#0A1933] p-6 text-center shadow-2xl">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h1 className="font-display text-lg font-extrabold text-white">
                Something interrupted the screen
              </h1>
              <p className="text-xs leading-relaxed text-blue-100/80">
                Your saved fuel records are safe on this device. Tap reload to continue.
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-400"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
