import { isAppWindow } from '../pwa/display.js';

const storageKey = 'thiep-feature-fullscreen';

function featurePath(pathname) {
  return pathname.replace(/\/(?:index\.html)?$/, '').replace(/\.html$/, '');
}

export function armFeatureFullscreen(menu) {
  if (isAppWindow()) return;
  menu.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey ||
        event.metaKey || event.shiftKey || event.altKey || link.target || link.origin !== location.origin) return;
    try {
      sessionStorage.setItem(storageKey, featurePath(link.pathname));
    } catch { /* Navigation still works when storage is unavailable. */ }
  });
}

export function enterFeatureFullscreenOnInteraction() {
  try {
    if (sessionStorage.getItem(storageKey) !== featurePath(location.pathname)) return;
    sessionStorage.removeItem(storageKey);
  } catch { return; }

  if (isAppWindow()) return;
  const root = document.documentElement;
  const enter = root.requestFullscreen ?? root.webkitRequestFullscreen;
  if (!enter || (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) === false) return;

  // A new document needs its own user gesture. Leave the original click intact.
  window.addEventListener('click', function onFirstClick(event) {
    if (!event.isTrusted || event.target.closest?.('button, input, label, select, textarea, summary, dialog, [contenteditable]')) return;
    window.removeEventListener('click', onFirstClick);
    const link = event.target.closest?.('a[href]');
    const leavesPage = link && (link.origin !== location.origin ||
      featurePath(link.pathname) !== featurePath(location.pathname) || link.search !== location.search);
    if (document.fullscreenElement || document.webkitFullscreenElement ||
        leavesPage || event.target.closest?.('[data-action="logout"], #fullscreenBtn')) return;
    try { Promise.resolve(enter.call(root)).catch(() => {}); }
    catch { /* The browser may block fullscreen in the current context. */ }
  });
}
