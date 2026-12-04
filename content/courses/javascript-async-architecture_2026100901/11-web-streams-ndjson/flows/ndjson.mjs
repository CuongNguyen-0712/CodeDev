export default {
    title: "Chunks split anywhere, rows come out whole",
    keep: ["Export API", "TextDecoder", "NDJSON parser", "Preview"],
    nodes: [
        { id: "api", kind: "service", label: "Export API", icon: "server", at: [0, 3] },
        { id: "decoder", kind: "service", label: "TextDecoder", icon: "search", at: [2, 3] },
        { id: "parser", kind: "service", label: "NDJSON parser", icon: "cpu", at: [4, 3] },
        { id: "preview", kind: "actor", label: "Preview", at: [6, 3] },
    ],
    links: [
        { from: "api", to: "decoder", kind: "http", label: "bytes" },
        { from: "decoder", to: "parser", kind: "event", label: "text" },
        { from: "parser", to: "preview", kind: "event", label: "rows" },
    ],
    steps: [
        { caption: "fetch resolves at the headers. The body is a stream of Uint8Array chunks that fills while the download continues.",
          add: ["api", "decoder", "parser", "preview"], connect: ["api-decoder", "decoder-parser", "parser-preview"] },
        { caption: "A chunk ends in the middle of a character such as é. The decoder keeps the incomplete bytes for the next chunk.",
          send: { from: "api", to: "decoder", kind: "evt" }, effect: { node: "decoder", state: "work", label: "holds half of é" } },
        { caption: "The text ends in the middle of a row. The parser keeps only the text after the last newline in its buffer.",
          send: { from: "decoder", to: "parser", kind: "evt" }, effect: { node: "parser", state: "work", label: "holds a partial line" } },
        { caption: "The next chunk completes the line, so the row comes out whole as soon as its newline arrives.",
          beats: [
              { send: { from: "api", to: "decoder", kind: "evt" }, effect: { node: "decoder", state: "ok", label: "é complete" } },
              { send: { from: "decoder", to: "parser", kind: "evt" }, effect: { node: "parser", state: "ok", label: "1 whole row" } },
              { send: { from: "parser", to: "preview", kind: "evt" }, effect: { node: "preview", state: "recv", label: "row received" } },
          ] },
        { caption: "A slow consumer simply reads less often. Queues fill, pull() is not called, and the slowdown travels back toward the server.",
          effect: { node: "preview", state: "work", label: "reads slowly" } },
    ],
};
