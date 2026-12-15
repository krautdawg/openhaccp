import { z } from 'zod';
import { entry } from './checks.ts';

/** Supplier list for goods-in (Art. 18 VO (EG) 178/2002; lane L4). First version by L0. */

export const supplierListQuery = z.object({ archived: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), q: z.string().trim().max(100).optional() });

export const supplier = z.object({
  id: z.uuid(),
  name: z.string(),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  contactName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  products: z.string().nullable(),
  approvalNumber: z.string().nullable(),
  note: z.string().nullable(),
  archivedAt: z.string().nullable(),
  version: z.string(),
  updatedAt: z.string(),
});
export type Supplier = z.infer<typeof supplier>;
export const supplierList = z.array(supplier);
export const supplierCreate = z.object({
  name: z.string().trim().min(1).max(200),
  street: z.string().trim().max(200).nullish(),
  postalCode: z.string().trim().max(20).nullish(),
  city: z.string().trim().max(100).nullish(),
  contactName: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(60).nullish(),
  email: z.string().trim().max(200).nullish(),
  products: z.string().trim().max(1000).nullish(),
  approvalNumber: z.string().trim().max(60).nullish(),
  note: z.string().trim().max(1000).nullish(),
});
export const supplierPatch = supplierCreate.partial();
/** The supplier with its last 50 goods-in entries. */
export const supplierDetail = z.object({ supplier, entries: z.array(entry) });
