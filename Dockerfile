# furbytes.xyz: sitio estático + portal de clientes (Node.js 24 + Express + node:sqlite).

# Etapa de pruebas: si `npm test` falla, la imagen no se construye y Coolify no despliega.
FROM node:24-alpine AS prueba
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./server/
COPY public/ ./public/
COPY test/ ./test/
RUN npm test && touch /tmp/pruebas-ok

FROM node:24-alpine

ENV NODE_ENV=production \
    PORT=80 \
    DATA_DIR=/data \
    TZ=America/Santiago

WORKDIR /app

# Dependencias primero (capa cacheable), fijadas por package-lock.json.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server/ ./server/
COPY public/ ./public/
# Obliga a BuildKit a ejecutar la etapa de pruebas.
COPY --from=prueba /tmp/pruebas-ok /tmp/pruebas-ok

# La base de datos vive en /data (volumen persistente en Coolify).
RUN mkdir -p /data && chown -R node:node /data
VOLUME ["/data"]

# Sin root. Docker >= 20.10 permite a usuarios sin privilegios abrir el puerto 80 dentro del contenedor.
USER node
EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1

CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
