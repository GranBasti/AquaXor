FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY shared ./shared
COPY auth-service ./auth-service
COPY catalogo-service ./catalogo-service
COPY muestras-service ./muestras-service
COPY gateway ./gateway
ENV DB_DIR=/data NODE_NO_WARNINGS=1
VOLUME /data
# El servicio a ejecutar se define en docker-compose.yml (command)
CMD ["node", "gateway/server.js"]
