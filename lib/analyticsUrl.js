export const SCRUBBED_QUERY_PARAMS = ["token", "secret", "code", "email"];

/**
 * URL to report to Vercel Web Analytics / Speed Insights: secret query params (any letter case) and
 * the hash removed before the URL leaves the browser
 * (docs/superpowers/specs/2026-11-26-vercel-analytics-speed-insights-design.md).
 * Returns null for an unparsable URL, so the event is dropped rather than sent unfiltered.
 */
export function scrubAnalyticsUrl(url) {
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }
    for (const key of [...parsed.searchParams.keys()]) {
        if (SCRUBBED_QUERY_PARAMS.includes(key.toLowerCase())) parsed.searchParams.delete(key);
    }
    parsed.hash = "";
    return parsed.href;
}
