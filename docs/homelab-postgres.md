# Shared homelab PostgreSQL

Verified 2026-12-09, about 07:00 CT, on skynet. Cluster
`database/homelab-postgres`. Operator
`ghcr.io/cloudnative-pg/cloudnative-pg:1.31.0` (Helm chart `cloudnative-pg`
0.30.0) runs two replicas in `cnpg-system`, with PodDisruptionBudget
`cloudnative-pg` (`minAvailable: 1`). Deployment `plugin-barman-cloud` v0.16.0
(Helm chart `plugin-barman-cloud` 0.9.0) is in `cnpg-system`. PostgreSQL 18.4,
image `ghcr.io/cloudnative-pg/postgresql:18.4-standard-trixie`. Three instances,
all ready and healthy. Current primary is `homelab-postgres-3`. Pods run on
`skynet-cp-01`, `skynet-cp-02`, and `skynet-cp-03`: the Cluster selects
control-plane nodes and requires anti-affinity on hostname. Each instance has
its own 5 GiB PVC on storage class `local-path`. Synchronous replication
requires one quorum standby (`method: any`, `number: 1`,
`dataDurability: required`, `failoverQuorum: true`). Initdb enabled data
checksums. Spec changes that restart pods update replicas first, then switch
over (`primaryUpdateStrategy: unsupervised`, `primaryUpdateMethod: switchover`).
This is application storage, not the K3s datastore.

On vm-staging the server image is pinned separately in
`apps/vm-staging/database/postgres-image/` (the same 18.4 image today), so
Renovate updates staging first. Renovate does not read `imageName` in
`apps/base/database/postgres-cluster.yaml`, so the skynet server image is
bumped by hand after staging passes. See
`docs/plans/vm-staging-apps.md` (Staging version pins and promotion).

vm-staging runs a separate `homelab-postgres` and does not install this
barman-cloud plugin or the Garage ObjectStore.

Services on port 5432: `homelab-postgres-rw` (primary), `homelab-postgres-ro`
(replicas), and `homelab-postgres-r` (any instance).

`wal_level` is `logical`, `archive_timeout` is `5min`, `wal_keep_size` is
`512MB`, and TLS is 1.3 only (`ssl_min_protocol_version` and
`ssl_max_protocol_version` are `TLSv1.3`). Those are the CNPG 1.31.0 defaults.
The skynet Cluster spec leaves them unset, and the live parameters match.

## Application connections

Writes use `homelab-postgres-rw.database.svc.cluster.local:5432`.

Database `linkding` comes from the Cluster `bootstrap.initdb` block (owner
`linkding`, Secret `database/homelab-postgres-linkding`). Database CR
`linkding` adopts that database so CloudNativePG can keep `CONNECT` for the
logical-dump role. That same Secret is the managed role. The Linkding
Deployment reads Secret `linkding/linkding-database` (`LD_DB_USER`,
`LD_DB_PASSWORD`) and sets `LD_DB_DATABASE` to `linkding`. Both Secrets are
SOPS-encrypted. Credentials were preserved during migration and were not
printed in logs.

CNPG `Database` resources in `database` (`ensure: present`):

| Database | CR | Owner | Role Secret | Application Secret |
| --- | --- | --- | --- | --- |
| `linkding` | `linkding` | `linkding` | `homelab-postgres-linkding` | `linkding/linkding-database` |
| `mealie` | `mealie` | `mealie` | `homelab-postgres-mealie` | `mealie/mealie-database` |
| `dashboard` | `dashboard` | `dashboard` | `homelab-postgres-dashboard` | `cluster-dashboard/cluster-dashboard-database` (`uri`) |
| `n8n_james` | `n8n-james` | `n8n_james` | `homelab-postgres-n8n-james` | `n8n-james/n8n-credentials` |
| `weatherdata` | `weatherdata` | `weatherdata` | none in Git | Node-RED `flows_cred.json` on the Node-RED volume |

Each of those Database CRs grants `CONNECT` to role `backup`. Operator 1.31
revokes `CONNECT` from `PUBLIC` on databases it creates, including the
`initdb` application database. `pg_read_all_data` lets `backup` read tables
after it is connected; it does not replace `CONNECT`. A database created
outside these CRs, including a manual `CREATE DATABASE`, needs
`GRANT CONNECT ON DATABASE <name> TO backup` or the nightly dump fails with
`permission denied for database`.

`weatherdata` is the Node-RED weather-flow database (`public.weatherdata`).
The login role `weatherdata` exists on both clusters and is not a managed
role. Its password stays in Node-RED `flows_cred.json`. Do not add
`weatherdata` to `spec.managed.roles` until a SOPS Secret holds that live
password: CloudNativePG would otherwise set a different password and break
the flow. The Database CR can adopt the existing database because the owner
role is already present. A rebuilt cluster needs that role created before
the Database CR can apply.

The skynet Cluster and the vm-staging Cluster apply the same managed roles:
`linkding`, `mealie`, `dashboard`, `n8n_james`, and `backup`. Each has
`login: true`, `superuser: false`, `createdb: false`, and `createrole: false`.
`backup` is also in `pg_read_all_data` (Secret
`database/homelab-postgres-backup`) and owns no database. It is the
logical-dump role. `apps/base/database/postgres-cluster.yaml` lists those
five roles, with `backup` last. Neither
`apps/skynet/database/kustomization.yaml` nor
`apps/vm-staging/database/kustomization.yaml` removes a managed role.

Rotate the application Secret and the database-side Secret together. The
database-side Secret is what CNPG reconciles. Restart the application after the
new credential is available. A new application needs its own database, owner,
Secret, Database CR, and a `CONNECT` grant to `backup`.

## Migration verification

The replacement was initialized before pausing Linkding. With all Linkding
connections stopped, a custom-format dump was restored transactionally into the
empty replacement database. All 21 public tables matched by exact row-content
SHA-256 fingerprints; sequence values matched. Linkding then connected using its
own role, read 1,369 bookmarks, and passed a temporary-table write/read transaction
that was rolled back. The HTTPS login route returned 200.
Both replacement replicas were streaming with quorum synchronization.
This migration did not repeat prior backup/recovery exercises or perform a new
forced database failover test.

## Retained rollback material

On the administrator Mac:
`/Users/cyberstar/backup/postgres/homelab-migration-20260908T135933Z/`
contains `linkding.dump`, its checksum, the fingerprint verification, and the old
Cluster/PVC metadata. These files contain private application data: do not commit
them. The dump is the transfer artifact, not a new scheduled backup system.

The old database was hibernated before retirement. Flux subsequently removed the
old Cluster, its services/credentials, and its PVCs. All three underlying PVs were
first changed to Retain and remain Released with their former claim references:

| Former claim in linkding | Retained PV |
| --- | --- |
| linkding-postgres-1 | pvc-7583d536-28c8-41ac-81e1-ee290fc1e49b |
| linkding-postgres-2 | pvc-a2de4550-22cd-44eb-93f8-c13cbba5a6fc |
| linkding-postgres-3 | pvc-2ab396f4-75bf-4787-8e9a-d5dbc398b595 |

Keep these volumes until a separate approved rollback-retention cleanup.
Their old claim references describe historical data, not a running service.
Reusing a Released PV requires an intentional prebinding/reclaim procedure;
do not delete it or blindly reapply old PVC metadata.

Do not simply reconnect Linkding to the old database after new writes: that would
lose post-cutover changes. Pause application writes and plan a reverse transfer
from the current database if rollback is needed. Restoring a dump replaces data
and requires an explicit maintenance decision. Existing backups and historical
DOCX reports are preserved. Any external backup jobs must target namespace
`database` and cluster `homelab-postgres`. No CNPG scheduled backup was present
during that migration. Current WAL archiving and the nightly base backup are
described under Backups.

## Backups

Instance PVCs are storage class `local-path`. WAL archiving and nightly base
backups go to Garage through the barman-cloud plugin. A logical dump is a
second copy on SMB.

ObjectStore `database/garage` (`apps/skynet/database/objectstore-garage.yaml`)
writes `s3://cnpg/` at `http://garage.garage.svc.cluster.local:3900`, using
Secret `database/garage-cnpg-s3`. WAL and data are gzip (WAL `maxParallel: 2`,
data `jobs: 2`). Retention is `14d`. The instance sidecar sets
`AWS_REQUEST_CHECKSUM_CALCULATION` and `AWS_RESPONSE_CHECKSUM_VALIDATION` to
`when_required` so Garage accepts the requests.

The skynet Cluster patch (`apps/skynet/database/barman-plugin.yaml`) enables
plugin `barman-cloud.cloudnative-pg.io` with `isWALArchiver: true`,
`barmanObjectName: garage`, and `serverName: homelab-postgres`.

ScheduledBackup `database/homelab-postgres-nightly` uses `method: plugin` and
`target: prefer-standby`. Its cron is `0 30 6 * * *` (06:30 UTC, 00:30 CST /
01:30 CDT). `backupOwnerReference` is `self`. On the 2026-12-09 read, a base
backup had completed successfully every day from 2026-11-25 through 2026-12-09.

`archive_timeout` is 5 minutes, so WAL in Garage supports point-in-time
recovery inside the 14-day retention window. Recovery uses the barman-cloud
plugin and ObjectStore `garage`.

PrometheusRule `monitoring/garage-backups` alerts `CNPGWalArchivingFailing`,
`CNPGBaseBackupStale`, and `CNPGBaseBackupFailed`. Alertmanager receiver `sms`
posts them to `alertmanager-to-cursor-sms-routine-webhook`. Grafana rules
`homelab-postgres WAL archiving failing` and `homelab-postgres base backup stale`
notify Telegram (`n8n-telegram`).

Logical dump, separate from Garage:

- CronJob `database/homelab-postgres-backup`, schedule `15 2 * * *` in
  `America/Chicago` (02:15). It dumps from a standby (`homelab-postgres-r`) as
  role `backup` (`pg_read_all_data`). The job lists every non-template
  database and runs `pg_dump` on each one, so `backup` needs `CONNECT` on
  `postgres` and on every application database. Database CRs grant that
  privilege on the application databases. On a cluster bootstrapped with
  operator 1.31, `CONNECT` on `postgres` is revoked from `PUBLIC`; grant it
  to `backup` after the managed role exists
  (`GRANT CONNECT ON DATABASE postgres TO backup`). Existing clusters that
  still have `PUBLIC` `CONNECT` on `postgres` keep working without that
  grant.
- The `pg-dump` container image is
  `ghcr.io/cloudnative-pg/postgresql:18.6-standard-trixie`, a newer minor than
  the server image (18.4).
- Each run writes `/<UTC timestamp>/` on PVC `homelab-postgres-backup-smb`
  (20 GiB, storage class `smb`, reclaim `Retain`): `globals.sql` (roles without
  passwords), `<db>.dump` (pg_dump custom format) per database, and
  `SHA256SUMS`. Each dump is verified with `pg_restore --list` before the
  directory is finalised.
- Retention is 14 days.
- PrometheusRule `monitoring/homelab-postgres-backups`
  (`HomelabPostgresBackupFailed`, `HomelabPostgresBackupStale`,
  `HomelabPostgresBackupScheduleUnavailable`) uses the same Alertmanager `sms`
  webhook. Grafana rules `homelab-postgres backup failed` and
  `homelab-postgres backup stale` notify Telegram.

Manual run: `kubectl -n database create job --from=cronjob/homelab-postgres-backup manual-1`

Restore one database from a logical dump: create the role and the `Database`
through Git if they are missing, then from a pod with the dump mounted run
`pg_restore --clean --if-exists --no-owner --role=<owner> -d <db> <db>.dump`
against `homelab-postgres-rw` as the database owner. Managed role passwords come
from SOPS secrets, so `globals.sql` is reference only. The `weatherdata` role
password is not in Git; restore that role from the Node-RED volume credentials
before the Database CR can reconcile.
