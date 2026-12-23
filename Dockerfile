FROM node:22-slim

# Runtimes + file-tooling used by the sandbox (zip/unzip/7z, ImageMagick, ffmpeg, Pillow, and data/math packages).
RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    gh \
    python3 \
    python3-pip \
    python3-pil \
    ffmpeg \
    golang-go \
    default-jdk-headless \
    g++ \
    rustc \
    ruby \
    php-cli \
    curl \
    wget \
    ca-certificates \
    zip \
    unzip \
    p7zip-full \
    imagemagick \
    tini \
    && rm -rf /var/lib/apt/lists/*

RUN pip3 install --no-cache-dir --break-system-packages \
    numpy \
    sympy \
    matplotlib \
    beautifulsoup4 \
    uv \
    ruff \
    pytest

# Global JS/TS tooling available to sandboxed code (tsc for `tsc --noEmit` type-checking, tsx for running .ts,
# bun/esbuild for fast runs and bundling, vitest for tests, prettier for formatting).
RUN npm install -g --no-audit --no-fund \
    typescript \
    tsx \
    @types/node \
    bun \
    esbuild \
    vitest \
    prettier \
 && npm cache clean --force

# Unprivileged user that ALL sandboxed code, git commands and sandbox file operations run as.
# The server itself stays root only so it can switch to this user for each child process; the
# sandbox user therefore cannot read the server's environment/memory (/proc/<pid>/environ) or code.
RUN groupadd --system --gid 10001 sandbox \
 && useradd --system --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin sandbox

WORKDIR /app

COPY package*.json ./
RUN npm install --no-audit --no-fund --prefer-offline --maxsockets=3 && npm cache clean --force

COPY . .
RUN npm run build && npm prune --omit=dev && chmod -R go-rwx /app && chmod 755 /app

ENV NODE_ENV=production \
    NODE_OPTIONS="--max-old-space-size=240 --max-semi-space-size=8 --expose-gc" \
    UV_THREADPOOL_SIZE=2 \
    MALLOC_ARENA_MAX=2 \
    KRIX_RAM_LIMIT_MB=400 \
    SANDBOX_UID=10001 \
    SANDBOX_GID=10001 \
    SANDBOX_REQUIRE_ISOLATION=true

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
