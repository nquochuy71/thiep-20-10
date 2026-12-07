import {
  createIcons,
  Sparkles,
  CalendarClock,
  Cake,
  Clock,
  ArrowUpRight,
  LayoutGrid,
  Dices,
  LockKeyhole,
} from 'lucide';
import { getMenuItems } from './menuData.js';
import { removeLegacySession, signOut, watchPublicSession } from '../auth/client.js';
import './fullscreen.js';

(() => {
  'use strict';

  const menuGrid = document.getElementById('menuGrid');
  const account = document.getElementById('hubAccount');

  function renderMenu(signedIn = false) {
    if (!menuGrid) return;
    const items = getMenuItems(Date.now());
    menuGrid.innerHTML = '';

    for (const item of items) {
      const card = document.createElement('a');
      card.className = `menu-card theme-${item.theme}`;
      card.href = item.href;
      card.setAttribute('aria-label', item.ariaLabel || item.title);

      const top = document.createElement('div');
      top.className = 'card-top';

      const badge = document.createElement('span');
      badge.className = 'card-badge';
      if (item.requiresAuth && !signedIn) {
        const lock = document.createElement('i');
        lock.setAttribute('data-lucide', 'lock-keyhole');
        lock.setAttribute('aria-hidden', 'true');
        badge.append(lock, 'Đăng nhập');
      } else badge.textContent = item.badge;

      const arrow = document.createElement('span');
      arrow.className = 'card-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      const arrowIcon = document.createElement('i');
      arrowIcon.setAttribute('data-lucide', 'arrow-up-right');
      arrow.appendChild(arrowIcon);

      top.append(badge, arrow);

      const center = document.createElement('div');
      center.className = 'card-center';

      const iconWrap = document.createElement('div');
      iconWrap.className = 'card-icon-wrap';
      iconWrap.setAttribute('aria-hidden', 'true');
      const mainIcon = document.createElement('i');
      mainIcon.setAttribute('data-lucide', item.icon);
      iconWrap.appendChild(mainIcon);
      center.appendChild(iconWrap);

      const bottom = document.createElement('div');
      bottom.className = 'card-bottom';

      const title = document.createElement('h2');
      title.className = 'card-title';
      title.textContent = item.title;

      const sub = document.createElement('p');
      sub.className = 'card-sub';
      sub.textContent = item.subtitle;

      bottom.append(title, sub);
      card.append(top, center, bottom);
      menuGrid.appendChild(card);
    }

    createIcons({
      icons: {
        Sparkles,
        CalendarClock,
        Cake,
        Clock,
        ArrowUpRight,
        LayoutGrid,
        Dices,
        LockKeyhole,
      },
    });
  }

  renderMenu();
  removeLegacySession();

  watchPublicSession((signedIn) => {
    renderMenu(signedIn);
    if (!account) return;
    if (!signedIn) {
      const link = document.createElement('a');
      link.href = '/dang-nhap';
      link.textContent = 'Đăng nhập';
      account.replaceChildren(link);
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Đăng xuất';
    button.onclick = () => {
      button.disabled = true;
      void signOut().catch(() => {
        button.disabled = false;
        button.textContent = 'Thử đăng xuất lại';
      });
    };
    account.replaceChildren(button);
  });
})();
