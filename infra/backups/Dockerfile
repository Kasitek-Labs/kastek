# Database backup runner and on-demand scheduled-task executor.
# Uses the pinned PostgreSQL 17 client tools and rclone for S3-compatible R2 uploads.
FROM postgres:17@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates rclone \
    && rm -rf /var/lib/apt/lists/*

COPY infra/backups/backup-databases /usr/local/bin/backup-databases
RUN chmod +x /usr/local/bin/backup-databases

ENV HOME=/tmp
ENTRYPOINT []
CMD ["sleep", "infinity"]
