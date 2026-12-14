/**
 * Import targets for member rows, with header names we recognise: German UI labels, easyVerein API names, and
 * Campai's export columns in its English and German UI. Campai's exact export headers are unconfirmed (no real export
 * was captured), so every Campai column has several plausible spellings; matching ignores case, accents and punctuation.
 */
export const TARGETS = {
  sourceId: { label: 'ID im bisherigen System', synonyms: ['id', 'contactid', 'kontaktid', 'campaiid', 'externeid', 'sourceid', 'objectid'] },
  membershipNumber: { label: 'Mitgliedsnummer', synonyms: ['mitgliedsnummer', 'mitgliedsnr', 'mitgliednr', 'mitgliedernummer', 'membershipnumber', 'membernumber', 'membersnumber', 'contactnumbersmember', 'nummer'] },
  contactType: { label: 'Kontaktart', synonyms: ['contacttypes', 'contacttype', 'kontaktarten', 'kontaktart', 'kontakttypen', 'kontakttyp'] },
  contactNumber: { label: 'Kontaktnummer (Nicht-Mitglieder)', synonyms: ['contactnumber', 'kontaktnummer', 'customernumber', 'kundennummer', 'sponsornumber', 'sponsorennummer', 'addressnumber', 'adressnummer', 'contributornumber', 'unterstuetzernummer', 'employeenumber', 'mitarbeiternummer', 'suppliernumber', 'lieferantennummer'] },
  firstName: { label: 'Vorname', synonyms: ['vorname', 'firstname'] },
  lastName: { label: 'Nachname', synonyms: ['nachname', 'familienname', 'familyname', 'lastname'] },
  companyName: { label: 'Firma', synonyms: ['firma', 'firmenname', 'companyname', 'organisation', 'unternehmen', 'organization', 'organizationname', 'organisationname', 'institution', 'institutionname'] },
  gender: { label: 'Geschlecht', synonyms: ['geschlecht', 'gender'] },
  birthDate: { label: 'Geburtsdatum', synonyms: ['geburtsdatum', 'geburtstag', 'dateofbirth', 'birthdate', 'birthday', 'geboren'] },
  email: { label: 'E-Mail', synonyms: ['email', 'emailadresse', 'emailprivat', 'privateemail', 'primaryemail', 'mail'] },
  phone: { label: 'Telefon', synonyms: ['telefon', 'telefonprivat', 'privatephone', 'telefonnummer', 'mobil', 'handy', 'mobiltelefon', 'mobilephone', 'phone'] },
  street: { label: 'Straße', synonyms: ['strasse', 'strassehausnummer', 'strasseundhausnummer', 'street', 'addressline', 'adresszeile'] },
  postalCode: { label: 'PLZ', synonyms: ['plz', 'postleitzahl', 'zip', 'postalcode'] },
  city: { label: 'Ort', synonyms: ['ort', 'stadt', 'wohnort', 'city'] },
  country: { label: 'Land', synonyms: ['land', 'country', 'staat'] },
  joinDate: { label: 'Eintritt', synonyms: ['eintrittsdatum', 'eintritt', 'mitgliedseit', 'joindate', 'beitritt', 'beitrittsdatum', 'entrydate', 'entry', 'entryat', 'membershipentry'] },
  noticeDate: { label: 'Kündigung eingegangen am', synonyms: ['kuendigungsdatum', 'gekuendigtam', 'kuendigungseingang', 'kuendigung', 'terminatedat', 'terminationdate', 'terminated', 'termination'] },
  exitDate: { label: 'Austritt', synonyms: ['austrittsdatum', 'austritt', 'resignationdate', 'kuendigungzum', 'exitdate', 'exit', 'exitat'] },
  exitReason: { label: 'Austrittsgrund', synonyms: ['austrittsgrund', 'kuendigungsgrund', 'terminationreason', 'exitreason'] },
  departments: { label: 'Abteilungen', synonyms: ['abteilungen', 'abteilung', 'aktiveabteilungen', 'departments', 'department', 'activedepartments'] },
  groups: { label: 'Gruppen', synonyms: ['gruppen', 'mitgliedsgruppen', 'gruppe', 'groups', 'group'] },
  tags: { label: 'Tags (werden Segment-Gruppen)', synonyms: ['tags', 'tag', 'schlagworte', 'merkmale'] },
  debtorNumber: { label: 'Debitornummer', synonyms: ['debitornummer', 'debitorennummer', 'debitor', 'debitornr', 'personenkonto', 'kontonummerdebitor', 'debtoraccount', 'debtornumber', 'account', 'debitorkonto'] },
  paymentMethod: { label: 'Zahlungsart', synonyms: ['zahlungsart', 'zahlweise', 'zahlungsmethode', 'paymentmethod', 'paymentmethodtype'] },
  iban: { label: 'IBAN', synonyms: ['iban'] },
  bic: { label: 'BIC', synonyms: ['bic', 'swift'] },
  accountHolder: { label: 'Kontoinhaber:in', synonyms: ['kontoinhaber', 'kontoinhaberin', 'bankaccountowner', 'inhaber', 'accountholder', 'accountholdername'] },
  mandateReference: { label: 'Mandatsreferenz', synonyms: ['mandatsreferenz', 'mandatsid', 'mandatereference', 'sepamandat', 'sepamandatsreferenz', 'sepamandateid', 'mandateid', 'sepamandatereference'] },
  mandateDate: { label: 'Mandat unterschrieben am', synonyms: ['datumdessepamandats', 'mandatsdatum', 'mandatvom', 'sepadate', 'sepamandatsdatum', 'unterschriftsdatum', 'signaturedate', 'sepamandatesignaturedate', 'mandatesignaturedate', 'unterschriebenam'] },
  note: { label: 'Notiz', synonyms: ['notiz', 'bemerkung', 'kommentar', 'notizen', 'note', 'notes'] },
} as const;
export type Target = keyof typeof TARGETS;
/** A custom field of the club as import target: `custom:<field id>`. */
export type CustomTarget = `custom:${string}`;

/** Import targets for payers and their SEPA mandates (Campai debtor export and similar). */
export const MANDATE_TARGETS = {
  membershipNumber: TARGETS.membershipNumber,
  debtorNumber: TARGETS.debtorNumber,
  accountHolder: TARGETS.accountHolder,
  iban: TARGETS.iban,
  bic: TARGETS.bic,
  mandateReference: TARGETS.mandateReference,
  mandateDate: TARGETS.mandateDate,
  creditorId: { label: 'Gläubiger-ID', synonyms: ['glaeubigerid', 'glaeubigeridentifikationsnummer', 'creditorid', 'creditoridentifier', 'cid'] },
  sequence: { label: 'Sequenz (Erst- oder Folgelastschrift)', synonyms: ['sequenz', 'sequenztyp', 'sequencetype', 'seqtp', 'lastschriftart', 'erstlastschrift'] },
  mandateStatus: { label: 'Mandatsstatus', synonyms: ['mandatsstatus', 'mandatestatus', 'status'] },
  lastCollected: { label: 'Letzte Lastschrift am', synonyms: ['letztelastschrift', 'zuletzteingezogen', 'letztenutzung', 'lastcollection', 'lastused', 'lastdebit'] },
} as const;
export type MandateTarget = keyof typeof MANDATE_TARGETS;

/** Import presets: the source system stored on imported persons and mandates. */
export const PRESETS = { easyverein: 'easyVerein', campai: 'Campai', netxp: 'Netxp', generic: 'Import' } as const;
export type Preset = keyof typeof PRESETS;

export const norm = (h: string) => h.toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/[^a-z0-9]/g, '');

// Ambiguous headers ("Name" may be the full name) only count when nothing clearer took the target.
const WEAK: Partial<Record<Target, string[]>> = { lastName: ['name'], street: ['adresse', 'anschrift'] };

/** "Person · First name", "Debtor: IBAN" → "First name", "IBAN"; the group prefix of a merged export header. */
const lastSegment = (h: string) => h.split(/\s+[·:›>|/–-]\s+|:\s*/).pop() ?? h;

/**
 * Suggests a target per header; each target is used at most once, clear names before ambiguous ones, the full header before its last segment.
 * `pinned` (normalised header → target) is a preset's fixed columns: they go first and take their targets from the general suggestion.
 */
export function suggestMapping<T extends string = Target>(headers: string[], targets: Record<T, { synonyms: readonly string[] }> = TARGETS as unknown as Record<T, { synonyms: readonly string[] }>, pinned: Partial<Record<string, T>> = {}): Record<string, T | null> {
  const used = new Set<T>();
  const out: Record<string, T | null> = Object.fromEntries(headers.map((h) => [h, null]));
  for (const h of headers) {
    const t = pinned[norm(h)];
    if (t && !used.has(t)) {
      out[h] = t;
      used.add(t);
    }
  }
  for (const pass of ['strong', 'weak'] as const) {
    for (const part of ['full', 'last'] as const) {
      for (const h of headers) {
        if (out[h]) continue;
        const n = norm(part === 'full' ? h : lastSegment(h));
        const hit = (Object.keys(targets) as T[]).find((t) => !used.has(t) && ((pass === 'strong' ? targets[t].synonyms : (WEAK[t as unknown as Target] ?? [])) as readonly string[]).includes(n));
        if (hit) {
          out[h] = hit;
          used.add(hit);
        }
      }
    }
  }
  return out;
}

/**
 * Netxp's „Liste exportieren“ columns with a fixed target. They go before the general suggestion, so „Eintrittsdatum“ beats
 * „Mitglied seit“ and the payer's bank columns („Zahler …“, the account Netxp clubs debit) beat the member's own ones.
 */
export const NETXP_COLUMNS: Partial<Record<string, Target>> = {
  id: 'sourceId', nr: 'membershipNumber', eintrittsdatum: 'joinDate', austrittsdatum: 'exitDate', abmeldungerhalten: 'noticeDate',
  spartennamen: 'departments', lkz: 'country', emailprivat: 'email', telefonprivat: 'phone', info: 'note', zahlart: 'paymentMethod',
  zahlerid: 'mandateReference', zahleriban: 'iban', zahlerbic: 'bic', zahlerkontoinhaber: 'accountHolder', zahlersepaerteiltam: 'mandateDate',
};
export const presetColumns = (preset: Preset) => (preset === 'netxp' ? NETXP_COLUMNS : {});

export type ImportRow = Partial<Record<Target, string>>;
const CHECKED = 'ausgewaehlt';
/** A Netxp checkbox or text cell that says nothing: empty or „nicht gewählt“. */
const unset = (v: string) => !v.trim() || norm(v) === 'nichtgewaehlt';

/**
 * Netxp rules for one row (B-spec netxp-import): `raw` reads a fixed Netxp column by name ('' when the file has none).
 * Returns the row as it is imported, plus errors and notes for the dry run. Pure, so dry run and import see the same.
 */
export function netxpRules(read: (name: string) => string | undefined, row: ImportRow, ctx: { today: string; duplicateNumbers: Set<string> }) {
  const raw = (n: string) => read(n) ?? '';
  const out: ImportRow = { ...row };
  const errors: string[] = [];
  const notes: string[] = [];
  const statusText = raw('Status').trim();
  const status = norm(statusText);
  const exit = row.exitDate ? parseDate(row.exitDate) : null;
  if ((status === 'ausgetreten' || status === 'verstorben') && !row.exitDate) errors.push(`Status „${statusText}“, aber kein Austrittsdatum.`);
  const reasons: string[] = [];
  const exclusion = raw('Ausschluss');
  if (!unset(exclusion)) reasons.push(norm(exclusion) === CHECKED ? 'Ausschluss' : parseDate(exclusion) ? `Ausschluss am ${exclusion.trim()}` : `Ausschluss: ${exclusion.trim()}`);
  if (status === 'verstorben') reasons.push('verstorben');
  if (reasons.length && !row.exitReason) out.exitReason = reasons.join(', ');
  if (status === 'ehrenmitglied') out.groups = [row.groups, 'Ehrenmitglieder'].filter(Boolean).join(', ');
  else if (status && !['aktiv', 'ausgetreten', 'verstorben'].includes(status)) notes.push(`Netxp-Status „${statusText}“ wird nicht übernommen.`);
  // Netxp mostly keeps the day the notice came in as exit date; a club with notice to the year's end means 31.12.
  const notice = row.noticeDate ? parseDate(row.noticeDate) : null;
  if (notice && exit && !exit.endsWith('-12-31') && status !== 'verstorben' && !reasons.length) notes.push(`Austrittsdatum ${row.exitDate} ist kein Jahresende. Ist es der Eingang der Kündigung? Bei Kündigung zum Jahresende wäre es der 31.12.${exit.slice(0, 4)}.`);
  if (row.departments) {
    const kept = row.departments.split(/[,;|\n]/).map((x) => x.trim()).filter((x) => x && norm(x) !== 'gesamtmitglieder');
    if (kept.length) out.departments = kept.join(', ');
    else delete out.departments;
  }
  // The mandate comes from the payer columns: only the payer's own row has one, and only when Netxp allows the debit.
  const dropMandate = () => { delete out.iban; delete out.bic; delete out.accountHolder; delete out.mandateReference; delete out.mandateDate; };
  const id = raw('ID').trim();
  const payer = raw('Zahler ID').trim();
  const hasMandate = !!(row.iban || row.mandateReference || row.mandateDate);
  if (payer && !id) {
    // Without the member's own ID a family member's row could take the payer's mandate.
    dropMandate();
    if (hasMandate) notes.push('Netxp-ID fehlt: Das Mandat wird nicht übernommen, sonst könnte es beim falschen Mitglied landen.');
  } else if (payer && payer !== id) {
    dropMandate();
    const nr = raw('Zahler Mitgliedsnummer').trim();
    notes.push(`Zahlt über ${raw('Zahler Name').trim() || 'ein anderes Mitglied'}${nr ? ` (Nr. ${nr})` : ''}: kein eigenes Mandat. Leg dafür einen Haushalt an.`);
  } else if (hasMandate && read('Zahler SEPA erlaubt') === undefined) {
    dropMandate();
    notes.push('Die Datei hat keine Spalte „Zahler SEPA erlaubt“: Das Mandat wird nicht übernommen. Exportiere die Liste mit allen Spalten.');
  } else if (hasMandate && norm(raw('Zahler SEPA erlaubt')) !== CHECKED) {
    dropMandate();
    notes.push('„Zahler SEPA erlaubt“ ist nicht gesetzt: Das Mandat wird nicht übernommen.');
  } else if (out.iban && !out.mandateReference) {
    // A new reference would be unknown to the bank, yet the mandate would run as recurring.
    dropMandate();
    notes.push('Mandatsreferenz fehlt (Spalte „Zahler ID“): Das Mandat wird nicht übernommen.');
  }
  if (out.paymentMethod && paymentMethodOf(out.paymentMethod) === 'direct_debit' && !(out.iban && out.mandateDate)) {
    delete out.paymentMethod;
    notes.push('Zahlart Lastschrift, aber kein Mandat übernommen: Die Zahlungsart bleibt offen.');
  }
  // Netxp gives the numbers of members who left to new ones: the member still in the club keeps it.
  if (out.membershipNumber && ctx.duplicateNumbers.has(out.membershipNumber) && exit && exit < ctx.today) {
    out.note = [row.note, `Netxp-Nr. ${out.membershipNumber}`].filter(Boolean).join('\n\n');
    notes.push(`Nr. ${out.membershipNumber} ist in Netxp neu vergeben: Das ausgetretene Mitglied bekommt eine neue Nummer, die alte steht in der Notiz.`);
    delete out.membershipNumber;
  }
  return { row: out, errors, notes };
}

/** Netxp fee types in a member list: a column „X“ (start) with „X_Austrittsdatum“ (end) and „Betrag: X“ (amount). */
export function feeColumns(headers: string[]) {
  const set = new Set(headers);
  return headers.filter((h) => set.has(`${h}_Austrittsdatum`) && set.has(`Betrag: ${h}`)).map((name) => ({ name, start: name, end: `${name}_Austrittsdatum`, amount: `Betrag: ${name}` }));
}

// Group names Campai writes in a row above the column names of its XLSX export (merged cells), English and German UI.
const GROUP_ROW = new Set(['common', 'allgemein', 'person', 'organization', 'organisation', 'membership', 'mitgliedschaft', 'member', 'mitglied', 'departments', 'abteilungen', 'groups', 'gruppen', 'communication', 'kommunikation', 'alternativecommunication', 'address', 'adresse', 'anschrift', 'debtor', 'debitor', 'customfields', 'eigenefelder', 'contracts', 'vertraege', 'subscriptions', 'abos', 'contacttypes', 'kontaktarten', 'contactnumbers', 'kontaktnummern', 'tags', 'sepadirectdebitmandate', 'sepamandat', 'mandate', 'mandat', 'certificates', 'zertifikate', 'proofs', 'nachweise']);

/**
 * The header of a table: one row, or Campai's two rows (group names above column names, merged cells left empty),
 * merged into "Group · Column". Returns the headers and the index of the first data row.
 */
export function tableHeader(rows: string[][]): { headers: string[]; first: number } {
  const [top, second] = rows;
  if (!top) return { headers: [], first: 1 };
  const groupRow = !!second && top.some((c) => c.trim()) && top.every((c) => !c.trim() || GROUP_ROW.has(norm(c))) && second.filter((c) => c.trim()).length >= top.filter((c) => c.trim()).length;
  if (!groupRow) return { headers: uniqueHeaders(top), first: 1 };
  let group = '';
  return { headers: uniqueHeaders(second!.map((c, i) => { if (top[i]?.trim()) group = top[i]!.trim(); return group && c.trim() ? `${group} · ${c.trim()}` : c; })), first: 2 };
}

const words = (v: string) => v.split(/[,;|\n]/).map((x) => norm(x)).filter(Boolean);
const CONTACT_TYPES: Record<string, 'member' | 'address' | 'customer' | 'sponsor' | 'contributor' | 'employee' | 'supplier'> = { member: 'member', members: 'member', mitglied: 'member', mitglieder: 'member', address: 'address', adresse: 'address', kontakt: 'address', contact: 'address', customer: 'customer', kunde: 'customer', kunden: 'customer', kundin: 'customer', sponsor: 'sponsor', sponsoren: 'sponsor', foerderer: 'sponsor', contributor: 'contributor', unterstuetzer: 'contributor', spender: 'contributor', employee: 'employee', mitarbeiter: 'employee', mitarbeitende: 'employee', supplier: 'supplier', lieferant: 'supplier', lieferanten: 'supplier' };
/** "Member, Sponsor" → member (OpenVerein keeps one type; member wins); unknown words → null. */
export function contactTypeOf(v: string) {
  const types = words(v).map((w) => CONTACT_TYPES[w]);
  if (types.some((t) => !t)) return null;
  return types.includes('member') ? 'member' : (types[0] ?? null);
}
const PAYMENT: Record<string, 'none' | 'direct_debit' | 'transfer' | 'cash'> = { sepadirectdebit: 'direct_debit', directdebit: 'direct_debit', sepa: 'direct_debit', lastschrift: 'direct_debit', sepalastschrift: 'direct_debit', einzug: 'direct_debit', transfer: 'transfer', banktransfer: 'transfer', ueberweisung: 'transfer', rechnung: 'transfer', invoice: 'transfer', cash: 'cash', bar: 'cash', barzahlung: 'cash', none: 'none', keine: 'none' };
export const paymentMethodOf = (v: string) => PAYMENT[norm(v)] ?? null;
const GENDER: Record<string, 'female' | 'male' | 'diverse'> = { female: 'female', weiblich: 'female', w: 'female', f: 'female', frau: 'female', male: 'male', maennlich: 'male', m: 'male', herr: 'male', diverse: 'diverse', divers: 'diverse', d: 'diverse', x: 'diverse', other: 'diverse' };
export const genderOf = (v: string) => GENDER[norm(v)] ?? null;
const YES = new Set(['ja', 'yes', 'true', 'wahr', '1', 'x']);
const NO = new Set(['nein', 'no', 'false', 'falsch', '0']);
/** A cell as value for a custom field of the given type; undefined when it cannot be read. */
export function customCell(type: string, v: string): unknown {
  if (type === 'checkbox') return YES.has(norm(v)) ? true : NO.has(norm(v)) ? false : undefined;
  if (type === 'number') { const n = Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v); return v.trim() && Number.isFinite(n) ? n : undefined; }
  if (type === 'date') return parseDate(v) ?? undefined;
  if (type === 'multiselect') return v.split(/[,;|\n]/).map((x) => x.trim()).filter(Boolean);
  return v;
}
/** "12,50 €", "1.234,5", "12.5" → cents; null when not an amount (negative amounts allowed). */
export function parseCents(v: string): number | null {
  const s = v.trim().replace(/\s|€|EUR/g, '');
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  const n = body.includes(',') ? body.replace(/\./g, '').replace(',', '.') : body;
  if (!/^\d+(\.\d{1,2})?$/.test(n)) return null;
  return (neg ? -1 : 1) * Math.round(Number(n) * 100);
}

/** Header names made unique ("Telefon", "Telefon (2)"), so two columns never overwrite each other. */
export function uniqueHeaders(headers: string[]) {
  const seen = new Map<string, number>();
  return headers.map((h) => {
    const name = h.trim() || 'Spalte';
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n === 1 ? name : `${name} (${n})`;
  });
}

const COUNTRIES: Record<string, string> = { deutschland: 'DE', germany: 'DE', oesterreich: 'AT', austria: 'AT', schweiz: 'CH', switzerland: 'CH', niederlande: 'NL', frankreich: 'FR', polen: 'PL', italien: 'IT', luxemburg: 'LU', belgien: 'BE', daenemark: 'DK' };
/** "Österreich", "AT", "at" → "AT"; unknown → null. */
export function countryCode(v: string) {
  const s = v.trim();
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return COUNTRIES[norm(s)] ?? null;
}

/** Parses CSV text (RFC 4180 quoting) with the separator the header line uses most outside quotes: ; , or tab. */
export function parseCsvLines(text: string): { cells: string[]; line: number }[] {
  const clean = text.replace(/^\uFEFF/, '');
  const header = clean.slice(0, clean.search(/\r?\n|$/)).replace(/"[^"]*"/g, '');
  const sep = [';', ',', '\t'].sort((a, b) => header.split(b).length - header.split(a).length)[0]!;
  const rows: { cells: string[]; line: number }[] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]!;
    if (c === '\n') line++;
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') { i++; line++; }
      else if (c === '\r') line++;
      row.push(field);
      if (row.some((f) => f.trim() !== '')) rows.push({ cells: row, line: start });
      row = [];
      field = '';
      start = line;
    } else field += c;
  }
  if (quoted) throw new Error(`In Zeile ${start} fehlt ein schließendes Anführungszeichen.`);
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push({ cells: row, line: start });
  return rows;
}

export const parseCsv = (text: string) => parseCsvLines(text).map((r) => r.cells);

/** "03.02.1990", "3.2.1990", "1990-02-03" → "1990-02-03"; anything else → null. */
export function parseDate(v: string): string | null {
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let iso = m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (m) iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}
