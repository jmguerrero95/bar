import { Component } from "react";
import type { ReactNode } from "react";
import { Button } from "./ui/Button";

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] px-4">
          <div className="max-w-md text-center space-y-4">
            <h1 className="text-xl font-bold">Algo salió mal</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              {this.state.error.message}
            </p>
            <div className="flex gap-2 justify-center">
              <Button onClick={() => (window.location.href = "/")}>Volver al Salón</Button>
              <Button variant="secondary" onClick={() => window.location.reload()}>
                Recargar
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}