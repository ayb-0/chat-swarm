FROM node:22-slim
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci

COPY packages packages
COPY apps apps
RUN npm run build

ENV NODE_ENV=production
# Not root: the server only reads its own files, everything it saves goes to Postgres.
USER node
EXPOSE 3000
CMD ["node", "--enable-source-maps", "apps/server/dist/index.js"]
