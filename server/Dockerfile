FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 3000
CMD ["sh", "-c", "node Queue/embeddings_worker.js & node Queue/classifier_worker.js & node app.js"]