/**
 * Holds the Mode B token in one module variable for this tab only.
 *
 * Never written to localStorage, sessionStorage, cookies, the URL or the
 * console. A reload or ``forgetToken()`` drops it.
 */

let heldToken = "";

/** Keep a token in memory. Empty or non-string input clears it. */
export function holdToken(value) {
  heldToken = typeof value === "string" ? value.trim() : "";
}

/** Return the held token, or an empty string. */
export function heldTokenValue() {
  return heldToken;
}

/** True when a token is held. */
export function hasToken() {
  return heldToken !== "";
}

/** Drop the held token. */
export function forgetToken() {
  heldToken = "";
}
