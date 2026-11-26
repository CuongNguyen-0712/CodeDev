'use client';

import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';

import { scrubAnalyticsUrl } from '@/lib/analyticsUrl';

// Drops the event when the URL cannot be parsed, so no unfiltered URL is ever sent.
function beforeSend(event) {
  const url = scrubAnalyticsUrl(event.url);
  return url ? { ...event, url } : null;
}

/** Vercel Web Analytics and Speed Insights for learner pages (rendered only on Vercel). */
export default function VercelInsights() {
  return (
    <>
      <Analytics beforeSend={beforeSend} />
      <SpeedInsights beforeSend={beforeSend} />
    </>
  );
}
