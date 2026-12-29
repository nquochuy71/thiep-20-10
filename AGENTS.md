# thiep · Vite đa trang, JS/CSS thuần, Lucide

Tìm theo tên trang, hàm hoặc selector bằng rg. Đọc đoạn liên quan trước, mở rộng khi cần. Khi sửa code, chạy npm run build tại thiep và nêu phần chưa kiểm thử trên trình duyệt.

## Tự chọn skill theo phần cần sửa

Đọc .agents/skills/<tên>/SKILL.md kể cả khi người dùng không gọi tên. Sửa nhỏ như đổi chữ, màu hoặc khoảng cách theo mẫu có sẵn thì sửa trực tiếp. Chỉ kết hợp skill khi công việc cần nhiều chuyên môn.

- Trang mới hoặc thiết kế lại dùng ui-ux-pro-max trước, chạy scripts/search.py --design-system theo hướng dẫn skill. Khi triển khai diện mạo mới dùng thêm frontend-design.
- Responsive, cảm ứng, PWA, accessibility hoặc phản hồi dữ liệu dùng thiep-mobile-ux.
- Auth, Realtime, Storage, RPC, RLS dùng supabase.
- Schema, migration, index hoặc tối ưu SQL dùng supabase-postgres-best-practices.

## Tra nhanh

- Từ HTML trong vite.config.js theo đường dẫn src. Trang chủ ở home, đăng nhập ở auth, đếm ngược ở tet, đồng hồ ở clock, trò chơi ở tet-games.
- Tái dùng component và biến trong style.css của trang. Kiểm tra trang nào dùng chung src/home/style.css trước khi sửa. Ưu tiên tiếng Việt dễ đọc và hiệu năng mobile. Không tự thêm Tailwind.
- Supabase client ở utils/supabase.ts. Phiên đăng nhập ở api/session.js. Trong src/tet-games, main.js quản lý Realtime, api.js đọc profiles, games, user_game_permissions và loto_sessions. Tra tên bảng hoặc RPC trong supabase/migrations để kiểm tra thay đổi mới nhất.
