/**
 * Headers that mimic a real browser so olx.ba serves the same HTML/SSR as a normal visit.
 * Server-side fetch from Next.js acts as a proxy (your backend calls OLX, not the client).
 */
export const OLX_ORIGIN = "https://olx.ba";

/** Shared with Playwright so the headless browser matches the fetch client. */
export const OLX_BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function olxBrowserHeaders(): HeadersInit {
  return {
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "bs-BA,bs;q=0.9,hr;q=0.8,en-US;q=0.7,en;q=0.6",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
    "Upgrade-Insecure-Requests": "1",
    Referer: `${OLX_ORIGIN}/`,
    "User-Agent": OLX_BROWSER_USER_AGENT,
  };
}
