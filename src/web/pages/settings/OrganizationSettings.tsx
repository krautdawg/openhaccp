import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../../shared/auth.ts';
import type { Organization } from '../../../shared/organization.ts';
import { InlineEdit } from '../../components/InlineEdit.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';

/** Name and letterhead of the organisation. Look and product name are not settings: they live in shared/brand.ts. */
export function OrganizationSettings({ me }: { me: Me }) {
  useTitle('Einstellungen');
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
        <h2 id="org" style={{ marginBottom: 'var(--s-4)' }}>Organisation</h2>
        <dl className="facts">
          <dt>Name</dt><dd>{edit('Name der Organisation', 'name')}</dd>
          <dt>Zeitzone</dt><dd>{org.timeZone}</dd>
        </dl>
      </section>
      <section className="section" aria-labelledby="letterhead">
        <h2 id="letterhead">Briefkopf</h2>
        <p className="muted" style={{ marginTop: 0 }}>Steht auf Briefen und in der Fußzeile von PDFs.</p>
        <dl className="facts">
          <dt>Straße</dt><dd>{edit('Straße', 'street')}</dd>
          <dt>PLZ</dt><dd>{edit('PLZ', 'postalCode')}</dd>
          <dt>Ort</dt><dd>{edit('Ort', 'city')}</dd>
          <dt>E-Mail</dt><dd>{edit('E-Mail', 'email')}</dd>
        </dl>
      </section>
    </>
  );
}
