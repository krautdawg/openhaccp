import type { Db } from '../db.ts';

/**
 * Photos and signatures of checks, the only files an entry may point to or open. Signatures of staff records share the
 * purpose but belong to a person; documents and exports have another one.
 */
export const checkPhotos = (db: Db, org: string) =>
  db.selectFrom('file').where('file.organization_id', '=', org).where('file.purpose', '=', 'signature').where('file.person_id', 'is', null);
