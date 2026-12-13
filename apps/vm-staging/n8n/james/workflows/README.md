# Staging copies imported into n8n-james

Job `n8n-import-workflows` mounts these two files and runs
`n8n import:workflow --separate --input=/workflows --activeState=false`.
The staging n8n namespace is `n8n-james`. Workflows stay inactive.

`command-router-cursor-webhook.json` still has
`<REDACTED: Cursor automation webhook id>` in `parameters.url` on both HTTP
send nodes. Put the staging Cursor automation webhook in the n8n editor
before activating that workflow. Do not commit the URL.

`command-router-bluebubbles.json` is the staging copy of the command router.
On this branch, `parameters.url` on `HTTP Send extinct response` and
`HTTP Send extinct response1` is still `http://192.168.68.70:1234/api/v1/message/text`.
Leave the workflow inactive. Staging has no NetworkPolicy that allows
egress to `192.168.68.70`. The mock BlueBubbles change points those two
`parameters.url` fields at the in-cluster mock instead.
