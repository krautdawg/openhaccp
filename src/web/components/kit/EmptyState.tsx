import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** What an empty list is for and the one step that fills it. Teaches, never just says "nothing here". */
export function EmptyState({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="kit-empty">
      {Icon && <Icon size={32} strokeWidth={1.75} aria-hidden />}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
