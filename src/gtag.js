/**
 * Google tag, shared with the author's other sites and loaded only on the live
 * site, only once the page has finished loading and the browser is idle, and as
 * an async script, so it never slows the first view. When the script is blocked
 * or fails, nothing else on the page changes.
 *
 * Only page views are counted. No GitHub username, repository name, cluster
 * label, or profile data is ever sent to the tag.
 *
 * An empty ``GTAG_ID`` turns it off. It never starts on the token page
 * (``private.html``), which loads no third-party script.
 */

/** Google Analytics measurement ID, shared with the author's other sites. Empty disables the tag. */
export const GTAG_ID = "G-F4TYWWTYBS";

/** Host of the live site. Previews, local runs and tests send nothing. */
export const LIVE_HOST = "dohaison.github.io";

/** Path end of the token page, where the tag never starts. */
export const PRIVATE_PAGE = "private.html";

/**
 * True on the token page, found by its path or its ``data-access`` marker.
 */
export function isPrivatePage(win, doc) {
  const path = String(win?.location?.pathname || "");
  return path.endsWith(`/${PRIVATE_PAGE}`) || doc?.documentElement?.dataset?.access === "private";
}

/** Settings sent with ``config`` for no Google signals and no ad personalization. */
export const TAG_CONFIG = Object.freeze({
  allow_google_signals: false,
  allow_ad_personalization_signals: false,
});

/**
 * Start the Google tag when running on the live host.
 *
 * Parameters
 * ----------
 * win
 *     The window object.
 * doc
 *     The document object.
 * id
 *     Measurement ID. Empty means no tag.
 *
 * Returns
 * -------
 * True when the tag was queued to load, false when nothing was done.
 */
export function startTag(win, doc, id = GTAG_ID) {
  try {
    if (!id || !/^G-[A-Z0-9]+$/.test(id) || win.location.hostname !== LIVE_HOST) return false;
    if (isPrivatePage(win, doc)) return false;
    win.dataLayer = win.dataLayer || [];
    win.gtag = function gtag() {
      win.dataLayer.push(arguments);
    };
    win.gtag("js", new Date());
    win.gtag("config", id, { ...TAG_CONFIG });
    const inject = () => {
      const script = doc.createElement("script");
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
      // A blocked or failed load only leaves the queue unsent.
      script.onerror = () => script.remove();
      doc.head.appendChild(script);
    };
    const later = () => {
      if (typeof win.requestIdleCallback === "function") win.requestIdleCallback(inject, { timeout: 4000 });
      else win.setTimeout(inject, 1500);
    };
    if (doc.readyState === "complete") later();
    else win.addEventListener("load", later, { once: true });
    return true;
  } catch (error) {
    return false;
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") startTag(window, document);
