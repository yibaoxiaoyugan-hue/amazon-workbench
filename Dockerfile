# 零依赖 Node.js 运行时镜像（无需 npm install）
FROM node:20-alpine

WORKDIR /app
COPY . .

ENV NODE_ENV=production \
    PORT=3000 \
    LI_HOST=0.0.0.0 \
    LI_DATA_DIR=/data

# 数据目录挂载到卷，容器重建不丢业务数据与密钥
VOLUME ["/data"]

EXPOSE 3000
CMD ["node", "server.js"]
