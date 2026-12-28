FROM node:20-slim

RUN apt-get update && apt-get install -y \
    ffmpeg \
    fonts-dejavu-core \
    espeak-ng \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev

COPY . .
RUN mkdir -p uploads outputs data assets/music assets/voices workers-scripts

ENV PORT=3000
EXPOSE 3000
CMD ["npm", "start"]
