import type { ConceptStep } from '../../shared/haccp/concept.ts';
import type { TemplateDefinition } from '../../shared/haccp/fields.ts';
import type { BusinessType, EquipmentKind, TemplateCategory } from '../../shared/haccp/labels.ts';
import type { Schedule } from '../../shared/haccp/schedule.ts';

export type { BusinessType, EquipmentKind, TemplateCategory };

/** One template of a pack (design.md §7). Every limit and the template itself carry a basis and an https source. */
export interface PackTemplate {
  /** Stable across pack versions; a reinstall matches on it. */
  key: string;
  name: string;
  category: TemplateCategory;
  scope: 'organization' | 'equipment';
  /** The wizard assigns equipment of these kinds. */
  equipmentKinds?: EquipmentKind[];
  schedule: Schedule;
  retentionYears: number;
  definition: TemplateDefinition;
}

export interface Pack {
  /** A business type, or a technical key for packs that are not offered in the wizard (the test pack). */
  key: BusinessType | 'test' | 'common';
  /** e.g. "2026.12.1" */
  version: string;
  label: string;
  description: string;
  equipmentSuggestions: { kind: EquipmentKind; name: string; limitProfileKey?: string }[];
  templates: PackTemplate[];
  conceptStarter: (Omit<ConceptStep, 'templateId'> & { templateKey?: string })[];
  /** Links only, e.g. the EU register of hygiene guides; never their content. */
  furtherReading: { title: string; url: string }[];
}
