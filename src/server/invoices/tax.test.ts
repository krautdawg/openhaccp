import { describe, expect, it } from 'vitest';
import { isMemberFee, TAX_NOTE, taxNote } from './tax.ts';

const line = (taxRate = 0, sphere: Parameters<typeof isMemberFee>[1][number]['sphere'] = null) => ({ taxRate, sphere });

describe('Steuerhinweis auf Rechnungen ohne Umsatzsteuer', () => {
  it('erkennt den echten Mitgliedsbeitrag an Art und Sphäre der Positionen', () => {
    // Vorgabe der Beitragspläne: Sphäre nicht gesetzt.
    expect(isMemberFee({ kind: 'membership', fee_run_id: 'r1' }, [line(), line()])).toBe(true);
    expect(isMemberFee({ kind: 'membership', fee_run_id: null }, [line(0, 'ideell')])).toBe(true);
    // Ein Storno erbt die Beitragslauf-Kennung und folgt der Rechnung, die es aufhebt.
    expect(isMemberFee({ kind: 'cancellation', fee_run_id: 'r1' }, [line()])).toBe(true);
    expect(isMemberFee({ kind: 'cancellation', fee_run_id: null }, [line()])).toBe(false);
    // Unechter Beitrag: der Beitragsplan bucht ausdrücklich in den Zweckbetrieb oder den wirtschaftlichen Betrieb.
    expect(isMemberFee({ kind: 'membership', fee_run_id: 'r1' }, [line(0, 'zweck')])).toBe(false);
    expect(isMemberFee({ kind: 'membership', fee_run_id: 'r1' }, [line(), line(0, 'wirtschaft')])).toBe(false);
    // Alles andere ist keine Beitragsrechnung.
    expect(isMemberFee({ kind: 'other', fee_run_id: null }, [line()])).toBe(false);
    expect(isMemberFee({ kind: 'dunning_fee', fee_run_id: null }, [line()])).toBe(false);
    expect(isMemberFee({ kind: 'membership', fee_run_id: 'r1' }, [line(19)])).toBe(false);
    expect(isMemberFee({ kind: 'membership', fee_run_id: 'r1' }, [])).toBe(false);
  });

  it('nennt beim Beitrag die Nichtsteuerbarkeit, nicht § 19 UStG', () => {
    expect(taxNote({ memberFee: true, smallBusiness: true })).toBe(TAX_NOTE.memberFee);
    expect(taxNote({ memberFee: true, smallBusiness: false })).toBe(TAX_NOTE.memberFee);
    expect(taxNote({ memberFee: true, smallBusiness: true })).not.toContain('§ 19');
    // Eigene Umsätze des Kleinunternehmers sind steuerbar und nur steuerfrei: dort gehört der Hinweis hin.
    expect(taxNote({ memberFee: false, smallBusiness: true })).toBe(TAX_NOTE.smallBusiness);
    expect(taxNote({ memberFee: false, smallBusiness: false })).toBe(TAX_NOTE.none);
  });
});
