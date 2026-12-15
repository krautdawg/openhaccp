import type { FastifyPluginAsync } from 'fastify';
import { APP_BASE } from '../../shared/appBase.ts';
import { BRAND } from '../../shared/brand.ts';

/**
 * The web app manifest (lane W2, design.md of haccp-wave-2, §5), at /app/manifest.webmanifest (decision D13). Name, colours, start URL and the brand
 * icon (an SVG with sizes "any" is enough for Chrome and Safari to install).
 */
export const manifestRoutes: FastifyPluginAsync = async (app) => {
  app.get(`${APP_BASE}/manifest.webmanifest`, { schema: { hide: true } }, async (_req, reply) =>
    reply.type('application/manifest+json; charset=utf-8').send({
      id: `${APP_BASE}/`,
      name: BRAND.name,
      description: BRAND.tagline,
      short_name: BRAND.shortName,
      start_url: `${APP_BASE}/`,
      scope: `${APP_BASE}/`,
      display: 'standalone',
      theme_color: BRAND.themeColor,
      background_color: '#ffffff',
      lang: 'de',
      icons: [{ src: BRAND.logo, sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
    }),
  );
};
