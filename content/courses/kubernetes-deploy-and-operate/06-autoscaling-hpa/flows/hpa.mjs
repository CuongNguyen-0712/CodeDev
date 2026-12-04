const pod = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => `p${a + i}`);
const add = (ids) => ids.map((item) => ({ push: { row: "pods", item, from: "deploy" } }));

export default {
    title: "How the HPA sizes the api",
    keep: ["HPA", "Deployment", ...pod(1, 11)],
    nodes: [
        { id: "hpa", kind: "service", label: "HPA", icon: "clock", at: [0, 1] },
        { id: "deploy", kind: "service", label: "Deployment", icon: "server", at: [2, 3] },
    ],
    rows: [{ id: "pods", label: "api pods", tone: "job", at: [4, 3], dir: "+x", size: [4, 3] }],
    items: pod(1, 11).map((id) => ({ id, label: id })),
    links: [
        { from: "hpa", to: "deploy", kind: "job", label: "replicas" },
        { from: "deploy", to: "pods", kind: "event", label: "pods" },
    ],
    steps: [
        { caption: "The api runs 3 pods. The HPA keeps minReplicas 3 and maxReplicas 12.",
          add: ["hpa", "deploy"], connect: ["hpa-deploy", "deploy-pods"], beats: add(pod(1, 3)) },
        { caption: "The 11:00 peak: the 3 pods use 240% of their CPU request against a 70% target. Every 15 seconds the HPA computes ceil(3 x 240 / 70) = 11.",
          effect: { node: "hpa", state: "work", label: "wants 11 pods" } },
        { caption: "The scaleUp policy allows at most double per minute: 3 pods become 6.",
          beats: add(pod(4, 6)) },
        { caption: "The next minute the HPA goes from 6 to 11, where utilization is 65% of the request, inside the 10% tolerance around 70%.",
          beats: [...add(pod(7, 11)), { effect: { node: "hpa", state: "ok", label: "65%/70%: keep 11" } }] },
        { caption: "The peak passes and CPU dips. The scaleDown window of 300 seconds makes the HPA use the highest recommendation of the last 5 minutes, so no pod is removed.",
          effect: { node: "hpa", state: "work", label: "highest of 5 min" }, hold: { row: "pods", label: "kept" } },
        { caption: "After 5 calm minutes the highest recommendation is lower, and the extra pods are removed back toward 3. A window of 0 would have followed every dip and flapped.",
          beats: Array.from({ length: 8 }, () => ({ pop: { row: "pods" } })) },
    ],
};
