export default {
    title: "Requests place pods, limits police them",
    keep: ["api1", "api2", "api3", "match", "pool-a-1", "Scheduler", "kernel", "OOMKilled, exit 137"],
    nodes: [
        { id: "scheduler", kind: "service", label: "Scheduler", icon: "search", at: [-1, 1] },
        { id: "kernel", kind: "service", label: "kernel", icon: "cpu", at: [5, 1] },
    ],
    rows: [
        { id: "pool", label: "pool-a-1", tone: "job", at: [3.5, 1], dir: "-x", size: 4 },
        { id: "pending", label: "Pending", tone: "muted", at: [3.5, 3], dir: "-x", size: 2 },
    ],
    items: ["api1", "api2", "api3", "match"].map((id) => ({ id, label: id })),
    links: [
        { from: "scheduler", to: "pool", kind: "job", label: "fits" },
        { from: "scheduler", to: "pending", kind: "job", label: "no fit" },
        { from: "kernel", to: "pool", kind: "event", label: "limits" },
    ],
    steps: [
        { caption: "The scheduler places a pod on a node only if the requests already there, plus this one, fit. It never reads live usage.",
          add: ["scheduler", "kernel"], connect: ["scheduler-pool", "scheduler-pending", "kernel-pool"] },
        { caption: "Each pod reserves its request: an api pod 250m CPU and 512Mi, courier-matcher 200m and 256Mi. Together that is 700m of 1930m CPU and 1280Mi of 3.3Gi: the node still has room.",
          beats: [{ push: { row: "pool", item: "api1", from: "scheduler" } }, { push: { row: "pool", item: "api2" } }, { push: { row: "pool", item: "match" } }] },
        { caption: "A pod stays Pending when its request is larger than what is left on the node, not when the node looks busy. Oversized requests, like ones copied from limits, fill a node on paper while kubectl top shows it half empty.",
          beats: [{ push: { row: "pending", item: "api3", from: "scheduler" } }, { mark: { item: "api3", state: "err", tone: "err" } }] },
        { caption: "A limit is enforced by the kernel. api1 goes over limits.memory: it is killed, reason OOMKilled, exit code 137, and restarted.",
          send: { from: "kernel", to: "pool", kind: "evt" }, effect: { node: "kernel", state: "err", label: "OOMKilled, exit 137" },
          mark: { item: "api1", state: "err", tone: "err" } },
        { caption: "A container at limits.cpu is throttled instead: slower, never killed.",
          effect: { node: "kernel", state: "work", label: "CPU throttled" }, mark: { item: "api2", state: "work", label: "throttled" } },
    ],
};
