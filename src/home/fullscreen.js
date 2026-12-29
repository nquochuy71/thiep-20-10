import { isAppWindow } from '../pwa/display.js';

const button = document.getElementById('hubFullscreen');
const root = document.documentElement;
const enter = root.requestFullscreen ?? root.webkitRequestFullscreen;
const exit = document.exitFullscreen ?? document.webkitExitFullscreen;

if (button && !isAppWindow() && ['quochuy9.id.vn', 'www.quochuy9.id.vn'].includes(location.hostname) && enter && exit) {
  const isFullscreen = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const update = () => {
    button.textContent = isFullscreen() ? 'Thu nhỏ' : 'Toàn màn hình';
    button.setAttribute('aria-pressed', String(isFullscreen()));
  };
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      if (isFullscreen()) await exit.call(document);
      else await enter.call(root);
    } catch { /* Some browsers disable fullscreen. */ }
    update();
  });
  document.addEventListener('fullscreenchange', update);
  document.addEventListener('webkitfullscreenchange', update);
}
