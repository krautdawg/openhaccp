import type { InvoiceKind, Sphere } from '../db.ts';

/**
 * Was unter der Summe steht, wenn keine Umsatzsteuer ausgewiesen ist. Drei Fälle, weil sie drei verschiedene
 * Dinge behaupten: ein echter Mitgliedsbeitrag ist nicht steuerbar (kein Leistungsaustausch mit der einzelnen
 * Person, Abschn. 1.4 Abs. 1 UStAE), ein Kleinunternehmer-Umsatz ist steuerbar und nach § 19 UStG steuerfrei
 * (der Hinweis darauf ist nach § 34a UStDV Pflichtangabe), und sonst sagt der Satz nur, was fehlt.
 */
export const TAX_NOTE = {
  memberFee: 'Mitgliedsbeiträge unterliegen nicht der Umsatzsteuer.',
  smallBusiness: 'Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.',
  none: 'Im Gesamtbetrag ist keine Umsatzsteuer enthalten.',
} as const;

/**
 * Echter Mitgliedsbeitrag: eine Beitragsrechnung (oder deren Storno, das die Beitragslauf-Kennung erbt), deren
 * Positionen ohne Umsatzsteuer im ideellen Bereich liegen. Die Sphäre ist die der Buchung (Position, sonst Konto);
 * `null` zählt als ideell; eine Position, die ein Beitragsplan ausdrücklich dem Zweckbetrieb oder dem wirtschaftlichen
 * Geschäftsbetrieb zuordnet, ist ein unechter Beitrag (Leistung an die einzelne Person) und zählt nicht.
 */
export function isMemberFee(
  inv: { kind: InvoiceKind; fee_run_id: string | null },
  lines: { taxRate: number; sphere: Sphere | null }[],
) {
  const fromFees = inv.kind === 'membership' || (!!inv.fee_run_id && inv.kind === 'cancellation');
  return fromFees && lines.length > 0 && lines.every((l) => l.taxRate === 0 && (l.sphere === null || l.sphere === 'ideell'));
}

/** Der Satz unter der Summe einer Rechnung ohne ausgewiesene Umsatzsteuer. */
export function taxNote(o: { memberFee: boolean; smallBusiness: boolean }) {
  return o.memberFee ? TAX_NOTE.memberFee : o.smallBusiness ? TAX_NOTE.smallBusiness : TAX_NOTE.none;
}
