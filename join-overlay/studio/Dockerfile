FROM node:22-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY src/ ./src/

RUN mkdir -p /data/creator-media && chown -R node:node /app /data/creator-media

USER node

ENV NODE_ENV=production
ENV PORT=3032
ENV MEDIA_DIR=/data/creator-media

EXPOSE 3032

CMD ["node", "src/server.mjs"]
