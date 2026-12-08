FROM node:22-trixie-slim

ARG YT_DLP_VERSION=2026.12.06
ENV NODE_ENV=production
ENV PATH="/opt/yt-dlp/bin:${PATH}"

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates dumb-init ffmpeg fonts-noto-cjk python3-venv \
    && python3 -m venv /opt/yt-dlp \
    && pip install --no-cache-dir "yt-dlp==${YT_DLP_VERSION}" \
    && ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' drawtext ' \
    && ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' gradients ' \
    && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q ' libx264 ' \
    && test -r /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc \
    && yt-dlp --version \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY app/lib/reels/ ./app/lib/reels/
COPY workers/reels/ ./workers/reels/

USER node
ENTRYPOINT ["dumb-init", "--"]
CMD ["npm", "run", "reels:worker"]
