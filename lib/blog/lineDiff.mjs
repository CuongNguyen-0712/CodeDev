/** Line diff via LCS. O(n*m) memory, hence the maxLines cap on each side. */
export function lineDiff(a, b, { maxLines = 3000 } = {}) {
    let x = a.split("\n");
    let y = b.split("\n");
    if (x.length > maxLines || y.length > maxLines) return [{ type: "too-large" }];
    // Trim common prefix/suffix so the table only covers the changed middle.
    let lo = 0;
    while (lo < x.length && lo < y.length && x[lo] === y[lo]) lo++;
    let hi = 0;
    while (hi < x.length - lo && hi < y.length - lo && x[x.length - 1 - hi] === y[y.length - 1 - hi]) hi++;
    const head = x.slice(0, lo).map((text) => ({ type: "same", text }));
    const tail = x.slice(x.length - hi).map((text) => ({ type: "same", text }));
    x = x.slice(lo, x.length - hi);
    y = y.slice(lo, y.length - hi);
    const n = x.length;
    const m = y.length;
    // Uint16Array holds lengths up to 65535, so maxLines must stay below 65536.
    // lcs[i][j] = LCS length of x[i..] and y[j..]
    const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
        }
    }
    const out = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (x[i] === y[j]) {
            out.push({ type: "same", text: x[i] });
            i++;
            j++;
        } else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ type: "del", text: x[i++] });
        else out.push({ type: "add", text: y[j++] });
    }
    while (i < n) out.push({ type: "del", text: x[i++] });
    while (j < m) out.push({ type: "add", text: y[j++] });
    return [...head, ...out, ...tail];
}
