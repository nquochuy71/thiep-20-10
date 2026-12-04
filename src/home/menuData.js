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
      id: 'dem-nguoc-tet',
      title: 'Đếm ngược Tết',
      subtitle: 'Tết Tây & Tết Ta',
      badge: `Còn ${nextDays} ngày`,
      href: '/dem-nguoc-tet',
      icon: 'calendar-clock',
      theme: 'tet',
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
      ariaLabel: 'Mở trang Đồng hồ Liquid Glass với 3 chế độ',
    },
  ];
}
