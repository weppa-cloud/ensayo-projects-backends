FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
ENV COREPACK_HOME=/opt/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build && mkdir -p /data/uploads && chown -R node:node /data
USER node
ENV NODE_ENV=production PORT=8080 STATIC_DIR=/app/artifacts/web/dist UPLOAD_DIR=/data/uploads
EXPOSE 8080
CMD ["node", "artifacts/api-server/src/index.js"]
