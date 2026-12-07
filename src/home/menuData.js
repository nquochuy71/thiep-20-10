import { getCountdownSnapshot } from '../tet/lunar.js';

/**
 * Danh sách các thẻ menu trang chính (/).
 * Để thêm trang mới sau này, chỉ cần thêm 1 object vào mảng MENU_ITEMS
 * và định nghĩa theme màu tương ứng trong src/home/style.css.
 */
export function getMenuItems(nowEpochMs = Date.now()) {
  const tetSnap = getCountdownSnapshot(nowEpochMs);
  const nextDays = Math.min(tetSnap.solar.remaining.days, tetSnap.lunar.remaining.days);

  return [
    {
      id: 'tro-choi-tet',
      title: 'Trò chơi ngày Tết',
      subtitle: 'Lô tô 50 số · Chơi cùng nhau',
      badge: 'Lô tô',
      href: '/tro-choi-tet',
      icon: 'dices',
      theme: 'games',
      requiresAuth: true,
      ariaLabel: 'Mở Trò chơi ngày Tết',
    },
    {
      id: 'dem-nguoc-tet',
      title: 'Đếm ngược Tết',
      subtitle: 'Tết Tây & Tết Ta',
      badge: `Còn ${nextDays} ngày`,
      href: '/dem-nguoc-tet',
      icon: 'calendar-clock',
      theme: 'tet',
      requiresAuth: true,
      ariaLabel: 'Mở trang Đếm ngược Tết Tây và Tết Ta',
    },
    {
      id: 'sinh-nhat',
      title: 'Sinh nhật',
      subtitle: 'Thiệp Platinum & Gold',
      badge: 'Tạo thiệp',
      href: '/sinh-nhat',
      icon: 'cake',
      theme: 'birthday',
      ariaLabel: 'Mở trang Thiệp Sinh nhật Platinum & Gold',
    },
    {
      id: 'dong-ho',
      title: 'Đồng hồ',
      subtitle: 'Giờ VN · Đếm ngược · Bấm giờ',
      badge: '3 chế độ',
      href: '/dong-ho',
      icon: 'clock',
      theme: 'clock',
      requiresAuth: true,
      ariaLabel: 'Mở trang Đồng hồ Liquid Glass với 3 chế độ',
    },
  ];
}
