FROM node:24.20.0-bookworm-slim
WORKDIR /app
COPY --chmod=0644 package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund

COPY --chmod=0644 staff.mjs report.mjs bot.mjs demo.mjs ./
# Only the SQLite data lives on the volume. Each build binds its own code.
RUN node node_modules/.bin/primitive-first-worker --init --from './staff.mjs#simulate' \
    && chmod -R a+rX first-job \
    && install -d -o node -g node -m 700 data/private \
    && install -o node -g node -m 600 /dev/null data/private/requests.sqlite \
    && ln -s ../data/private/requests.sqlite first-job/requests.sqlite
USER node
RUN node first-job/worker.mjs work-next
