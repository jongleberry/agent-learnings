FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS toolchain

RUN npm install --global pnpm@12.25.1
WORKDIR /app

FROM toolchain AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig*.json ./
COPY client ./client
COPY server ./server
COPY shared ./shared
RUN pnpm build

FROM toolchain
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY --from=build /app/dist ./dist

ENV HOST=0.0.0.0 PORT=8787 NODE_ENV=production
EXPOSE 8787
USER 1000:1000
CMD ["node", "dist/server/server.mjs"]
