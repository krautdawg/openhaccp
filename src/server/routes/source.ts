import { createReadStream, existsSync } from 'node:fs';
import type { FastifyPluginAsync } from 'fastify';
import { config } from '../config.ts';
import { Problem } from '../http/problem.ts';
import { BRAND } from '../../shared/brand.ts';

/** Whether this installation carries the source archive of its own version (built images do). */
export const hasSourceArchive = () => existsSync(config.sourceArchive);

/**
 * GET /source: the exact source of the running version as tar.gz, without sign-in (AGPL-3.0 section 13). The Dockerfile
 * writes the archive with `git archive` of the built commit; without it (development) the answer is a 404 problem.
 */
export const sourceRoutes: FastifyPluginAsync = async (app) => {
  app.get('/source', { schema: { hide: true } }, async (_req, reply) => {
    if (!hasSourceArchive()) throw new Problem(404, 'no-source-archive', 'Diese Installation hat kein Quellarchiv.', `Das Archiv entsteht beim Bau des Docker-Images. Den Quellcode gibt es unter ${BRAND.sourceUrl}.`);
    const sha = config.gitSha.slice(0, 12);
    if (sha) reply.header('x-git-sha', config.gitSha);
    return reply
      .type('application/gzip')
      .header('content-disposition', `attachment; filename="${BRAND.name.toLowerCase()}-${sha || 'source'}.tar.gz"`)
      .header('cache-control', 'no-cache')
      .send(createReadStream(config.sourceArchive));
  });
};
