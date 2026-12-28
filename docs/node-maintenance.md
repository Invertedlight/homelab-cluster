# Node maintenance and SMS alerts

Last updated: 2026-12-28

kube-prometheus-stack sends every firing alert to the Alertmanager receiver `sms` (`alertmanager-to-cursor-sms-routine-webhook`, a Cursor automation that texts; it is not n8n). Planned work on one node, such as a kernel reboot or the skynet-wrk-04 battery swap, makes that node NotReady and then pages the follow-on alerts that a drain and reboot produce.

Mark the node with the label `maintenance=true` before the work. Alertmanager then inhibits the alerts below. Default `group_by`, `group_wait`, `group_interval`, `repeat_interval`, and `send_resolved` are unchanged. `global.resolve_timeout` is 10 minutes so a Prometheus or Alertmanager restart during drain does not resolve-and-refire before the inhibit sources return. With no node labeled, every alert is delivered as it is today, aside from that longer resolve hold.

The same inhibit rules apply on production (`skynet`) and staging (`vm-staging`). Staging has no Garage, so it has no `GarageNodeInMaintenance` source. Staging etcd default rules are currently disabled; the control-plane inhibit is still installed so a later etcd scrape matches skynet.

The label is the marker, and it does not cordon or drain the node. Cordon still controls scheduling. kured cordons a node for its own Sunday reboot. That cordon is not this label. A kured reboot that is Ready again within 10 minutes does not send `NodeDown`. One that is still NotReady after 10 minutes does, as a maintenance-failure page. The Sunday window is not itself a mute. Details are in [node-reboot-alerts.md](node-reboot-alerts.md). Set `maintenance=true` only for work you intend to mute, and leave it off for the kured window. A kured cordon must not become a cluster-wide mute.

## Mark and unmark

The value has to be the string `true`. `maintenance=false` does not mute. kube-state-metrics exports the key because the kube-prometheus-stack HelmRelease allowlists `nodes=[maintenance]` onto `kube_node_labels` as `label_maintenance`.

Apply the label before cordon, drain, or power-off. `NodeInMaintenance` has no `for` delay. Confirm it is firing in Alertmanager, then wait at least 2 minutes before cordon or drain. `NodeDown` waits 2 minutes and `etcdNoLeader` waits 1 minute, so draining immediately after the label can page before inhibition is in place. Staging scrape and evaluation intervals are 60 seconds, so the confirm step matters more there than the old "about a minute" estimate.

```bash
kubectl label node skynet-wrk-04 maintenance=true

# confirm the source alert is firing (pod ordinal is usually 0)
kubectl -n monitoring exec sts/alertmanager-kube-prometheus-stack-alertmanager -c alertmanager -- \
  amtool --alertmanager.url=http://localhost:9093 alert query alertname=NodeInMaintenance

# wait at least 2 minutes after the source is visible, then:
kubectl cordon skynet-wrk-04
kubectl drain skynet-wrk-04 --ignore-daemonsets --delete-emptydir-data
```

On vm-staging, use the staging node name (`staging-wrk-01`, `staging-cp-01`, and so on) and the staging kubeconfig. The Alertmanager StatefulSet name is the same.

Garage on `skynet-wrk-02`, `skynet-wrk-03`, and `skynet-wrk-04` uses local-path PVCs. Drain will not move those pods, and this procedure does not delete PVCs. The garage alerts in the table below are inhibited while that node stays labeled.

Do the work, power the node on, and wait until it is Ready. Uncordon, wait at least 5 minutes for restarted pods, scrapes, Prometheus, and Alertmanager to settle, then remove the label. `NodeInMaintenance`, `GarageNodeInMaintenance`, and `ControlPlaneNodeInMaintenance` keep firing for 15 minutes after the label is gone (`keep_firing_for: 15m` on Prometheus 3.x). That holdover covers late replica alerts and Alertmanager re-notify after a monitoring pod restart. Removing the label while the node is still NotReady, or immediately after uncordon, used to let the same alerts notify again.

```bash
kubectl get node skynet-wrk-04
kubectl uncordon skynet-wrk-04
# wait at least 5 minutes for workloads and monitoring to settle
kubectl label node skynet-wrk-04 maintenance-
```

`maintenance-` deletes the label. Inhibition continues for the 15 minute `keep_firing_for` holdover, then alerting is back. An alert that was inhibited for the whole window and then resolved does not send a resolved text. An alert that is still firing when the holdover ends notifies under the normal route.

If the drained node hosted Prometheus or Alertmanager, wait until those pods are Ready and `NodeInMaintenance` is visible again before removing the label. Production Alertmanager has no PVC, so a restart also drops in-memory silences. Staging Alertmanager keeps silences on a 2Gi local-path-workers claim.

To mark a node that already has the label, add `--overwrite`.

For a rolling reboot of every node, finish one node through uncordon, settle, and unmark before labeling the next. Leave `maintenance=true` off every node that is not the one currently being worked.

## What is muted

`NodeInMaintenance`, `GarageNodeInMaintenance`, and `ControlPlaneNodeInMaintenance` are routed to the null receiver. They do not text, and they do not repeat. They have to stay firing for inhibition to work.

| While this source is firing | SMS inhibited |
| --- | --- |
| `NodeInMaintenance` for that node | Any other alert that already has the same `node` label. This includes `KubeNodeNotReady`, `KubeNodeUnreachable`, `KubeNodeReadinessFlapping`, and `NodeDown`. |
| `NodeInMaintenance` for any node | Nodeless drain and restart alerts: `TargetDown`, `KubeDaemonSetMisScheduled`, `KubeDaemonSetRolloutStuck`, `KubeDaemonSetNotScheduled`, `KubePodNotReady`, `KubePodCrashLooping`, `KubeDeploymentGenerationMismatch`, `KubeDeploymentReplicasMismatch`, `KubeDeploymentRolloutStuck`, `KubeStatefulSetReplicasMismatch`, `KubeStatefulSetGenerationMismatch`, `KubeStatefulSetUpdateNotRolledOut`, `KubeContainerWaiting`, `KubeHpaReplicasMismatch`, `KubePdbNotEnoughHealthyPods`, `FluxControllerDown`, `PrometheusNotConnectedToAlertmanagers`, `PrometheusErrorSendingAlertsToSomeAlertmanagers`, `PrometheusErrorSendingAlertsToAnyAlertmanager`, `PrometheusNotificationQueueRunningFull`, `PrometheusMissingRuleEvaluations`, `AlertmanagerFailedToSendAlerts`, `AlertmanagerClusterFailedToSendAlerts`, `AlertmanagerClusterDown`, `AlertmanagerClusterCrashlooping`, `ConfigReloaderSidecarErrors`. These series have no node label, so one marked node mutes that alert name for the whole cluster until 15 minutes after the label is removed. |
| `ControlPlaneNodeInMaintenance` (`skynet-cp-01`..`03` or `staging-cp-01`..`03`) | `etcdMembersDown`, `etcdInsufficientMembers`, `etcdNoLeader`, `etcdHighNumberOfLeaderChanges`, `etcdMemberCommunicationSlow`, `etcdHighNumberOfFailedProposals`, `etcdHighNumberOfFailedGRPCRequests`, `etcdGRPCRequestsSlow`, `KubeClientErrors`, `KubeAPIDown`, `KubeAPIInstanceUnreachable`, `KubeAggregatedAPIDown`, `KubeAggregatedAPIErrors`. Worker maintenance does not mute these. |
| `GarageNodeInMaintenance` (`skynet-wrk-02`, `skynet-wrk-03`, or `skynet-wrk-04` only) | `GarageClusterUnhealthy`, `GarageStorageNodesDegraded`, and `KubeStatefulSetReplicasMismatch` for StatefulSet `garage` in namespace `garage`. |

`KubeDaemonSetNotScheduled` is included with the two DaemonSet alerts from the wrk-04 outage because it is the same scheduling failure (desired pods versus pods actually scheduled) and it also has no node label.

Maintenance of a worker does not mute the etcd and API rows. Maintenance of a control-plane node or `skynet-wrk-01` does not mute the garage rows. Those nodes are not in the Garage node affinity. The affinity list is duplicated in `GarageNodeInMaintenance`; if Garage moves, update `monitoring/configs/skynet/kube-prometheus-stack/node-maintenance-alerts.yaml` to match `infrastructure/controllers/base/garage/statefulset.yaml`. Control-plane membership comes from `kube_node_role{role="control-plane"}`.

These keep notifying during maintenance:

- Flux source and reconciliation alerts (`FluxSourceNotReady`, `FluxReconciliationFailed`, `FluxResourceSuspended`)
- backup, cloudflared, CloudNativePG, and Longhorn backup alerts
- `GarageMetricsMissing` and `GarageDiskLow` (no Garage metrics at all, or a disk filling up, which one down storage node does not by itself excuse)
- etcd disk and quota alerts (`etcdDatabaseQuotaLowSpace`, `etcdExcessiveDatabaseGrowth`, `etcdDatabaseHighFragmentationRatio`, `etcdHighFsyncDurations`, `etcdHighCommitDurations`)
- `KubeJobFailed` and `KubeJobNotCompleted`
- node-exporter alerts that carry `instance` and not `node` (disk, clock, network). A powered-off node stops exporting those series; `TargetDown` is the scrape-down page, and that one is inhibited

A real failure of one of the cluster-wide muted names on an unmarked node is hidden for as long as any node stays labeled, plus the 15 minute holdover. Use the label only for the node you are working, and remove it after the settle wait.

## Mac mini silence helper

`~/bin/maint-silence.sh` on the skynet Mac mini is the existing `amtool` silence helper. Use the node label for node work: it lasts until you remove it, plus the 15 minute holdover, and does not depend on picking a duration. Use the script for a timed silence that these inhibit rules do not cover. Leave `NodeInMaintenance`, `GarageNodeInMaintenance`, and `ControlPlaneNodeInMaintenance` unsilenced. The null route already keeps them off the phone, and they have to remain active to inhibit.

## Tests

```bash
python3 monitoring/configs/skynet/kube-prometheus-stack/tests/test-node-maintenance-rules.py
```

The runner copies each cluster's PrometheusRule `spec` into a temp rules file, so the test cannot drift from the CR. Cases cover worker versus control-plane versus Garage sources, `maintenance=false` not firing, and `keep_firing_for` holding the source for 15 minutes after the label series clears.
