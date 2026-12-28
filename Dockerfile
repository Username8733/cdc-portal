FROM node:24-bookworm@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit && openssl version && install -d -o node -g node -m 0700 /app/state
COPY intake.js i18n.js en.json preferences.js sdm.js server.js store.js mail.js connector.js features.js set-demo.mjs keys.mjs ./
COPY views views
COPY public public
COPY seed seed
COPY test/app.test.js test/app.test.js
USER node
ENV BIND=0.0.0.0 PORT=8443
CMD ["node","server.js"]
