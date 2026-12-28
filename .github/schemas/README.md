# Vendored kubeconform schemas

`.github/scripts/validate-offline.py` loads these files before the pinned
datreeio/CRDs-catalog commit.

`postgresql.cnpg.io/database_v1.json` is the CloudNativePG 1.31.0 Database
schema from catalog commit `668426723410b14a37b3ec26c1e037be976ffeeb`. The
catalog pin used for Flux CRDs is older and rejects `spec.permissions`, which
this repo uses to grant `CONNECT` to the logical-dump role `backup`.
