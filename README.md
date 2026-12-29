# IUH ĐRL Watcher (Discord + Google Calendar + Google Apps Script 24/7)

Công cụ chạy nền **24/7 hoàn toàn miễn phí trên Google Cloud (Google Apps Script)** giúp sinh viên IUH:

- **Canh 2 tầng tự động mỗi 5 phút** (tắt máy tính vẫn chạy):
  - **Tầng 1 (Công khai 24/7, không cần đăng nhập):** Theo dõi bài mới từ Đoàn trường (`youth.iuh.edu.vn` qua WordPress API) và Phòng CTSV (`ctsv.iuh.edu.vn`).
  - **Tầng 2 (Trực tiếp cổng ĐRL):** Theo dõi bảng **`Đăng ký tham gia`** trên `doantn.iuh.edu.vn` bằng phiên (`PHPSESSID`) do chính bạn đăng nhập tay (tôn trọng CAPTCHA, không vượt bảo mật). Tự động phát hiện **hoạt động mới** và **slot vừa mở lại** từ trạng thái `Đã đủ số lượng`.
- **Tự đối chiếu Google Calendar cá nhân** (có khoảng đệm di chuyển mặc định ±30 phút):
  - 🟢 **Xanh lá (`RẢNH`)**: Trống lịch hoàn toàn, đăng ký được ngay.
  - 🟡 **Vàng (`CẬN GIỜ` / `CẦN XEM GIỜ`)**: Sát lịch học/sinh hoạt khác hoặc chưa rõ giờ cụ thể.
  - 🔴 **Đỏ (`TRÙNG LỊCH` / `SESSION HẾT HẠN`)**: Trùng lịch trên Google Calendar hoặc cần đăng nhập lại `doantn.iuh.edu.vn`.
- **Link thao tác 1 chạm trong Discord**: Mở thẳng cổng `doantn.iuh.edu.vn` + link **Thêm nhanh vào Google Calendar** (đã điền sẵn tên HĐ, giờ, địa điểm và lưu ý chống quên điểm danh).
- **Sổ theo dõi ĐRL tự tính công thức** trong Google Sheets (`TheoDoi_DiemRL`), tự ghi nhận các hoạt động `Đã đăng ký` và tạo sẵn lịch nhắc **Tự đánh giá ĐRL cuối kỳ** (tránh bị 0 điểm theo QĐ 2489/QĐ-ĐHCN ngày 05/8/2026).

---

## Cấu trúc dự án

```text
iuh-drl-watcher/
├── dist/
│   └── IUH_DRL_Watcher_AllInOne.gs   # ⭐ FILE GỘP SẴN — chỉ cần copy-paste 1 file này!
├── src/
│   ├── Config.gs                     # Quản lý cấu hình kín trong Script Properties
│   ├── Parsers.gs                    # Parser doantn / CTSV / Youth + trích xuất ngày giờ VN
│   ├── CalendarChecker.gs            # Đối chiếu Google Calendar + tạo link 1-click
│   ├── DiscordNotifier.gs            # Gửi Discord Embed màu + chống rate limit
│   ├── SheetStore.gs                 # Quản lý 3 tab Google Sheets & bảng tính điểm
│   ├── Watchers.gs                   # Logic canh 2 tầng & báo hết session (có cooldown)
│   └── Main.gs                       # Menu trong Google Sheets & Trigger 24/7
├── appsscript.json                   # Manifest Apps Script (V8, múi giờ Asia/Ho_Chi_Minh)
└── scripts/
    ├── build_allinone.ps1            # Build lại dist/IUH_DRL_Watcher_AllInOne.gs
    └── build_and_test.mjs            # Build & chạy test (nếu có Node.js)
```

---

## Hướng dẫn cài đặt (5 phút)

### Bước 1: Tạo Discord Webhook URL
1. Mở Discord (máy tính hoặc web) → tạo 1 **Server riêng** (chỉ mình bạn).
2. Tạo kênh tên `#canh-slot-drl`.
3. Bấm biểu tượng **Cài đặt kênh (bánh răng)** → **Tích hợp (Integrations)** → **Webhooks** → **New Webhook** → **Copy Webhook URL**.
4. Trên **điện thoại**, mở kênh `#canh-slot-drl` → **Cài đặt thông báo (Notification Settings)** → chọn **All Messages** để điện thoại báo ngay khi có slot.

> **Bảo mật:** Giữ kín Webhook URL và Cookie, không gửi lên nhóm công khai.

### Bước 2: Dán mã nguồn vào Google Sheets
1. Tạo 1 file **Google Sheets** mới (ví dụ đặt tên: `IUH - Theo dõi ĐRL HK2`).
2. Trên thanh menu Google Sheets, chọn **Tiện ích mở rộng (Extensions) → Apps Script**.
3. Xóa hết nội dung mặc định trong file `Code.gs`.
4. Mở file `dist/IUH_DRL_Watcher_AllInOne.gs`, copy toàn bộ nội dung và dán vào `Code.gs` → bấm **Lưu (Ctrl+S)**.
5. Quay lại tab Google Sheets và **tải lại trang (F5)** → đợi 3 giây sẽ thấy menu mới **`🎯 IUH ĐRL Watcher`** trên thanh công cụ.

### Bước 3: Cấp quyền & Cài đặt Webhook Discord
1. Chọn **`🎯 IUH ĐRL Watcher` → `2️⃣ Cài đặt Webhook Discord`**.
2. Ở lần chạy đầu, Google sẽ hỏi cấp quyền truy cập Google Sheets, Google Calendar và gửi request ra ngoài:
   - Bấm **Tiếp tục (Continue)** → chọn tài khoản Google của bạn.
   - Nếu hiện màn hình *"Google hasn't verified this app"* (do script do chính bạn tạo): bấm **Nâng cao (Advanced)** → **Đi tới ... (không an toàn)** → **Cho phép (Allow)**.
3. Chọn lại **`2️⃣ Cài đặt Webhook Discord`** → dán Webhook URL ở Bước 1 → bấm **OK**.
4. Chọn **`🔔 Gửi tin nhắn test Discord`** → kiểm tra điện thoại xem kênh Discord đã nhận được thẻ màu xanh chưa.

### Bước 4: Kết nối `doantn.iuh.edu.vn` (Canh slot trực tiếp)
1. Mở trình duyệt vào `https://doantn.iuh.edu.vn/login.html` và **đăng nhập tay như bình thường** (nhập MSSV, mật khẩu và mã CAPTCHA). Trang sau khi đăng nhập là `https://doantn.iuh.edu.vn/doanvien.html` (đã được cài sẵn mặc định trong script).
2. Lấy cookie phiên làm việc:
   - Nhấn **F12** → tab **Application** (Chrome/Edge) → **Storage → Cookies → `https://doantn.iuh.edu.vn`**.
   - Tìm dòng **`PHPSESSID`**, nhấp đúp cột **Value** và copy chuỗi giá trị.
3. Quay lại Google Sheet → menu **`🎯 IUH ĐRL Watcher` → `3️⃣ Cập nhật Cookie doantn.iuh.edu.vn`** → dán giá trị `PHPSESSID` vào → bấm **OK**.
   - Hệ thống sẽ kiểm tra ngay và báo số hoạt động đọc được trong tab `Đăng ký tham gia`.

### Bước 5: Khởi tạo mốc & Bật canh 24/7
1. Chọn **`▶️ Chạy kiểm tra ngay`**:
   - Lần chạy đầu sẽ tự tạo mốc (`baseline`) cho các HĐ/tin đang có để **không spam tin cũ**, và gửi 1 thông báo xác nhận sang Discord.
2. Chọn **`⏰ Bật canh tự động 24/7 (mỗi 5 phút)`**:
   - Từ giờ bạn có thể **tắt máy tính hoàn toàn** — Google Cloud sẽ tự chạy mỗi 5 phút.
3. *(Rất nên làm)* Chọn **`📅 Tạo lịch nhắc tự đánh giá ĐRL HK2`** để đặt lịch nhắc trên Google Calendar, tránh quên tự đánh giá cuối kỳ (bị 0 điểm).

---

## Cách dùng hằng ngày

- Khi nhận thông báo **🟢 RẢNH** trên Discord: bấm link mở `doantn.iuh.edu.vn` để tự đăng ký ngay.
- Đăng ký xong: bấm link **📅 Thêm nhanh vào Google Calendar** ngay trong tin nhắn Discord để đặt nhắc điểm danh (tránh bị trừ 50%–100% điểm do quên đi).
- Khi nhận thông báo **🔴 Phiên đăng nhập hết hạn**: lặp lại Bước 4 (mất ~20 giây) để cập nhật `PHPSESSID` mới. Trong lúc chưa cập nhật, Tầng 1 (`youth.iuh.edu.vn` và `ctsv.iuh.edu.vn`) vẫn tiếp tục canh bình thường.
- Theo dõi tiến độ mục tiêu **≥ 90 điểm (Xuất sắc)** tại tab **`TheoDoi_DiemRL`** trong Google Sheets.
