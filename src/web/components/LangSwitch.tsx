import { Languages } from 'lucide-react';
import { UI_LANG_NAME, type UiLang } from '../../shared/lang.ts';
import { useText, useUiLang } from '../lang/index.ts';

/**
 * The interface language switch (decision D15, product-neutral): one button that names the other language in that
 * language. Sits in the shell's rail foot, the phone's "Mehr" sheet and on the sign-in pages.
 */
export function LangSwitch({ className, iconSize = 16, collapsed = false }: { className?: string; iconSize?: number; collapsed?: boolean }) {
  const { lang, setLang } = useUiLang();
  const tx = useText();
  const other: UiLang = lang === 'de' ? 'en' : 'de';
  const label = tx('lang.switch.label', { name: UI_LANG_NAME[lang], other: UI_LANG_NAME[other] });
  return (
    <button type="button" className={className} aria-label={label} title={collapsed ? label : undefined} onClick={() => void setLang(other)}>
      <Languages size={iconSize} aria-hidden />
      <span className={collapsed ? 'rail-label' : undefined} lang={other}>{UI_LANG_NAME[other]}</span>
    </button>
  );
}
