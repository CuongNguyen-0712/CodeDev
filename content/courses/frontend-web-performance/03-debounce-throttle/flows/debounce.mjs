const keys = [100, 220, 330, 450, 900, 1000, 1100, 1550];
const calls = [100, 900, 1550];

export default {
    type: "timeline",
    title: "Debounce and throttle",
    keep: ["debounce", "throttle"],
    span: 2000,
    tick: 500,
    lanes: [
        { id: "keys", label: "keys", tone: "http" },
        { id: "debounce", label: "debounce", tone: "sql" },
        { id: "throttle", label: "throttle", tone: "event" },
    ],
    events: [
        ...keys.map((at) => ({ lane: "keys", at })),
        ...[750, 1400, 1850].map((at) => ({ lane: "debounce", at, state: "ok", label: "API call" })),
        ...calls.map((at) => ({ lane: "throttle", at, state: "ok" })),
    ],
    timers: [{ lane: "debounce", ms: 300, resetBy: "keys", label: "wait" }],
    spans: [[100, 500], [900, 1300], [1550, 1950]].map(([from, to]) => ({ lane: "throttle", from, to, label: "locked" })),
    skips: keys.filter((at) => !calls.includes(at)).map((at) => ({ lane: "throttle", at })),
    steps: [
        { caption: "The user types four keys in a row.", until: 450 },
        { caption: "Debounce restarts its timer on every key; 300 ms of quiet, then one call.", until: 900 },
        { caption: "A second burst, from 900 ms. Debounce is still waiting, because the key at 1100 ms restarted its timer. Throttle called at the first key and ignored the next two.", until: 1300 },
        { caption: "Debounce answered each burst with one call, 300 ms after the last key. Throttle also called 3 times, but at the first key of each burst. 8 keys, 3 calls each.", until: 2000 },
    ],
};
