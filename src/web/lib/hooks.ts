import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Group } from '../../shared/groups.ts';
import { api } from './api.ts';

export const courtVar = (color: string) => ({ '--court': `var(--court-${color})` }) as React.CSSProperties;

export function useGroups(includeArchived = false) {
  return useQuery({ queryKey: ['groups', includeArchived], queryFn: () => api<Group[]>(`/groups${includeArchived ? '?includeArchived=true' : ''}`) });
}

export function todayLocal() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
}

/**
 * Menüs öffnen nach unten. Ist dort kein Platz mehr, klappen sie nach oben, statt unter den Fensterrand zu
 * rutschen. Gemessen wird beim Öffnen, weil die Höhe erst dann feststeht; ein Menü, das auf schmalen Geräten
 * fest am unteren Rand sitzt (`position: fixed`), bleibt, wie es ist.
 */
export function useMenuFlip() {
  useEffect(() => {
    const onToggle = (e: Event) => {
      const details = e.target;
      if (!(details instanceof HTMLDetailsElement) || !details.classList.contains('menu')) return;
      const list = details.querySelector<HTMLElement>(':scope > .menu-list');
      if (!list) return;
      // Immer erst zurücksetzen: sonst misst das nächste Öffnen die umgeklappte oder gedeckelte Lage.
      list.classList.remove('menu-up');
      list.style.maxHeight = '';
      if (!details.open || getComputedStyle(list).position === 'fixed') return;
      const summary = details.querySelector(':scope > summary')?.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      const below = window.innerHeight - box.top;
      const above = (summary?.top ?? 0) - 4;
      const needed = box.height + 8;
      if (needed <= below) return;
      // Nach oben nur, wenn es dort wirklich passt: über den oberen Fensterrand hinaus käme man nicht mehr hin,
      // nach unten schiebt das Menü die Seite wenigstens auf.
      if (needed <= above) {
        list.classList.add('menu-up');
        // Wächst das Menü danach (etwa „Als Ansicht speichern“), scrollt es, statt über den oberen Rand zu wachsen.
        list.style.maxHeight = `${Math.round(above - 8)}px`;
        return;
      }
      // Es passt nirgends: die größere Seite nehmen und auf die sichtbare Höhe deckeln (eigener Scrollbalken).
      if (above > below) list.classList.add('menu-up');
      list.style.maxHeight = `${Math.max(120, Math.round((above > below ? above : below) - 8))}px`;
    };
    // `toggle` steigt nicht auf, wird in der Einfangphase aber zugestellt — ein Zuhörer für die ganze App.
    document.addEventListener('toggle', onToggle, true);
    return () => document.removeEventListener('toggle', onToggle, true);
  }, []);
}
