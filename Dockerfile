# healloop 镜像：自带 git、OpenCode 和 Claude Code。
# 仓库的构建/测试命令需要其他语言环境（Python、Java、Go……）时，以本镜像为基础再装一层，见 README。

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/package-lock.json ./web/
RUN npm ci && npm --prefix web ci
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
# 只想要其中一个引擎时：docker build --build-arg ENGINES=opencode-ai .
ARG ENGINES="opencode-ai @anthropic-ai/claude-code"
RUN apt-get update \
  && apt-get install -y --no-install-recommends git openssh-client ca-certificates tini \
  && rm -rf /var/lib/apt/lists/*
RUN if [ -n "$ENGINES" ]; then npm install -g $ENGINES && npm cache clean --force; fi

WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# 让 docker exec -it healloop healloop --password 能用
RUN chmod +x dist/server/index.js && ln -s /app/dist/server/index.js /usr/local/bin/healloop

# 配置、数据库、仓库缓存，以及引擎的登录信息（HOME 指到数据卷里）都放在 /data，重建容器不丢
ENV HEALLOOP_HOME=/data \
    HEALLOOP_HOST=0.0.0.0 \
    HEALLOOP_PORT=8787 \
    HOME=/data/home \
    NODE_ENV=production
RUN mkdir -p /data/home && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 8787

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "mkdir -p \"$HOME\" && exec node --disable-warning=ExperimentalWarning dist/server/index.js"]
