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
EXPOSE 3000
CMD ["node", "--enable-source-maps", "apps/server/dist/index.js"]
