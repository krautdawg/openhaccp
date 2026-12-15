import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: the one thing to do on this screen; secondary: the alternative; danger: records a deviation. */
  tone?: 'primary' | 'secondary' | 'danger';
  icon?: LucideIcon;
  /** A second, smaller line under the label, e.g. "Kühlraum 1 · 14:00". */
  sub?: ReactNode;
  busy?: boolean;
}

/** The primary thumb button: full width, 64 px high, one per screen. Disabled while `busy`. */
export function BigAction({ tone = 'primary', icon: Icon, sub, busy, children, disabled, type = 'button', ...rest }: Props) {
  return (
    <button type={type} className="kit-action" data-tone={tone} aria-busy={busy || undefined} disabled={disabled || busy} {...rest}>
      {Icon && <Icon size={26} strokeWidth={2.25} aria-hidden />}
      <span className="kit-action-text">
        {children}
        {sub && <small>{sub}</small>}
      </span>
    </button>
  );
}
