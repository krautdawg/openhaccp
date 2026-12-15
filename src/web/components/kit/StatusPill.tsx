import { STATUS, type CheckStatus } from './status.ts';
import { Values } from './Values.tsx';
import { useText } from '../../lang/index.ts';

/** Status of a check as icon plus word (never colour alone). `label` replaces the word, e.g. "Abweichung: 9 °C". */
export function StatusPill({ status, label }: { status: CheckStatus; label?: string }) {
  const tx = useText();
  const { key, icon: Icon } = STATUS[status];
  return (
    <span className="kit-pill" data-s={status}>
      <Icon size={16} strokeWidth={2.5} aria-hidden />
      {label ? <Values text={label} /> : tx(key)}
    </span>
  );
}
