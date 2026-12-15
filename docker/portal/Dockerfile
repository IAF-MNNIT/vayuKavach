# The admin portal's image: vayuKavachAdmin built with Vite and served by nginx, which also passes /api/admin on to
# the API container. Needs no settings: the pages hold no addresses, keys or other configuration.
# Build (from the repository root, because the portal shares three files with the app):
#   docker compose build portal     or:   docker build -f docker/portal/Dockerfile -t vayu-admin:2.0.0 .

# ---- 1. build the pages ----
FROM node:22.24.0-bookworm-slim AS build
WORKDIR /build/vayuKavachAdmin
COPY vayuKavachAdmin/package.json vayuKavachAdmin/package-lock.json ./
RUN npm ci --no-audit --no-fund
# shared with the app (@app in vite.config.js), so that both show the same names and check the same rules
COPY mobile-app/src/plain.js mobile-app/src/display.js /build/mobile-app/src/
COPY mobile-app/src/store/authCore.js /build/mobile-app/src/store/
COPY vayuKavachAdmin/index.html vayuKavachAdmin/vite.config.js ./
COPY vayuKavachAdmin/public ./public
COPY vayuKavachAdmin/src ./src
RUN npm run build

# ---- 2. the web server ----
FROM nginx:1.30.9-alpine
ARG VAYU_VERSION=2.0.0
LABEL org.opencontainers.image.title="vayu-admin" org.opencontainers.image.version="${VAYU_VERSION}"
RUN rm -rf /usr/share/nginx/html/* /etc/nginx/conf.d/*
COPY docker/portal/nginx.conf docker/portal/security-headers.conf docker/portal/admin-api.conf /etc/nginx/
COPY --from=build /build/vayuKavachAdmin/dist /usr/share/nginx/html
# unprivileged: nginx.conf uses port 8080 and writes only to /tmp
USER nginx
RUN nginx -t && rm -rf /tmp/*
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=4 \
  CMD wget -q -O /dev/null http://127.0.0.1:8081/healthz
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
