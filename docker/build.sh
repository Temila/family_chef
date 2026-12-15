#!/bin/bash
# ================================================
# 家味 · Family Chef - 构建并推送 Docker 镜像
# ================================================
# 用法:
#   ./docker/build.sh                # 仅本地构建
#   ./docker/build.sh --push         # 构建并推送(需先 docker login 镜像仓库)
#   TAG=1.6.1 ./docker/build.sh --push   # 指定 tag(默认 latest,不更新版本号)
# ================================================
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

# 从 docker-compose.yaml 读取镜像名,并去掉已有 tag
IMAGE_NAME="$(sed -n 's/^ *image: *//p' "$SCRIPT_DIR/docker-compose.yaml" | head -1 | awk '{print $1}')"
IMAGE_NAME="${IMAGE_NAME%%:*}"
TAG="${TAG:-latest}"
FULL_IMAGE="${IMAGE_NAME}:${TAG}"

echo "🔨 构建镜像: ${FULL_IMAGE}"
docker build -f "$SCRIPT_DIR/Dockerfile" -t "$FULL_IMAGE" "$PROJECT_DIR"
echo "✅ 构建完成: ${FULL_IMAGE}"

if [ "${1:-}" = "--push" ]; then
    echo "🚀 推送镜像: ${FULL_IMAGE}"
    docker push "$FULL_IMAGE"
    echo "✅ 推送完成"
else
    echo "💡 仅本地构建。推送请执行: $0 --push"
fi
