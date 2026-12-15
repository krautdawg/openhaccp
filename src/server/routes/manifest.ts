import type { FastifyPluginAsync } from 'fastify';
import { BRAND } from '../../shared/brand.ts';

/**
 * The web app manifest (lane W2, design.md of haccp-wave-2, §5), outside /api. First version by W0: name, colours,
 * start URL and the brand icon, so the shell can link it from the start.
 */
export const manifestRoutes: FastifyPluginAsync = async (app) => {
  app.get('/manifest.webmanifest', { schema: { hide: true } }, async (_req, reply) =>
    reply.type('application/manifest+json; charset=utf-8').send({
      name: BRAND.name,
      short_name: BRAND.shortName,
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: BRAND.themeColor,
      background_color: '#ffffff',
      lang: 'de',
      icons: [{ src: BRAND.logo, sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
    }),
  );
};
