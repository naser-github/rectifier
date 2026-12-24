import type { ReactNode } from "react";

interface WorkspaceProps {
  readonly input: ReactNode;
  readonly actions: ReactNode;
  readonly result: ReactNode;
}

export function Workspace({ input, actions, result }: WorkspaceProps): ReactNode {
  return (
    <main className="grid grid-cols-1 gap-3 p-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_142px_minmax(0,1fr)] lg:gap-4 lg:overflow-hidden lg:p-5">
      {input}
      {actions}
      {result}
    </main>
  );
}
