# Staging copies imported into n8n-james

Job `n8n-import-workflows` mounts these two files and runs
`n8n import:workflow --separate --input=/workflows --activeState=false`.
The staging n8n namespace is `n8n-james`. Workflows stay inactive.

`command-router-cursor-webhook.json` still has
`<REDACTED: Cursor automation webhook id>` in `parameters.url` on both HTTP
send nodes. The staging Cursor automation webhook (Secret
`n8n-command-router-to-cursor-staging-routine-webhook`, keys `url` and
`token`) is applied inside n8n by a one-off Job, or in the n8n editor, before
activating that workflow. Do not commit the URL. Re-running the import Job
restores the placeholder, so apply the URL again afterwards.

`command-router-bluebubbles.json` is the staging copy of the command router.
`parameters.url` on `HTTP Send extinct response` and
`HTTP Send extinct response1` is
`http://bluebubbles-mock.bluebubbles-mock.svc.cluster.local:1234/api/v1/message/text`.
That Service is the mock in namespace `bluebubbles-mock`. The workflow stays
inactive until someone turns it on in the editor. Egress from n8n is allowed
only to that Service on port 1234.
