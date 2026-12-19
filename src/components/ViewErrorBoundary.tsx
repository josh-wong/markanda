import { Component, type ReactNode } from 'react';

interface ViewErrorBoundaryProps {
  children: ReactNode;
  /** Called before the retry re-renders, so the caller can discard a cached failed import. */
  onRetry: () => void;
}

/** Keeps a view that failed to load from blanking the whole app, and offers a retry. */
export class ViewErrorBoundary extends Component<ViewErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  retry = () => {
    this.props.onRetry();
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert">
        <p>This view could not load. Check your connection, or reload the page if the site was just updated.</p>
        <button type="button" onClick={this.retry}>
          Retry
        </button>
      </div>
    );
  }
}
