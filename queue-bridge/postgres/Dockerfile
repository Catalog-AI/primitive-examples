FROM node:24.20.0-bookworm-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e
WORKDIR /lab
COPY --chown=node:node postgres/package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY --chown=node:node schema.sql ./
COPY --chown=node:node jobs/allocation.mjs ./jobs/
COPY --chown=node:node sim/synthetic.mjs ./sim/
COPY --chown=node:node src/allocation.mjs src/operation.mjs src/executors.mjs src/thread-entry.mjs ./src/
COPY --chown=node:node src/stores/postgres.mjs ./src/stores/
COPY --chown=node:node postgres/*.mjs ./postgres/
USER node
CMD ["node", "postgres/compare.mjs"]
