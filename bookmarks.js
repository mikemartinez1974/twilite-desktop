// The saved pages. No Electron here, so it can be tested. A bookmark is { url, title }, newest first, one per address.
import { isPage } from './web.js';

const MAX = 200;
const same = (a, b) => String(a).replace(/#.*$/, '').replace(/\/$/, '') === String(b).replace(/#.*$/, '').replace(/\/$/, '');

// Whatever was read from the file, made safe to use.
export const clean = (saved) => {
  const list = [];
  for (const item of Array.isArray(saved) ? saved : []) {
    const url = typeof item?.url === 'string' ? item.url : '';
    if (!isPage(url) || list.some((have) => same(have.url, url))) continue;
    list.push({ url, title: typeof item.title === 'string' ? item.title.trim().slice(0, 200) : '' });
  }
  return list.slice(0, MAX);
};

export const has = (list, url) => list.some((item) => same(item.url, url));

export const add = (list, url, title = '') => (!isPage(url) || has(list, url) ? list : clean([{ url, title }, ...list]));

export const remove = (list, url) => list.filter((item) => !same(item.url, url));

export const toggle = (list, url, title = '') => (has(list, url) ? remove(list, url) : add(list, url, title));

// What a menu shows for one: its title, else the address without "https://".
export const labelFor = ({ url, title }, width = 48) => {
  const text = (title || String(url).replace(/^https?:\/\//i, '').replace(/\/$/, '')).replace(/\s+/g, ' ');
  return (text.length > width ? `${text.slice(0, width - 1)}…` : text).replaceAll('&', '&&'); // "&" would be taken as a menu shortcut
};
