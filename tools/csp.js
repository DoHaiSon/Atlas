// Content-Security-Policy per page, injected at build time by vite.config.js.

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://www.googletagmanager.com",
  "style-src 'self'",
  "img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com",
  "connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://gist.githubusercontent.com https://cdn.jsdelivr.net https://data.jsdelivr.com https://huggingface.co https://*.hf.co https://*.google-analytics.com https://*.googletagmanager.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Token page: no third-party script, and only GitHub's API may be called. */
export const PRIVATE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://api.github.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** CSP for a page file name. */
export function cspFor(file) {
  return String(file || "").endsWith("private.html") ? PRIVATE_CSP : CSP;
}

/** Insert the page's CSP meta tag after the charset tag. */
export function injectCsp(html, ctx) {
  const csp = cspFor(ctx?.filename || ctx?.path);
  return html.replace(
    '<meta charset="utf-8">',
    `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`,
  );
}
