FROM node:20-alpine

WORKDIR /app

# Copier les fichiers de dépendances et installer
COPY package*.json ./
RUN npm ci

# Copier le reste du code source et compiler Next.js
COPY . .
RUN npm run build

# Hugging Face Spaces expose obligatoirement le port 7860
ENV PORT=7860
ENV HOSTNAME="0.0.0.0"
EXPOSE 7860

CMD ["npm", "run", "start"]