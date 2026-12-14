import { UserRound } from 'lucide-react';
import { displayName, type Person } from '../../shared/persons.ts';
import { api } from './api.ts';
import { searchProviders } from './commands.ts';

// Persons in the command palette: type a name, e-mail or town and jump to the record.
searchProviders.push(async (q, go) => {
  const res = await api<{ items: Person[] }>(`/persons?q=${encodeURIComponent(q)}&limit=6&status=all`);
  return res.items.map((p) => ({ id: `person-${p.id}`, label: displayName(p), hint: p.city ?? undefined, icon: UserRound, run: () => go(`/personen/${p.id}`) }));
});
