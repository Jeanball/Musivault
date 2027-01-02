#!/bin/sh
set -e

# Started as a non-root user (`user:` in compose): there is nothing to fix and no privilege to drop.
# The folders only have to be writable, so say which one is not instead of failing later.
if [ "$(id -u)" != "0" ]; then
    for dir in /app/logs /app/logs/imports /app/uploads /app/uploads/covers; do
        if ! mkdir -p "$dir" 2>/dev/null || [ ! -w "$dir" ]; then
            echo "ERROR: $dir is not writable by user $(id -u):$(id -g)." >&2
            echo "On the host, run: chown -R $(id -u):$(id -g) <the folders mounted at /app/logs and /app/uploads>" >&2
            exit 1
        fi
    done
    exec "$@"
fi

# Fix permissions for logs and uploads directories
# This runs as root before switching to nodejs user

echo "Fixing permissions for logs and uploads..."

# Create directories if they don't exist
mkdir -p /app/logs
mkdir -p /app/uploads
mkdir -p /app/uploads/covers

# Change ownership to nodejs user (UID 1001)
# we use the numeric ID to be safe, but username works if /etc/passwd is correct
chown -R nodejs:nodejs /app/logs
chown -R nodejs:nodejs /app/uploads

# Drop privileges and execute the command
exec su-exec nodejs "$@"
