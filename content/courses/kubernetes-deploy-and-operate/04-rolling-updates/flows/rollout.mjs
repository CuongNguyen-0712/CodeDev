const old = [1, 2, 3, 4, 5, 6].map((n) => `o${n}`);
const fresh = [1, 2, 3, 4, 5, 6].map((n) => `n${n}`);

export default {
    title: "A rolling update, one pod at a time",
    keep: [...old, ...fresh, "Deployment"],
    nodes: [{ id: "deploy", kind: "service", label: "Deployment", icon: "repeat", at: [3, 3] }],
    links: [
        { from: "deploy", to: "oldrs", kind: "job", label: "scale down" },
        { from: "deploy", to: "newrs", kind: "job", label: "scale up" },
    ],
    rows: [
        { id: "oldrs", label: "old ReplicaSet", tone: "muted", at: [1, 1], dir: "+x", size: 6 },
        { id: "newrs", label: "new ReplicaSet", tone: "event", at: [4, 4], dir: "+x", size: 6 },
    ],
    items: [...old, ...fresh].map((id) => ({ id, label: id })),
    steps: [
        { caption: "The api runs 6 old pods, all ready. maxSurge is 1 and maxUnavailable is 0.",
          add: ["deploy"], connect: ["deploy-oldrs", "deploy-newrs"],
          beats: old.map((item) => ({ push: { row: "oldrs", item } })) },
        { caption: "The new image creates a new ReplicaSet and surges one pod: 7 pods exist, only the 6 old ones are available.",
          beats: [{ push: { row: "newrs", item: "n1" } }, { mark: { item: "n1", state: "work", label: "starting" } }] },
        { caption: "The new pod passes readiness and stays ready for minReadySeconds (10): it is available, so 7 are available.",
          beats: [{ mark: { item: "n1", state: "ok", label: "available" } }] },
        { caption: "Only now does an old pod go: 6 available, never fewer.",
          beats: [{ pop: { row: "oldrs" } }] },
        { caption: "The same cycle repeats: surge one new pod, wait until it is available, remove one old pod.",
          beats: ["n2", "n3", "n4", "n5", "n6"].flatMap((item) => [{ push: { row: "newrs", item } }, { pop: { row: "oldrs" } }]) },
        { caption: "The old ReplicaSet is at 0 and the new one at 6/6. It stays as a revision for kubectl rollout undo.",
          beats: [{ mark: { item: "n6", state: "ok", label: "6/6 available" } }] },
    ],
};
