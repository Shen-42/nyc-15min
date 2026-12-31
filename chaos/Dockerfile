# The images for the chaos sandbox (chaos/README.md). Built from the repo's root.

# The map data. Kept apart from the code, so a code change doesn't download it again.
FROM python:3.14-slim AS data
WORKDIR /srv/server
COPY server/data-release.json ./
COPY server/scripts/get_data.py scripts/
RUN python scripts/get_data.py

# The API, started the way render.yaml starts it. Also runs the fake Supabase.
FROM python:3.14-slim AS api
WORKDIR /srv/server
ENV PYTHONUNBUFFERED=1
COPY server/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY --from=data /srv/server/data data
COPY server/ ./
COPY chaos/fake_supabase.py /srv/chaos/
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]

# The production build of the site, pointed at the sandbox. The grid files come
# from the data stage, so fetch-grid.mjs has nothing to download.
FROM node:22-slim AS site-build
WORKDIR /srv/client
COPY --from=oven/bun:1.5.0-slim /usr/local/bin/bun /usr/local/bin/bun
COPY client/package.json client/bun.lock ./
RUN bun install --frozen-lockfile
COPY server/data-release.json /srv/server/
COPY --from=data /srv/server/data /srv/server/data
COPY client/ ./
ENV VITE_API_URL=http://api:8000 \
    VITE_SUPABASE_URL=http://toxiproxy:9998 \
    VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_sandbox
RUN bun run build

FROM caddy:2-alpine AS site
COPY chaos/Caddyfile /etc/caddy/Caddyfile
COPY --from=site-build /srv/client/dist /srv/site

# Sends the test traffic and runs the browser, from inside the network.
FROM mcr.microsoft.com/playwright/python:v1.55.0-noble AS driver
RUN pip install --no-cache-dir --break-system-packages playwright==1.55.0 httpx==0.28.1
WORKDIR /chaos
CMD ["sleep", "infinity"]
