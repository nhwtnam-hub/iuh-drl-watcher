# IUH ĐRL Watcher — Bản VPS Việt Nam 24/7 (tắt máy vẫn chạy)

Chạy bằng **Python 3 thuần** (không cần cài thêm thư viện ngoài, tốn < 20 MB RAM), dùng được trên mọi VPS Ubuntu giá rẻ có IP Việt Nam (hoặc Android cũ chạy Termux).

## Lưu ý quan trọng trước khi thuê VPS
1. Chọn nhà cung cấp có **IP Việt Nam** (Vietnix, CloudFly, Tinohost, Azdigi, Viettel IDC...) — chỉ cần gói nhỏ nhất (**1 vCPU / 512MB–1GB RAM, Ubuntu 22.04 hoặc 24.04**, khoảng 40k–80k/tháng).
2. Vì `doantn.iuh.edu.vn/login.html` có **CAPTCHA**, VPS **không tự đăng nhập vượt CAPTCHA được**. Khi phiên hết hạn, bot báo riêng về Discord để bạn mở Chrome đăng nhập tay rồi bấm **1 nút `🔄 Đồng bộ phiên lên Cloud`** trên tiện ích `IUH ĐRL Sync` (mất 5 giây, không cần F12).
3. Script mặc định có **Keep-Alive âm thầm mỗi 15 phút** (để tránh PHP tự đăng xuất sau 24 phút) trong khi vẫn chỉ kiểm tra & báo Discord mỗi **30 phút / 1 tiếng**.

## Cài đặt trên VPS Ubuntu (3 phút)

1. Copy thư mục `vps-worker/` lên VPS (bằng `scp` hoặc GitHub riêng tư).
2. SSH vào VPS và cấu hình file `.env`:
   ```bash
   cd ~/vps-worker
   cp .env.example .env
   nano .env
   ```
   Điền `DISCORD_WEBHOOK_URL`, `PRIVATE_DISCORD_WEBHOOK_URL` (tùy chọn), `SYNC_SECRET` (tự đặt 1 chuỗi bí mật), và `CHECK_INTERVAL_MINUTES=30` (hoặc `60`).
3. Cài dịch vụ chạy nền 24/7 (tự khởi động lại kể cả khi VPS reboot):
   ```bash
   bash install_ubuntu.sh
   ```
4. Xem log xác nhận đã chạy:
   ```bash
   journalctl -u iuh-drl-watcher -f
   ```
5. Kết nối với **Chrome Extension `IUH ĐRL Sync`** trên máy bạn:
   - Mở `chrome://extensions` → bấm nút **↻ (Tải lại)** trên thẻ `IUH ĐRL Sync` (để nhận quyền kết nối tới IP VPS).
   - Bấm icon `IUH ĐRL Sync` → dán vào ô *Web App URL*:
     ```text
     http://<IP_VPS_CUA_BAN>:8787/sync
     ```
   - Dán `SYNC_SECRET` trùng với file `.env` → bấm **`💾 Lưu`** → bấm **`🔄 Đồng bộ phiên lên Cloud (1 click)`**!

> **Bảo mật nâng cao (khuyên làm nếu dùng lâu dài):** Trỏ một tên miền miễn phí qua Cloudflare / Caddy HTTPS (vd `https://drl.yourdomain.com/sync`) để mã hóa đường truyền khi gửi cookie từ Chrome lên VPS thay vì dùng `http://IP:8787`.
