import { Component, type ErrorInfo, type ReactNode } from 'react';
import { captureClientException } from '../services/sentryClient';

interface ErrorBoundaryProps {
  variant: 'stage' | 'app';
  children: ReactNode;
  onFallbackToYouTube?: () => void;
  onNavigateHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    captureClientException(error, {
      scope: `ErrorBoundary:${this.props.variant}`,
      componentStack: info.componentStack ?? undefined,
    });
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.variant === 'stage') {
      return (
        <div
          className="stage-error-fallback"
          role="alert"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            background: 'radial-gradient(circle at 50% 35%, #111c30 0%, #070b12 72%)',
            color: '#f8fafc',
          }}
        >
          <div
            className="glass-card"
            style={{
              maxWidth: 440,
              padding: '22px 24px',
              borderRadius: 16,
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 18 }}>3D Stage Unavailable</h2>
            <p style={{ margin: 0, fontSize: 13, color: '#cbd5e1', lineHeight: 1.5 }}>
              WebGL hit an error on this device. Your trainer connection, power physics, and bike
              computer continue running normally.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={this.handleRetry}>
                Retry 3D Stage
              </button>
              {this.props.onFallbackToYouTube && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={this.props.onFallbackToYouTube}
                >
                  Switch to YouTube Video
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <main
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: '#070b12',
          color: '#f8fafc',
          fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        }}
      >
        <div
          style={{
            maxWidth: 460,
            padding: '28px 26px',
            borderRadius: 18,
            background: 'rgba(15, 23, 42, 0.9)',
            border: '1px solid rgba(148, 163, 184, 0.25)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <h1 style={{ margin: 0, fontSize: 22 }}>Cockpit Encountered an Error</h1>
          <p style={{ margin: 0, fontSize: 14, color: '#cbd5e1', lineHeight: 1.5 }}>
            {this.state.message || 'Please reload to restore the VeloTorq cockpit.'} Your saved
            rides and checkpoints remain safely stored in this browser.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '10px 18px',
                borderRadius: 10,
                border: 'none',
                background: '#38bdf8',
                color: '#061220',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Reload Cockpit
            </button>
            {this.props.onNavigateHome && (
              <button
                type="button"
                onClick={this.props.onNavigateHome}
                style={{
                  padding: '10px 18px',
                  borderRadius: 10,
                  border: '1px solid rgba(148, 163, 184, 0.4)',
                  background: 'transparent',
                  color: '#f8fafc',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Back to Home
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }
}
