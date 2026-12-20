# syntax=docker/dockerfile:1
FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY server.js ./
COPY src ./src
COPY public ./public

ENV PORT=3000 \
    DATA_DIR=/data

# 精简镜像里没有 Chrome/Edge，服务端 PDF 会返回 501，前端自动回退到浏览器打印。
# 需要服务端直接出 PDF 的话，把下面两行加回来（镜像会大 200MB 左右）：
# RUN apk add --no-cache chromium
# ENV BROWSER_PATH=/usr/bin/chromium-browser

RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "server.js"]
