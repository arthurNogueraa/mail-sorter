# PROTOTYPE : image générique, le binaire est l'ENTRYPOINT, seul paramètre = répertoire de données.
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY dist/mail-sorter-proto-linux-arm64 /usr/local/bin/mail-sorter
ENV PROTO_HOST=0.0.0.0
VOLUME /data
EXPOSE 4810
ENTRYPOINT ["/usr/local/bin/mail-sorter", "--data-dir", "/data"]
