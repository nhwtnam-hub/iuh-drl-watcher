# Đóng góp vào IUH ĐRL Watcher

Cảm ơn bạn đã muốn cùng cải thiện công cụ săn slot Điểm rèn luyện cho sinh viên IUH!

## Quy tắc chung
1. **Không bao giờ commit thông tin cá nhân hoặc bí mật**: không đưa Discord Webhook URL, `GROUP_KEY`, `PHPSESSID`, MSSV, email, SĐT hoặc file `.env` / `state.json` lên GitHub.
2. **Tôn trọng hệ thống nhà trường**:
   - Không viết code vượt CAPTCHA, không spam request dồn dập từng giây, không tự động bấm đăng ký mù (vì trên IUH đăng ký xong không tự hủy được và vắng mặt có thể bị trừ 50–100% điểm).
   - Giữ tần suất quét lịch sự (≥ 10–15 phút/lần).

## Cách đóng góp (Pull Request)
1. **Fork** repo này về tài khoản GitHub của bạn (hoặc clone trực tiếp nếu đã được mời làm Collaborator).
2. Tạo nhánh mới cho tính năng/bản sửa lỗi:
   ```bash
   git checkout -b feat/ten-tinh-nang
   ```
3. Kiểm tra kỹ code của bạn trên Chrome (`chrome://extensions` → Reload) hoặc Cloudflare Worker trước khi commit.
4. Push nhánh và mở **Pull Request** mô tả ngắn gọn bạn đã thay đổi gì.

## Các hạng mục luôn chào đón đóng góp
- Trích xuất tự động **thời gian & địa điểm chi tiết** khi click vào tên hoạt động trên `doanvien.html`.
- Bổ sung bộ lọc theo **từ khóa / số điểm tối thiểu** (vd chỉ báo hoạt động ≥ 3 điểm).
- Giao diện popup Chrome Extension đẹp hơn hoặc hỗ trợ thêm Telegram / Zalo OA.
