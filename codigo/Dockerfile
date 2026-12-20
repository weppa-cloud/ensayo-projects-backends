# Vía oficial: GitHub del dueño construye y publica en GHCR; Weppa despliega por digest.
# Etapa 1: la app web de ejemplo (web/), construida con dependencias fijadas por package-lock.json.
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS web
WORKDIR /w
COPY web/package.json web/package-lock.json ./
RUN npm ci --ignore-scripts
COPY web/ ./
RUN npm run build

# Etapa 2: el servidor, que también sirve la web.
FROM denoland/deno:alpine-2.9.9@sha256:745ae2e79e43783b1847e2ab2af42d1ce86ae16ac8c48957ced7c227483b4ff4
ENV DENO_DIR=/deno-dir NODE_ENV=production
RUN set -e; case "$(uname -m)" in \
      x86_64) a=x86-64 h=b71a3d14938c9539d04080d14ecfb21bf2ee010feb8f20261abd38eabcaf2fac ;; \
      *) a=aarch64 h=1503b44f19e306e1419360db2c3ad2cf114f4b5bab64b269b87ed1e9b7ee3d38 ;; \
    esac; \
    wget -qO /tmp/p.tar.xz "https://github.com/PostgREST/postgrest/releases/download/v16.8/postgrest-v16.8-linux-static-$a.tar.xz"; \
    echo "$h  /tmp/p.tar.xz" | sha256sum -c -; tar -xJf /tmp/p.tar.xz -C /usr/local/bin; rm /tmp/p.tar.xz
WORKDIR /app
COPY --chmod=755 . .
RUN rm -rf web
COPY --from=web --chmod=755 /w/dist /app/public
RUN deno cache --no-lock --node-modules-dir=none server.ts functions.ts $(find functions -name index.ts) && chown -R 1000:1000 /deno-dir
USER 1000
CMD ["sh", "start.sh"]
