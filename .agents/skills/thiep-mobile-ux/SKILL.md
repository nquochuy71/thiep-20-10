---
name: thiep-mobile-ux
description: Thiết kế và kiểm tra UI/UX web mobile, responsive, biểu mẫu, tương tác cảm ứng, PWA và trạng thái Supabase Realtime cho thiep. Use for frontend interaction, accessibility, loading, retry and reconnect flows.
---

# Thiết kế theo tác vụ

Xác định ai sử dụng, họ cần làm gì trước tiên và dấu hiệu hoàn thành. Lần theo sự kiện từ HTML qua JS tới API rồi về hàm render. Giữ nguyên hợp đồng dữ liệu, phân quyền và hành vi đang có ngoài phạm vi yêu cầu.

## Chọn bố cục theo màn hình

- Trang chủ ưu tiên lối vào tính năng chính, tên rõ và vùng chạm cả mục. Tránh lồng nút trong liên kết.
- Thiệp và sinh nhật lấy lời chúc làm trọng tâm. Đặt thao tác mở thiệp ngay tầm tay, chỉ phát âm thanh sau tương tác, có cách tắt và bỏ qua hiệu ứng.
- Đồng hồ và đếm ngược dùng chữ số có độ rộng cố định (tabular-nums), kiểm tra chuỗi dài nhất. Giữ điều khiển dễ tìm khi toàn màn hình. Không đọc từng giây qua trình đọc màn hình.
- Phòng lô tô tách số mới nhất, lịch sử và hành động theo vai trò. Trên điện thoại ưu tiên số vừa gọi và thao tác chính ở dưới. Trên desktop có thể đặt lịch sử bên cạnh. Giữ vị trí cuộn khi cập nhật.

## Cảm ứng và khả năng tiếp cận

- Bắt đầu từ chiều ngang 360px. Chọn điểm đổi bố cục theo nội dung. Dùng biến CSS hiện có cho khoảng cách, màu, chữ. Kiểm tra dấu tiếng Việt và tên dài.
- Nhắm vùng chạm 44×44 CSS px trở lên. Với thanh dưới, chừa khoảng cuối nội dung và env(safe-area-inset-bottom). Kiểm tra bàn phím ảo, xoay ngang, chiều cao động dvh và chế độ PWA.
- Dùng button, label, link đúng nghĩa. Có focus-visible, tên cho nút icon, đường thay thế cho vuốt hoặc hover. Trả focus khi đóng hộp thoại. Đảm bảo tương phản chữ thường 4.5:1 và hỗ trợ prefers-reduced-motion.
- Hiển thị lỗi cạnh trường tương ứng, giữ dữ liệu nhập. Dùng vùng status cho kết quả quan trọng, phối hợp chữ và biểu tượng với màu.

## Dữ liệu và phản hồi

- Phân biệt tải lần đầu, rỗng, làm mới, lỗi, hết phiên và mất kết nối. Khi làm mới giữ dữ liệu hợp lệ gần nhất của cùng người dùng và cùng phòng. Xóa dữ liệu riêng tư khi đổi tài khoản. Cho biết khi dữ liệu có thể cũ và cung cấp cách thử lại.
- Khi ghi, phản hồi ngay và khóa riêng thao tác đang gửi. Chỉ cập nhật lạc quan nếu hoàn tác được. Với kết quả quay hoặc thao tác quản trị, chờ máy chủ xác nhận. Nếu mất phản hồi, tải lại trạng thái trước khi gửi lại để tránh ghi trùng.
- Tái sử dụng utils/supabase.ts và lớp API của tính năng. Với src/tet-games xem api.js và main.js trước khi thêm listener. Dùng lại cơ chế gom lần tải, tránh tạo thêm vòng polling. Hủy kênh cũ khi rời phòng, bỏ qua phản hồi đến muộn, đồng bộ lại sau reconnect hoặc trở về từ nền. Chống phát lại âm thanh và hiệu ứng cho cùng sự kiện.
- Kiểm tra quyền ở máy chủ hoặc RLS. Không đưa khóa bí mật vào frontend. Render văn bản do người dùng nhập bằng textContent hoặc cơ chế escape phù hợp.

## Kiểm tra theo rủi ro

Sau khi sửa giao diện, nếu có trình duyệt, thử 360px, 390px và desktop, kiểm tra tràn ngang, focus, thao tác chính và trạng thái sau tải lại. Với dữ liệu động dùng môi trường thử hoặc mock để thử mạng chậm, nhấn đúp, mất mạng rồi kết nối lại và đổi phòng khi request cũ còn chạy. Xác nhận không ghi trùng, không hiện dữ liệu phòng cũ và giao diện khôi phục đúng. Báo riêng kết quả build và kiểm thử tương tác.
