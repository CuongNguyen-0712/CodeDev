export default {
    title: "A purchase saga, forward and back",
    keep: ["Checkout", "Payments", "Enrollments", "Entitlements", "saga_instances", "pay", "enroll", "grant"],
    nodes: [
        { id: "checkout", kind: "service", label: "Checkout", icon: "server", at: [3, 4], resource: { kind: "table", label: "saga_instances" } },
        { id: "pay", kind: "service", label: "Payments", icon: "wallet", at: [1, 1] },
        { id: "enroll", kind: "service", label: "Enrollments", icon: "repeat", at: [3, 1] },
        { id: "grant", kind: "service", label: "Entitlements", icon: "cpu", at: [5, 1] },
    ],
    links: [
        { from: "checkout", to: "pay", kind: "http", label: "pay", both: true },
        { from: "checkout", to: "enroll", kind: "http", label: "enroll", both: true },
        { from: "checkout", to: "grant", kind: "http", label: "grant", both: true },
    ],
    steps: [
        { caption: "The checkout saga runs pay, enroll, grant in order and saves where it is in saga_instances.",
          add: ["checkout", "pay", "enroll", "grant"], connect: ["checkout-pay", "checkout-enroll", "checkout-grant"] },
        { caption: "Step 1, pay: the payment is captured.",
          send: { from: "checkout", to: "pay", kind: "req" }, effect: { node: "pay", state: "ok", label: "charged" } },
        { caption: "Step 2, enroll: the enrollment is created.",
          send: { from: "checkout", to: "enroll", kind: "req" }, effect: { node: "enroll", state: "ok", label: "enrolled" } },
        { caption: "Example run, step 3, grant: the entitlement service refuses. The saga is saved as compensating before the first undo.",
          send: { from: "checkout", to: "grant", kind: "req" }, effect: { node: "grant", state: "err", label: "refused" } },
        { caption: "Compensation runs newest first: the enrollment becomes cancelled.",
          send: { from: "checkout", to: "enroll", kind: "req" }, effect: { node: "enroll", state: "ok", label: "cancelled" } },
        { caption: "Then the payment is refunded. The saga ends aborted, and the refund sits next to the charge in the history.",
          send: { from: "checkout", to: "pay", kind: "req" }, effect: { node: "pay", state: "ok", label: "refunded" } },
    ],
};
