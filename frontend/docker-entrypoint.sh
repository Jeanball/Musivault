#!/bin/sh
set -e

# Set default values for backend connection
export BACKEND_HOST=${BACKEND_HOST:-backend}
export BACKEND_PORT=${BACKEND_PORT:-5000}

echo "Configuring nginx to proxy API requests to ${BACKEND_HOST}:${BACKEND_PORT}"

# Substitute environment variables in nginx config
# Only substitute BACKEND_HOST and BACKEND_PORT, preserve nginx variables like $uri
CONF=/etc/nginx/nginx.conf
# A non-root user (`user:` in compose) cannot write to /etc/nginx
[ "$(id -u)" = "0" ] || CONF=/tmp/nginx.conf

render() {
    envsubst '${BACKEND_HOST} ${BACKEND_PORT}' < /etc/nginx/nginx.conf.template
}

if [ "$(id -u)" = "0" ]; then
    render > "$CONF"
else
    # The pid file and nginx's temporary folders belong to root too: keep them in /tmp.
    # `user` only applies to a root master process, so it is dropped to avoid a warning.
    render | sed \
        -e '/^user /d' \
        -e 's|^pid .*|pid /tmp/nginx.pid;|' \
        -e '/^http {/a\
    client_body_temp_path /tmp/client_temp;\
    proxy_temp_path /tmp/proxy_temp;\
    fastcgi_temp_path /tmp/fastcgi_temp;\
    uwsgi_temp_path /tmp/uwsgi_temp;\
    scgi_temp_path /tmp/scgi_temp;' \
        > "$CONF"
fi

# Start nginx
exec nginx -c "$CONF" -g 'daemon off;'
