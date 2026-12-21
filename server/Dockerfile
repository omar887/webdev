FROM node:22-slim
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ .
EXPOSE 3000
CMD ["sh", "-c", "node Queue/embeddings_worker.js & node app.js"]