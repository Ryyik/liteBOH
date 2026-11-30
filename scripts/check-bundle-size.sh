#!/usr/bin/env bash
set -euo pipefail

DIST_DIR="${1:-dist}"
MAX_TOTAL_MB="${MAX_TOTAL_MB:-30}"
MAX_SINGLE_JS_KB="${MAX_SINGLE_JS_KB:-800}"
# 贴纸包是**用户主动下载**的资产（public/sticker-packs），与 NSFW 权重同类：
# 不进任何路由包、不在首屏、只有点了「下载表情包」才取。但它同样不能无边增长，
# 所以从总量里单列出来给 5MB 预算，而不是直接抬总闸（2026-11-30：50 张猫表情
# 2.9MB 一次把 30MB 总量顶穿，抬总闸会顺带放过真正该盯的应用包增长）。
STICKER_MAX_MB="${STICKER_MAX_MB:-5}"

if [ ! -d "$DIST_DIR" ]; then
  echo "[bundle-check] Missing dist directory: $DIST_DIR"
  exit 1
fi

TOTAL_KB=$(du -sk "$DIST_DIR" | awk '{print $1}')
STICKER_KB=0
if [ -d "$DIST_DIR/sticker-packs" ]; then
  STICKER_KB=$(du -sk "$DIST_DIR/sticker-packs" | awk '{print $1}')
  STICKER_MAX_KB=$((STICKER_MAX_MB * 1024))
  if [ "$STICKER_KB" -gt "$STICKER_MAX_KB" ]; then
    echo "[bundle-check] FAIL: sticker-packs ${STICKER_KB}KB exceeds ${STICKER_MAX_KB}KB (${STICKER_MAX_MB}MB)."
    exit 1
  fi
fi

APP_KB=$((TOTAL_KB - STICKER_KB))
MAX_TOTAL_KB=$((MAX_TOTAL_MB * 1024))

if [ "$APP_KB" -gt "$MAX_TOTAL_KB" ]; then
  echo "[bundle-check] FAIL: dist size ${APP_KB}KB (total ${TOTAL_KB}KB - sticker ${STICKER_KB}KB) exceeds ${MAX_TOTAL_KB}KB (${MAX_TOTAL_MB}MB)."
  exit 1
fi

# NSFW 模型链（nsfw-weights 权重 / tfjs-vendor 运行时）为刻意的整块懒加载资源：
# 权重不可再切分，且由 SW CacheFirst 永久缓存（见 vite.config.js B2 注释），
# 不参与单文件闸门；其余 JS（应用代码）仍受 MAX_SINGLE_JS_KB 约束。
MAX_JS_KB=$(find "$DIST_DIR" -type f -name '*.js' ! -name 'nsfw-weights-*' ! -name 'tfjs-vendor-*' -exec du -k {} + 2>/dev/null | awk 'BEGIN{m=0} {if ($1>m) m=$1} END{print m+0}')

if [ "$MAX_JS_KB" -gt "$MAX_SINGLE_JS_KB" ]; then
  echo "[bundle-check] FAIL: largest JS chunk ${MAX_JS_KB}KB exceeds ${MAX_SINGLE_JS_KB}KB."
  exit 1
fi

echo "[bundle-check] PASS: app=${APP_KB}KB (total=${TOTAL_KB}KB, sticker=${STICKER_KB}KB), largest-js=${MAX_JS_KB}KB"
