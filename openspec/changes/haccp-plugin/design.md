## Context

OpenHACCP's MCP server (`src/server/agents/mcp.ts`, `docs/agents.md`) derives one tool per API operation. Above 60 operations a token gets three meta tools instead (`search_operations`, `describe_operation`, `call_operation`); with the demo data an owner reaches about 200 operations and a staff account about 95, so in practice every skill runs through `call_operation`. The server sends its own guide at `initialize`. OpenVerein's plugin (`.claude-plugin/marketplace.json`, `plugins/openverein/`) is the model: a required `club_url` option without default, `.mcp.json` pointing at `${user_config.club_url}/mcp`, one skill with ground rules, a German README with a privacy section. VergabeMeister's plugin is the model for task skills (one job per skill, numbered steps naming the tools, rules at the end).

## Users and jobs

| Who | Job | Skill |
|---|---|---|
| Owner, head chef, cook | What is due, overdue, open this morning | `tagesstand` |
| Cook, owner | Say a measured value and have it recorded, with the corrective action when a limit is broken | `kontrolle-erfassen` |
| Owner, head chef | Get ready for the food inspector: gaps, open deviations and findings, staff instruction, chain, PDF | `kontrolle-vorbereiten` |
| Owner | Weekly numbers and what stands out | `wochenrueckblick` |
| New owner | Set up a kitchen from a trade pack: type, equipment, closed days, team | `betrieb-einrichten` |

## Tools per skill (checked against tools/list of a running demo instance)

- `openhaccp`: `getAuthMe`, the three meta tools; names `getChecksToday`, `postChecksEntries`, `postChecksEntriesIdCorrections` as examples.
- `tagesstand`: `getAuthMe`, `getOverviewCounts`, `getChecksToday`, `getDeviations`, `getSensorsAlarms`, `getFindings`, `getStaffDue` (owner roles only; skipped when `getOverviewCounts.staffDue` is null).
- `kontrolle-erfassen`: `getChecksToday`, `getChecksTemplatesId`, `postChecksEvaluate`, `postChecksEntries`, `postChecksEntriesIdCorrections`, `getDeviations`; `postChecksDueIdSkip`, `postChecksDueIdPostpone` only on explicit request.
- `kontrolle-vorbereiten`: `getRecordCoverage`, `getDeviations`, `getFindings`, `getStaffDue`, `getHaccpConcept`, `getRecordChainVerify`, `postExportsInspectionPdf`.
- `wochenrueckblick`: `getRecordCoverage`, `getRecordEntries`, `getDeviations`, `getSensorsAlarms`, `getRecordSeries`, `getStaffDue`.
- `betrieb-einrichten`: `getOnboarding`, `getPacks`, `getPacksKey`, `getPlanEquipment`, `getPlanTemplates`, `postPacksKeyInstall`, `postPlanClosedDays`, `postStaff`, `postStaffPersonIdRecords`, `postOnboardingComplete`; names `postPlanLimitProfilesKeyVersions` only to say the person changes limits herself.

A staff account lacks `getStaffDue`, `postExportsInspectionPdf` and every write of `betrieb-einrichten`; the skills say so instead of trying.

## Decisions

- **P1 Only stated or sensor values.** An agent records only what the connected person measured or saw just now. It never estimates, completes or invents a value, never marks a check done that nobody named, and never records for another person (the entry would carry the wrong name). "Bereich abschließen" (`postChecksAreasIdComplete`) is left out because it records every yes/no item of an area at once.
- **P2 No backfill.** `performedAt` is now; the server refuses agent measurements older than one hour (422 `agent-performed-now`). Missed stays missed; no skill suggests filling gaps.
- **P3 Corrective action from the person.** On a broken limit the skill asks "Was hast Du sofort gemacht?" and offers at most the template's own `correctiveActions`.
- **P4 No claims beyond the data.** No skill says a kitchen will pass, is complete or compliant. The chain result is worded "Kette rechnerisch stimmig" as on the landing page, with the note that it says nothing about whether values were measured correctly.
- **P5 Writes need a yes.** Setup and every write outside a dictated value are shown first and done after a clear yes; POSTs carry an `idempotencyKey`.
- **P6 Install and revoke.** Required option `instance_url` without default (the plugin never connects to an instance the user did not choose); OAuth through `/mcp`; revoking under Einstellungen → Agenten → Trennen, effective at the next call.
- **P7 Language.** Skill texts German with "Du", descriptions in English with German trigger words (as OpenVerein). README German with an English section.
- **P8 Check.** `claude plugin validate --strict` (plugin and marketplace) and a vitest that collects every backticked operation name from the skills and compares it with `tools/list` plus `search_operations` for an owner token.

## Version 2

- Evals per skill (`plugins/openhaccp/evals/`, prompt plus graders, mocked MCP answers): limit broken asks for the action; a vague value is asked back; no backfill; no "bestanden".
- Skills for staff records (enter an IfSG instruction from the certificate), deviation follow-up and closing, sensor alarms, the allergen sheet, the HACCP concept draft.
- English skill variants once English-speaking kitchens use the `.com` instance.
- Read-only default: propose "Nur lesen" for the review skills in the consent page text.
- MCP prompts or resources on the server for the same jobs, so claude.ai connectors get them without the plugin.
