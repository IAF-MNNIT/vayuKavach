# Vayu Kavach API image: Node server + Java analytics engine in one container.
# The same image runs the database migrations (service "migrate" in docker-compose.yml).
# Build:  docker compose build            (uses docker-compose.override.yml, builds the portal image as well)
#    or:  docker build -t vayu-api:2.0.0 .
# Only the files listed in .dockerignore's allow-list are sent to the build: never .env files or local data.

# ---- 1. build the Java analytics engine (same steps as analytics-java/build.sh) ----
FROM eclipse-temurin:17.0.21.1_2-jdk-jammy AS engine
WORKDIR /build
COPY analytics-java/src ./src
RUN mkdir -p classes \
 && javac -encoding UTF-8 --release 17 -d classes $(find src -name "*.java") \
 && printf "Main-Class: in.gov.iaf.analytics.Engine\n" > manifest.txt \
 && jar cfm iaf-analytics.jar manifest.txt -C classes . \
 && java -jar iaf-analytics.jar --version

# ---- 2. Java runtime to copy into the final image ----
FROM eclipse-temurin:17.0.21.1_2-jre-jammy AS jre

# ---- 3. production npm packages ----
FROM node:22.24.0-bookworm-slim AS deps
WORKDIR /app
COPY backend-node/package.json backend-node/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# ---- 4. final image ----
FROM node:22.24.0-bookworm-slim
ARG VAYU_VERSION=2.0.0
LABEL org.opencontainers.image.title="vayu-api" org.opencontainers.image.version="${VAYU_VERSION}"
ENV NODE_ENV=production \
    JAVA_HOME=/opt/java/openjdk \
    PATH=/opt/java/openjdk/bin:$PATH \
    ANALYTICS_JAR=/app/iaf-analytics.jar \
    UPLOADS_DIR=/data/uploads \
    PORT=4000 \
    NPM_CONFIG_CACHE=/tmp/.npm \
    NPM_CONFIG_UPDATE_NOTIFIER=false
COPY --from=jre /opt/java/openjdk /opt/java/openjdk
WORKDIR /app/backend-node
COPY --from=deps /app/node_modules ./node_modules
COPY backend-node/package.json backend-node/package-lock.json ./
COPY backend-node/src ./src
COPY backend-node/data/surveySchema.json backend-node/data/mentalSchema.json backend-node/data/firingSchema.json backend-node/data/seedSurveys.json backend-node/data/seedAccidents.json ./data/
COPY --from=engine /build/iaf-analytics.jar /app/iaf-analytics.jar
# /data is the api-data volume (photos); it must belong to the unprivileged user the server runs as
RUN mkdir -p /data/uploads && chown -R node:node /data && java -version 2>&1 | head -1
USER node
# 4000: the phones' API. 4001: the admin API, for the portal's container only; never publish it (docker-compose.yml)
EXPOSE 4000 4001
VOLUME ["/data"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
