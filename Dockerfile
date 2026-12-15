# One image: API + built web app. Node 24 runs the TypeScript sources directly (type stripping).
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# The exact source of the built commit for GET /source (AGPL-3.0 section 13). Needs .git in the build context;
# without it (a build from a tarball) the image simply has no archive and /source answers 404.
FROM alpine:3 AS source
RUN apk add --no-cache git
WORKDIR /repo
COPY . .
RUN mkdir -p /out && if [ -d .git ]; then \
      git -c safe.directory='*' archive --format=tar.gz -o /out/source.tar.gz HEAD && \
      git -c safe.directory='*' rev-parse HEAD > /out/GIT_SHA; \
    fi

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3400 FILES_DIR=/data/files
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
# All of src: server, shared, the landing page at / (decision D14) and a fork's src/cloud, if there is one.
COPY src ./src
COPY --from=source /out ./source
RUN mkdir -p /data/files && chown -R node:node /data
VOLUME /data
USER node
EXPOSE 3400
# For Coolify and docker: GET /api/v1/health answers 200 once the database is reachable.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# The server applies pending migrations before it listens (src/server/index.ts), so a deploy needs no extra step.
CMD ["node", "src/server/index.ts"]
