import { z } from 'zod';

type Unwrapped<T> = T extends z.ZodDefault<infer I> ? Unwrapped<I> : T extends z.ZodPrefault<infer I> ? Unwrapped<I> : T;

/**
 * The body schema of a PATCH: every field optional, and no defaults. `schema.partial()` is not enough, because Zod 4
 * still fills a field's `.default(…)` when the field is missing; a handler that writes every defined field would then
 * reset what the client never sent (a renamed role lost its hidden fields, a renamed custom field stopped being
 * sensitive, a renamed bank account lost its opening balance).
 */
export function patchOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const shape = Object.fromEntries(Object.entries(schema.shape).map(([key, field]) => [key, unwrap(field as z.ZodType).optional()]));
  return z.object(shape) as unknown as z.ZodObject<{ [K in keyof S]: z.ZodOptional<Unwrapped<S[K]>> }>;
}

function unwrap(field: z.ZodType): z.ZodType {
  if (field instanceof z.ZodDefault || field instanceof z.ZodPrefault) return unwrap(field.unwrap() as z.ZodType);
  return field;
}
