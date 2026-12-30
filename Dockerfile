# Japa: production image (SvelteKit adapter-node + SQLite). Built and run by compose.yaml; see docs/HOSTING.md.

# Pinned by digest (INFRA-6): every rebuild starts from exactly these bytes. Refresh monthly, see docs/HOSTING.md
# "Updating the pinned images".
ARG NODE_IMAGE=node:22.23.3-bookworm-slim@sha256:c3de60bf2f9dd0ac6370e6117950ff62d6e339527e7472301c9c78a017978392

FROM ${NODE_IMAGE} AS build
WORKDIR /app
# better-sqlite3 and @node-rs/argon2 ship prebuilt binaries; the compilers are the fallback when none fits
RUN apt-get update \
	&& apt-get install -y --no-install-recommends python3 make g++ \
	&& rm -rf /var/lib/apt/lists/* \
	&& npm install -g pnpm@12.9.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
# the context includes REVISION when the deploy wrote it: vite.config.ts names the build after that
# commit, so /_app/version.json says which commit is live (GAP6-3)
COPY . .
RUN pnpm build && pnpm prune --prod

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production \
	HOST=0.0.0.0 \
	PORT=3000 \
	DATABASE_URL=/app/data/japa.db
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
# saves and the generated push keys live in /app/data (compose mounts ./data there).
# No setuid/setgid programs (su, mount, passwd...): nothing in the container can become root (INFRA-11/HOST-6;
# compose's no-new-privileges blocks them too).
RUN mkdir -p /app/data && chown node:node /app/data \
	&& { find / -xdev -perm /6000 -type f -exec chmod a-s {} + 2>/dev/null || true; }
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:3000/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "build"]
