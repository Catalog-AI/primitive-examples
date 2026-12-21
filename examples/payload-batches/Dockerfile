FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /lab
COPY --chown=node:node package*.json ./
RUN npm ci --ignore-scripts --min-release-age=7 --no-audit --no-fund
COPY --chown=node:node run.mjs payload.config.js ./
USER node
CMD ["timeout", "-k", "3", "115", "node", "run.mjs"]
