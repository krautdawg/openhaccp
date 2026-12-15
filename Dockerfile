# One image: API + built web app. Node 24 runs the TypeScript sources directly (type stripping).
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3400 FILES_DIR=/data/files
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
COPY src/server ./src/server
COPY src/shared ./src/shared
# The landing page at / (decision D14): de.html, en.html and its images; its stylesheet is in dist.
COPY src/landing ./src/landing
RUN mkdir -p /data/files && chown -R node:node /data
VOLUME /data
USER node
EXPOSE 3400
# For Coolify and docker: GET /api/v1/health answers 200 once the database is reachable.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# The server applies pending migrations before it listens (src/server/index.ts), so a deploy needs no extra step.
CMD ["node", "src/server/index.ts"]
