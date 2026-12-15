import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../../shared/auth.ts';
import type { Organization } from '../../../shared/organization.ts';
import { InlineEdit } from '../../components/InlineEdit.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { useText } from '../../lang/index.ts';

/** Name and letterhead of the organisation. Look and product name are not settings: they live in shared/brand.ts. */
export function OrganizationSettings({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('settings.title'));
  const qc = useQueryClient();
  const canWrite = me.permissions.settings === 'write';
  const { data: org } = useQuery({ queryKey: ['organization'], queryFn: () => api<Organization>('/organization') });

  async function save(body: Partial<Organization>) {
    let updated: Organization;
    try {
      updated = await api<Organization>('/organization', { method: 'PATCH', body, ifMatch: org?.version });
    } catch (err) {
      // Someone else saved meanwhile: show their state, the user repeats the change.
      if (err instanceof ApiError && err.problem.status === 412) await qc.invalidateQueries({ queryKey: ['organization'] });
      throw err;
    }
    qc.setQueryData(['organization'], updated);
    await qc.invalidateQueries({ queryKey: ['me'] });
    await qc.invalidateQueries({ queryKey: ['branding'] });
  }

  if (!org) return <div className="skeleton" style={{ width: 280 }} />;
  const edit = (label: string, key: keyof Organization) =>
    canWrite ? <InlineEdit label={label} field={key} value={(org[key] as string | null) ?? ''} onSave={(v) => save({ [key]: v } as Partial<Organization>)} /> : ((org[key] as string | null) ?? '—');
  return (
    <>
      <section aria-labelledby="org">
        <h2 id="org" style={{ marginBottom: 'var(--s-4)' }}>{tx('settings.tab.organization')}</h2>
        <dl className="facts">
          <dt>{tx('settings.org.name')}</dt><dd>{edit(tx('settings.org.nameLabel'), 'name')}</dd>
          <dt>{tx('settings.org.timeZone')}</dt><dd>{org.timeZone}</dd>
        </dl>
      </section>
      <section className="section" aria-labelledby="letterhead">
        <h2 id="letterhead">{tx('settings.org.letterhead')}</h2>
        <p className="muted" style={{ marginTop: 0 }}>{tx('settings.org.letterheadHint')}</p>
        <dl className="facts">
          <dt>{tx('settings.org.street')}</dt><dd>{edit(tx('settings.org.street'), 'street')}</dd>
          <dt>{tx('settings.org.postalCode')}</dt><dd>{edit(tx('settings.org.postalCode'), 'postalCode')}</dd>
          <dt>{tx('settings.org.city')}</dt><dd>{edit(tx('settings.org.city'), 'city')}</dd>
          <dt>{tx('settings.org.email')}</dt><dd>{edit(tx('settings.org.email'), 'email')}</dd>
        </dl>
      </section>
    </>
  );
}
