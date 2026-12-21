FROM node:24.20.0-bookworm-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e
WORKDIR /lab
# A restrictive host umask can leave root-owned copies unreadable by node.
COPY --chmod=0444 package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && mkdir /data && chown node /data
COPY --chmod=0444 carrier.mjs lab.mjs operation.mjs receipts.mjs ./
USER node
