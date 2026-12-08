export function isAppWindow() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
