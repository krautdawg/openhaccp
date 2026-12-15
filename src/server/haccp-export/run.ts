import { createHash } from 'node:crypto';
import { audit, type AuditActor } from '../audit.ts';
import { config } from '../config.ts';
import type { Db } from '../db.ts';
import { localDay } from '../haccp/due.ts';
import { renderInspection } from '../pdf/inspection.ts';
import type { UiLang } from '../../shared/lang.ts';
import { loadExport, nextExportNumber, type ExportScope } from './data.ts';

/**
 * Renders the inspector PDF for a scope and logs `export.inspector_pdf` with number, range, templates, head hash and
 * the SHA-256 of the file, in one transaction with the export number (a failed render uses no number).
 */
export async function inspectionPdf(db: Db, organizationId: string, scope: ExportScope, actor: AuditActor, lang: UiLang = 'de') {
  return db.transaction().execute(async (tx) => {
    const data = await loadExport(tx, organizationId, scope, lang);
    const createdAt = new Date();
    const number = await nextExportNumber(tx, organizationId, Number(localDay(createdAt, data.timeZone).slice(0, 4)));
    const pdf = await renderInspection({ ...data, org: { ...data.org, demo: data.org.demo || config.demoMode } }, { number, createdAt, createdBy: actor.name, lang });
    const sha256 = createHash('sha256').update(pdf).digest('hex');
    await audit(tx, organizationId, actor, {
      action: 'export.inspector_pdf',
      entityType: 'export',
      entityId: null,
      diff: { number, from: scope.from, to: scope.to, templateIds: scope.templateIds ?? null, templates: data.templates.map((t) => t.name), headSeq: data.chain.headSeq, headHash: data.chain.headHash, chainOk: data.chain.ok, sha256 },
    });
    return { pdf, number, sha256 };
  });
}

export const pdfName = (number: string, lang: UiLang = 'de') => `${lang === 'en' ? 'Self-checks' : 'Eigenkontrollen'}-${number}.pdf`;
