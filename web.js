// Which links the web panel takes, and what the address box means. No Electron here, so it can be tested.
const SEARCH = 'https://www.google.com/search?q=';
const parts = (address) => {
  try { return new URL(address); } catch { return null; }
};

export const isPage = (address) => /^https?:$/.test(parts(address)?.protocol || '');

// A sign-in has to stay a small window of its own, because it talks back to the page that opened it.
const SIGN_IN = ['accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com', 'login.live.com', 'auth.openai.com'];
const isSignIn = (url) => SIGN_IN.includes(url.hostname)
  || (url.hostname === 'github.com' && /^\/(login|session|sessions|apps|settings\/installations)(\/|$)/.test(url.pathname));

// A page asked for a new window: a link meant for a new tab goes to the web panel, a pop-up stays a pop-up.
export const opensInPanel = (address, disposition) => isPage(address) && /-tab$/.test(disposition) && !isSignIn(parts(address));

// The graph panel is about to leave one page for another. Only a step away from Twilite is taken over, and never the
// ones Twilite itself makes (GitHub sign-in, checkout). Once away on such a page, its own steps are left alone.
export const leavesGraph = (from, to, homes) => {
  const url = parts(to);
  if (!url || !isPage(to) || !homes.includes(parts(from)?.origin)) return false;
  return !homes.includes(url.origin) && !isSignIn(url) && url.hostname !== 'github.com' && !url.hostname.endsWith('.stripe.com');
};

// What was typed in the address box: an address, or else words to search for.
export const addressFor = (typed) => {
  const text = String(typed || '').trim();
  if (!text) return '';
  if (/^https?:\/\//i.test(text)) return text;
  if (!/\s/.test(text) && /^(localhost(:\d+)?|[^/?#]+\.[a-z]{2,}(:\d+)?)([/?#]|$)/i.test(text)) return `https://${text}`;
  return `${SEARCH}${encodeURIComponent(text)}`;
};

// What the app calls itself to sites. Electron's own name in the browser string is what Google and some other sign-in pages
// refuse ("this browser may not be secure"), so every panel presents as the plain Chromium it is.
export const plainAgent = (agent) => String(agent || '').replace(/\s+(Electron|twilite-desktop|Twilite)\/\S+/gi, '').trim();

// Twilite's own "Connect GitHub" step goes out to GitHub and comes back with the sign-in. It is done in the web panel, which is a whole
// browser, and not in the graph panel; both share one sign-in store, so the graph only has to be reloaded afterwards.
export const startsGitHubSignIn = (from, to, homes) => {
  const url = parts(to);
  return Boolean(url) && isPage(to) && homes.includes(parts(from)?.origin) && homes.includes(url.origin) && /^\/api\/github\/login\/?$/.test(url.pathname);
};

// The web panel is back on Twilite itself (not on one of its /api steps): the sign-in has finished.
export const backOnTwilite = (to, homes) => {
  const url = parts(to);
  return Boolean(url) && isPage(to) && homes.includes(url.origin) && !url.pathname.startsWith('/api/');
};
