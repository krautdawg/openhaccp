import { useEffect } from 'react';
import { useBranding } from './branding.ts';

export function useTitle(title: string) {
  const name = useBranding()?.portalName ?? 'OpenVerein';
  useEffect(() => {
    document.title = `${title} · ${name}`;
  }, [title, name]);
}
