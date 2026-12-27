import { Component, type ReactNode } from 'react';
import { Button } from '../components/ui/button';

interface State {
  error: Error | null;
}

/** Shows what went wrong instead of a blank window. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error('Something went wrong.') };
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="grid h-dvh place-items-center bg-background p-8">
        <div className="max-w-md text-center">
          <h1 className="text-base font-semibold">RelayMail ran into a problem</h1>
          <p className="mt-2 text-muted-foreground wrap-anywhere">{error.message}</p>
          <p className="mt-2 text-muted-foreground">Your mail and drafts are still stored.</p>
          <Button className="mt-4" onClick={() => location.reload()}>
            Reload
          </Button>
        </div>
      </div>
    );
  }
}
