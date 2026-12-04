# Multi-stage build for optimized image size

# Build arguments
ARG VERSION=dev
ARG COMMIT_SHA=unknown
ARG BUILD_DATE=unknown

FROM node:24-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY . .

# Build TypeScript
RUN npm run build

# Production stage
FROM node:24-alpine

# Re-declare build args for this stage
ARG VERSION
ARG COMMIT_SHA
ARG BUILD_DATE

# Set as environment variables
ENV APP_VERSION=$VERSION
ENV COMMIT_SHA=$COMMIT_SHA
ENV BUILD_DATE=$BUILD_DATE

# Add metadata labels
LABEL version=$VERSION
LABEL commit=$COMMIT_SHA
LABEL build_date=$BUILD_DATE

WORKDIR /app

# Install production dependencies only. npm is removed afterwards: the app starts with
# `node`, and npm's bundled tar/glob/minimatch only add unreachable findings to image scans.
COPY package*.json ./
RUN npm ci --omit=dev && \
    npm cache clean --force && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /root/.npm

# Install su-exec, and tzdata so the TZ env var actually resolves. `apk upgrade` pulls in the OS
# security fixes published since the base image was built (busybox, OpenSSL...). Package versions are
# not pinned: Alpine removes old ones from its mirrors, so a pin would break the build.
RUN apk upgrade --no-cache && apk add --no-cache su-exec tzdata


# Copy built files from builder
COPY --from=builder /app/dist ./dist

# Copy entrypoint script
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh && \
    addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 && \
    mkdir -p /app/logs/imports
# /app/logs is owned by root here, then fixed by the entrypoint

# ENTRYPOINT will start as root to fix perms, then drop to user
ENTRYPOINT ["/app/docker-entrypoint.sh"]

# Expose port
EXPOSE 5000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD node -e "require('http').get('http://localhost:5000/api/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Start the application
CMD ["node", "dist/server.js"]
