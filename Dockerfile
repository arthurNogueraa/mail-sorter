# Image générique : tout le paramétrage se fait ensuite dans l'application.
FROM oven/bun:1.4.5 AS build
WORKDIR /src
COPY package.json bun.lock ./
COPY packages ./packages
COPY apps ./apps
RUN bun install --frozen-lockfile --production
RUN bun build --compile --minify ./apps/server/src/main.ts --outfile /out/mail-sorter

FROM debian:bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --uid 10001 --home-dir /data --shell /usr/sbin/nologin mail-sorter \
  && mkdir -p /data && chown mail-sorter:mail-sorter /data
COPY --from=build /out/mail-sorter /usr/local/bin/mail-sorter
# Utilisateur sans privilège : un volume nommé hérite de ces droits ; un dossier monté doit appartenir à l'UID 10001.
USER mail-sorter
VOLUME /data
EXPOSE 4810
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["/usr/local/bin/mail-sorter", "healthcheck"]
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/mail-sorter", "--data-dir", "/data", "--host", "0.0.0.0"]
