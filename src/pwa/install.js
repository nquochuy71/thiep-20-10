import { isAppWindow } from './display.js';

function manualInstructions() {
  const agent = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(agent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS) {
    return 'Mở trang này trong Safari. Chạm Chia sẻ → Thêm vào MH chính. Nếu có tùy chọn Mở dưới dạng ứng dụng web, hãy bật tùy chọn đó, rồi chạm Thêm.';
  }
  if (/Android/.test(agent)) {
    return 'Mở menu ⋮ của Chrome hoặc trình duyệt trên điện thoại, rồi chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính.';
  }
  if (/Macintosh/.test(agent) && /Safari/.test(agent) && !/Chrome|Chromium|Edg/.test(agent)) {
    return 'Trong Safari, mở menu Tệp → Thêm vào Dock (Add to Dock). Bạn sẽ mở được ứng dụng từ Dock.';
  }
  return 'Trong Chrome hoặc Edge, dùng biểu tượng cài đặt cạnh thanh địa chỉ hoặc mở menu trình duyệt và chọn Cài đặt trang web dưới dạng ứng dụng.';
}

export function createInstallControl() {
  const button = document.querySelector('#hubInstall');
  const dialog = document.querySelector('#hubInstallDialog');
  const instructions = document.querySelector('#hubInstallInstructions');
  const status = document.querySelector('#hubInstallStatus');
  let deferredPrompt = null;
  let signedIn = false;
  let installedThisVisit = false;

  function update() {
    button.hidden = !signedIn || installedThisVisit || isAppWindow();
    if (button.hidden && dialog.open) dialog.close();
    status.hidden = !signedIn || !installedThisVisit || isAppWindow();
    if (!status.hidden) status.textContent = 'Đã cài Thiệp & Tiện ích.';
  }

  function markInstalled() {
    installedThisVisit = true;
    deferredPrompt = null;
    update();
  }

  async function showManualInstructions() {
    // Make the browser menu reachable if the site is currently fullscreen.
    const exit = document.exitFullscreen ?? document.webkitExitFullscreen;
    if (exit && (document.fullscreenElement || document.webkitFullscreenElement)) {
      try { await exit.call(document); }
      catch { /* The browser can still exit fullscreen manually. */ }
    }
    if (button.hidden) return;
    instructions.textContent = manualInstructions();
    if (!dialog.open) dialog.showModal();
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
  });
  window.addEventListener('appinstalled', markInstalled);
  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', update);

  button.addEventListener('click', async () => {
    if (button.hidden || button.disabled) return;
    if (!deferredPrompt) {
      await showManualInstructions();
      return;
    }

    const prompt = deferredPrompt;
    deferredPrompt = null;
    button.disabled = true;
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') markInstalled();
    } catch {
      await showManualInstructions();
    } finally {
      button.disabled = false;
    }
  });

  return {
    setSignedIn(value) {
      signedIn = value;
      update();
    },
  };
}
