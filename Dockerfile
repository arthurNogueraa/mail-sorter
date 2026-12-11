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
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/mail-sorter /usr/local/bin/mail-sorter
VOLUME /data
EXPOSE 4810
ENTRYPOINT ["/usr/local/bin/mail-sorter", "--data-dir", "/data", "--host", "0.0.0.0"]
