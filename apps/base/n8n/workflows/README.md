# n8n command-router workflows

These files are the two inactive command-router workflows exported from
staging n8n 3.5.6 in namespace `n8n-james`. They are not listed in
`apps/base/n8n/kustomization.yaml`, so the skynet render does not include
them and production n8n is not imported from git.

| File | Workflow id | What it does |
| --- | --- | --- |
| `command-router-bluebubbles.json` | `Bu1yty0ttvdESojz` | Five nodes. The two HTTP Request nodes named `HTTP Send extinct response` and `HTTP Send extinct response1` POST `/api/v1/message/text`. |
| `command-router-cursor-webhook.json` | `VyBSUOPBSiqoLuEJ` | Six nodes. The same two send nodes POST a Cursor automation webhook. The webhook id in `parameters.url` is the placeholder `<REDACTED: Cursor automation webhook id>`. |

Both workflow `name` fields were `My workflow` in the export. They are now
`Command router (BlueBubbles)` and `Command router (Cursor webhook)` so the
editor can tell them apart. `"active"` is `false`.

Personal data was removed before commit: the phone number inside `chatGuid`
is `PLACEHOLDER_PHONE`. Project and owner ids, the `shared` block (which
held the owner name and email), `versionId`, `activeVersionId`, and
timestamps are not in these files. Workflow ids and node ids are kept so
`n8n import:workflow` updates the same rows instead of inserting copies.

The BlueBubbles nodes still reference credential `httpQueryAuth` id
`bbPasswordQry0001`, name `BlueBubbles password`. That is a pointer. The
password is not in git. It has to exist in the n8n database the importer
talks to.

The canonical BlueBubbles file still has
`parameters.url` `http://192.168.68.70:1234/api/v1/message/text` on both send
nodes. That is the production BlueBubbles server. Staging does not import
this directory.

Staging imports `apps/vm-staging/n8n/james/workflows/` with Job
`n8n-import-workflows` in namespace `n8n-james`. In that copy, both send
nodes use
`parameters.url`
`http://bluebubbles-mock.bluebubbles-mock.svc.cluster.local:1234/api/v1/message/text`.

`n8n import:workflow --separate` reads one workflow object per `*.json`
file (not a JSON array). `--activeState=false` is the n8n 3.5.6 default and
forces every imported workflow inactive.
