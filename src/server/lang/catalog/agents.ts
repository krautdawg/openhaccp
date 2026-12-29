/**
 * Server texts of lane L2: MCP server, OAuth pages and problems of the agent routes (design.md of
 * suite-landing-mcp-english, §4). Same shape as core.ts. Every key is product-neutral except
 * `agents.mcp.productGuide`: the one text a product writes for its own agents.
 */
const de = {
  'agents.oauth.errorTitle': 'Verbindung nicht möglich',
  'agents.oauth.errorAgain': 'Starte die Verbindung bitte noch einmal in Deinem KI-Client.',
  'agents.mcp.guideTitle': 'Anleitung für Agenten',
  'agents.mcp.guide': `Du handelst im Namen genau einer Person: der, die Dich verbunden hat. Du siehst und darfst, was sie sieht und darf, nicht mehr.

- Frag zuerst \`getAuthMe\`: wer bin ich, welche Rechte, welche Organisation.
- Ändere nichts ohne ausdrückliche Zustimmung Deiner Person. Aktionen mit zweitem Faktor gehen nur im Browser.
- Fehler kommen als RFC 9457 (\`title\`, \`detail\`, bei Eingabefehlern \`errors\`). Bei 429 warte so viele Sekunden, wie \`retry-after\` sagt.
- Daten sind ISO 8601. Ändern (PATCH, neue Fassungen) braucht \`ifMatch\` mit der Version aus der letzten Antwort.
- Bei schreibenden POST-Aufrufen setz \`idempotencyKey\` und nimm bei einem erneuten Versuch denselben.
- Jeder Aufruf steht im Protokoll der Person unter Einstellungen → Agenten; sie kann Dich dort jederzeit trennen.`,
  'agents.mcp.productGuide': `## Kontrollen und Eigenkontrolle

- Heute fällig: \`getChecksToday\` (offene, erledigte, übersprungene und versäumte Kontrollen mit Grenzwerten).
- Formular einer Kontrolle: \`getChecksTemplatesId\` (Felder, Grenzwerte). Vorab prüfen ohne zu speichern: \`postChecksEvaluate\`.
- Kontrolle erfassen: \`postChecksEntries\` mit \`templateId\`, \`equipmentId\`, \`dueId\`, \`values\` und \`performedAt\` = jetzt. Erfasse nur Werte, die Deine Person gerade gemessen oder gesehen hat, nie geschätzte oder erfundene, und trag keine vergangenen Tage nach. Liegt ein Wert außerhalb der Grenze, antwortet die API 422 \`corrective-action-required\`: frag Deine Person, was sie sofort getan hat, und schick es als \`correctiveAction: { text }\` mit.
- Einträge sind unveränderlich. Ein Fehler wird mit \`postChecksEntriesIdCorrections\` und Begründung korrigiert; der alte Eintrag bleibt sichtbar.
- Abweichungen: \`getDeviations\` (offene zuerst), \`getDeviationsId\`.
- Protokoll eines Zeitraums: \`getRecordEntries\` (Filter von/bis), Lücken je Tag: \`getRecordCoverage\`.
- Fällige Nachweise im Team (IfSG-Belehrung, Hygieneschulung): \`getStaffDue\`.
- Hash-Kette nachrechnen: \`getRecordChainVerify\`.
- PDF für die Lebensmittelkontrolle: \`postExportsInspectionPdf\` mit \`from\` und \`to\` (höchstens 366 Tage).
- Einträge, die Du erfasst, tragen den Namen Deiner Person mit dem Zusatz „Agent: …“.

## Etiketten

- Werte suchen: \`getLabelsBls\` (BLS 4.0). Zutaten lesen: \`getLabelsIngredients\`, \`getLabelsIngredientsId\`. Zutaten mit ihren Allergenen legt nur eine Person im Browser an.
- Rezept rechnen ohne zu speichern: \`postLabelsRecipesCalculate\` mit \`finalWeightG\` (gewogenes Fertigprodukt) und \`items\` (Gramm). Frag Deine Person nach Mengen und Fertiggewicht, schätze sie nie. Speichern: \`postLabelsRecipes\`, neue Fassung: \`postLabelsRecipesIdVersions\` mit \`ifMatch\`.
- Etikett entwerfen: \`postLabelsLabels\`, dann \`patchLabelsLabelsId\`. Offene Punkte: \`getLabelsLabelsIdChecks\`; gib sie Deiner Person vollständig weiter.
- Freigeben, drucken und zurücknehmen kann nur eine Person im Browser. Nenn ein Etikett nie konform, geprüft oder korrekt.
- Grenzen: feste Füllmenge je Etikett, keine „veränderlichen Gewichtsanteile“, Etikett nur auf Deutsch, keine Angaben je Portion, kein Abtropfgewicht.`,
  'agents.mcp.searchTool': 'Findet Operationen der {product}-API, die dieses Token aufrufen darf (Stichwort oder Pfad, z. B. „checks“, „deviations“, „record“). Ohne Stichwort: alle.',
  'agents.mcp.searchQuery': 'Stichwort, leer für alle',
  'agents.mcp.describeTool': 'Zeigt Beschreibung und Eingabe-Schema einer Operation (Name aus search_operations).',
  'agents.mcp.callTool': 'Ruft eine Operation mit Deinen Rechten auf. Eingabe unter "input" wie in describe_operation: Pfad- und Query-Parameter als Felder, JSON-Body unter "body", "ifMatch" wo das Schema es zeigt. Ändere nichts ohne Zustimmung Deiner Person.',
  'agents.mcp.badParam': 'Ungültiger Wert für {name}.',
  'agents.mcp.pdfTooLarge': 'Das PDF ist größer als 5 MB. Bitte im Browser oder über die API öffnen.',
  'agents.mcp.binary': 'Die Antwort ist eine Datei ({type}, {bytes} Bytes). Bitte über die API herunterladen.',
  'agents.mcp.textTooLarge': 'Die Antwort ist größer als 1 MB. Bitte mit Filtern oder Seiten eingrenzen.',
  'agents.mcp.unknownTool': 'Unbekannte oder für dieses Token nicht erlaubte Operation: {name}',
  'agents.mcp.noToken': 'Der MCP-Zugang braucht ein Token.',
  'agents.mcp.noTokenDetail': 'Verbinde Deinen KI-Client mit dieser Adresse und melde Dich an, oder schick Authorization: Bearer ov_pat_… (erstellt unter Einstellungen → Agenten).',
  'problem.invalid-token.title': 'Das Token ist ungültig, abgelaufen oder widerrufen.',
  'problem.mcp-only-token.title': 'Dieses Token gilt nur für den MCP-Zugang (/mcp).',
  'problem.token-rate-limited.title': 'Zu viele Anfragen mit diesem Token.',
  'problem.read-only-token.title': 'Dieses Token darf nur lesen.',
  'problem.token-module-limited.title': 'Dieses Token ist auf bestimmte Bereiche beschränkt.',
  'problem.too-many-tokens.title': 'Höchstens 10 aktive Tokens.',
  'problem.too-many-tokens.detail': 'Widerrufe zuerst ein altes.',
  'problem.station-no-agents.title': 'Ein Stationsgerät verbindet keine Agenten.',
  'problem.station-no-agents.detail': 'Melde Dich mit Deinem eigenen Zugang an.',
  'problem.oauth-host.title': 'Diese Anfrage gehört zu einer anderen Organisation.',
  'problem.oauth-request.title': 'Die Anfrage des KI-Clients ist ungültig.',
  'problem.oauth-access.title': 'Der Client hat nur Lesen angefragt.',
} as const;

const en: Record<keyof typeof de, string> = {
  'agents.oauth.errorTitle': 'Connection not possible',
  'agents.oauth.errorAgain': 'Please start the connection again in your AI client.',
  'agents.mcp.guideTitle': 'Guide for agents',
  'agents.mcp.guide': `You act on behalf of exactly one person: the one who connected you. You see and may do what they see and may do, nothing more.

- Ask \`getAuthMe\` first: who am I, which rights, which organisation.
- Change nothing without your person's explicit consent. Actions that need a second factor stay in the browser.
- Errors come as RFC 9457 (\`title\`, \`detail\`, \`errors\` for invalid input). On 429 wait as many seconds as \`retry-after\` says.
- Dates are ISO 8601. Changing (PATCH, new versions) needs \`ifMatch\` with the version from the last answer.
- On writing POST calls set \`idempotencyKey\` and reuse the same one on a retry.
- Every call is listed in your person's log under Settings → Agents; they can disconnect you there at any time.`,
  'agents.mcp.productGuide': `## Checks and food safety self-checks

- Due today: \`getChecksToday\` (open, done, skipped and missed checks with their limits).
- Form of a check: \`getChecksTemplatesId\` (fields, limits). Try values without saving: \`postChecksEvaluate\`.
- Record a check: \`postChecksEntries\` with \`templateId\`, \`equipmentId\`, \`dueId\`, \`values\` and \`performedAt\` = now. Record only values your person has just measured or seen, never estimated or invented ones, and do not fill in past days. If a value is outside its limit the API answers 422 \`corrective-action-required\`: ask your person what they did straight away and send it as \`correctiveAction: { text }\`.
- Entries cannot be changed. A mistake is corrected with \`postChecksEntriesIdCorrections\` and a reason; the old entry stays visible.
- Deviations: \`getDeviations\` (open first), \`getDeviationsId\`.
- Record of a period: \`getRecordEntries\` (from/to filters); gaps per day: \`getRecordCoverage\`.
- Staff records that are due (IfSG instruction, hygiene training): \`getStaffDue\`.
- Verify the hash chain: \`getRecordChainVerify\`.
- PDF for the food inspector: \`postExportsInspectionPdf\` with \`from\` and \`to\` (at most 366 days).
- Entries you record carry your person's name with the note "Agent: …".

## Food labels

- Search values: \`getLabelsBls\` (BLS 4.0). Read ingredients: \`getLabelsIngredients\`, \`getLabelsIngredientsId\`. Only a person can add ingredients with their allergens, in the browser.
- Calculate a recipe without saving: \`postLabelsRecipesCalculate\` with \`finalWeightG\` (the weighed final product) and \`items\` (grams). Ask your person for amounts and final weight, never estimate them. Save: \`postLabelsRecipes\`; new version: \`postLabelsRecipesIdVersions\` with \`ifMatch\`.
- Draft a label: \`postLabelsLabels\`, then \`patchLabelsLabelsId\`. Open points: \`getLabelsLabelsIdChecks\`; pass all of them on to your person.
- Only a person can release, print and withdraw, in the browser. Never call a label compliant, checked or correct.
- Limits: one fixed net quantity per label, no "varying proportions by weight", the label is German only, no values per portion, no drained weight.`,
  'agents.mcp.searchTool': 'Finds operations of the {product} API that this token may call (keyword or path, e.g. "checks", "deviations", "record"). Without a keyword: all of them.',
  'agents.mcp.searchQuery': 'Keyword, empty for all',
  'agents.mcp.describeTool': 'Shows the description and input schema of an operation (name from search_operations).',
  'agents.mcp.callTool': 'Calls an operation with your rights. Input under "input" as in describe_operation: path and query parameters as fields, JSON body under "body", "ifMatch" where the schema shows it. Change nothing without your person\'s consent.',
  'agents.mcp.badParam': 'Invalid value for {name}.',
  'agents.mcp.pdfTooLarge': 'The PDF is larger than 5 MB. Please open it in the browser or through the API.',
  'agents.mcp.binary': 'The answer is a file ({type}, {bytes} bytes). Please download it through the API.',
  'agents.mcp.textTooLarge': 'The answer is larger than 1 MB. Please narrow it down with filters or pages.',
  'agents.mcp.unknownTool': 'Unknown operation, or not allowed for this token: {name}',
  'agents.mcp.noToken': 'The MCP access needs a token.',
  'agents.mcp.noTokenDetail': 'Connect your AI client to this address and sign in, or send Authorization: Bearer ov_pat_… (created under Settings → Agents).',
  'problem.invalid-token.title': 'The token is invalid, expired or revoked.',
  'problem.mcp-only-token.title': 'This token is valid only for the MCP access (/mcp).',
  'problem.token-rate-limited.title': 'Too many requests with this token.',
  'problem.read-only-token.title': 'This token may only read.',
  'problem.token-module-limited.title': 'This token is limited to certain areas.',
  'problem.too-many-tokens.title': 'At most 10 active tokens.',
  'problem.too-many-tokens.detail': 'Revoke an old one first.',
  'problem.station-no-agents.title': 'A station device does not connect agents.',
  'problem.station-no-agents.detail': 'Sign in with your own account.',
  'problem.oauth-host.title': 'This request belongs to another organisation.',
  'problem.oauth-request.title': 'The AI client\'s request is invalid.',
  'problem.oauth-access.title': 'The client asked to read only.',
};

export const agents = { de, en };
