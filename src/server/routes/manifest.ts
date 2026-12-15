import type { FastifyPluginAsync } from 'fastify';
import { BRAND } from '../../shared/brand.ts';

/**
 * The web app manifest (lane W2, design.md of haccp-wave-2, §5), outside /api. Name, colours, start URL and the brand
 * icon (an SVG with sizes "any" is enough for Chrome and Safari to install).
 */
export const manifestRoutes: FastifyPluginAsync = async (app) => {
  app.get('/manifest.webmanifest', { schema: { hide: true } }, async (_req, reply) =>
    reply.type('application/manifest+json; charset=utf-8').send({
      id: '/',
      name: BRAND.name,
      description: BRAND.tagline,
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
