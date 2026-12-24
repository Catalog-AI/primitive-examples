FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

# Install the same package on the API and worker sides. Check it before use.
RUN mkdir -m 0700 /tmp/invoice-install \
  && cd /tmp/invoice-install \
  && npm pack --ignore-scripts --registry=https://registry.npmjs.org/ @primitivesystemsdev/first-worker@0.12.0 \
  && echo '3d704daf60a8ae8d94569e1191bb515ae90b522824df42501e546b65a2529e98  primitivesystemsdev-first-worker-0.12.0.tgz' | sha256sum -c - \
  && npm install -g --offline --ignore-scripts --no-audit --no-fund ./primitivesystemsdev-first-worker-0.12.0.tgz \
  && rm ./primitivesystemsdev-first-worker-0.12.0.tgz \
  && install -d -o node -g node -m 0700 /app

USER node
WORKDIR /app
RUN primitive-first-worker --init --example --separate-state

# Prepare a new queue on its own volume, never in the image.
WORKDIR /app/invoice-worker
