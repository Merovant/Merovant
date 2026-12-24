# Merovant · build from the project root: docker build -f deploy/Dockerfile -t merovant-app .
FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DB_FILE=/app/data/merovant.db
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && rm -rf /root/.npm && mkdir data && chown node:node data
COPY server.mjs markets.mjs candles.mjs ./
COPY server ./server
COPY public ./public
RUN node markets.mjs --snapshot && node candles.mjs --save-bars
USER node
EXPOSE 8787
CMD ["node","server.mjs"]
