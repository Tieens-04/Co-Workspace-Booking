# Multi-stage Dockerfile for Co-Space Server
FROM node:24.22.1-alpine AS builder

WORKDIR /app

# Copy root workspace and server manifests
COPY package*.json ./
COPY .npmrc ./
COPY apps/server/package*.json ./apps/server/
COPY apps/client/package*.json ./apps/client/

# Install dependencies
RUN npm install --global npm@11.11.0 \
  && test "$(node --version)" = "v24.22.1" \
  && test "$(npm --version)" = "11.11.0" \
  && npm ci

# Copy Prisma schema and server source
COPY apps/server/prisma ./apps/server/prisma
RUN npm run db:generate --workspace=@cospace/server

COPY apps/server/tsconfig*.json ./apps/server/
COPY apps/server/src ./apps/server/src

# Compile TypeScript
RUN npm run build --workspace=@cospace/server

# Replace full workspace node_modules with @cospace/server production-only dependencies
# (workspace npm prune retains root devDeps and @cospace/client runtime deps), then regenerate Prisma client.
RUN rm -rf node_modules \
  && npm ci --omit=dev --omit=peer --omit=optional --workspace=@cospace/server --include-workspace-root=false \
  && npm run db:generate --workspace=@cospace/server

# Runner stage
FROM node:24.22.1-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5000

# Install curl for healthcheck
RUN apk add --no-cache curl
RUN npm install --global npm@11.11.0 \
  && test "$(node --version)" = "v24.22.1" \
  && test "$(npm --version)" = "11.11.0"

# Copy installed production dependencies and built assets
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/.npmrc ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/server/package*.json ./apps/server/
# The locked Prisma CLI and client are hoisted into /app/node_modules above.
COPY --from=builder /app/apps/server/prisma ./apps/server/prisma
COPY --from=builder /app/apps/server/dist ./apps/server/dist

# URL-encode discrete DB_* credentials into DATABASE_URL before Prisma CLI, server, or exec scripts run.
ENV NODE_OPTIONS="--import=file:///app/apps/server/dist/config/register-database-url.js"

WORKDIR /app/apps/server

# Run as non-root user
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:5000/api/v1/health || exit 1

CMD ["node", "dist/server.js"]
