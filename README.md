# 🎯 IUH ĐRL Watcher

Hệ thống theo dõi bảng **`Đăng ký tham gia`** trên cổng Điểm rèn luyện IUH (`doantn.iuh.edu.vn/doanvien.html`) và gửi cảnh báo tức thì về **Discord** (kèm link 1-click thêm vào Google Calendar), hoàn toàn **0 đồng**, tôn trọng CAPTCHA và không lưu mật khẩu.

---

## Chọn chế độ phù hợp với bạn

| Chế độ | Chi phí | Tắt laptop vẫn chạy? | Cần F12 lấy Cookie? | Phù hợp với |
| :--- | :--- | :--- | :--- | :--- |
| **1. Chrome Extension (`chrome-extension/`)** *(Khuyên dùng)* | **0đ** | Khi mở Chrome | **Không** | Cá nhân dùng ngay trong 1 phút, không lo bị chặn IP. |
| **2. Nhóm bạn + Cloudflare Worker (`cloudflare-worker/` + `chrome-extension/`)** *(Tối ưu nhất)* | **0đ** | **Có** *(nếu CF qua được firewall trường)* hoặc **Nhóm 3–5 bạn chia ca không lo trùng tin** | **Không** (đồng bộ 1-click) | Nhóm bạn cùng lớp muốn canh liên tục, chia nhau 1 kênh `#canh-slot-drl` sạch, không spam đúp. |
| **3. Python 24/7 (`vps-worker/`)** | **0đ** (Android Termux / Android TV Box) hoặc ~40–80k/tháng (VPS VN) | **Có (24/7 thật sự)** | **Không** (đồng bộ 1-click) | Muốn chạy 24/7 bằng IP Việt Nam 100%. |
| **4. Google Apps Script (`src/` & `dist/`)** | **0đ** | **Có** *(riêng `youth` & `ctsv`; `doantn` bị chặn IP Google Cloud)* | Thủ công | Theo dõi bảng điểm mục tiêu HK2 trên Google Sheets & tin công khai. |

---

## 🚀 Cài nhanh trong 1 phút — Chrome Extension v2 (`IUH ĐRL Sync`)

1. Tải repo về máy (bấm **Code → Download ZIP** rồi giải nén, hoặc `git clone https://github.com/nhwtnam-hub/iuh-drl-watcher.git`).
2. Mở Chrome, gõ lên thanh địa chỉ:
   ```text
   chrome://extensions
   ```
3. Bật **`Chế độ dành cho nhà phát triển (Developer mode)`** (góc trên phải) → bấm **`Tải tiện ích đã giải nén (Load unpacked)`** → chọn thư mục **`chrome-extension`**.
4. Bấm biểu tượng mảnh ghép **🧩** → ghim **`IUH ĐRL Sync`** lên thanh Chrome.
5. Mở popup **`IUH ĐRL Sync`**:
   - **Dùng 1 mình:** dán **Discord Webhook URL** kênh `#canh-slot-drl` → chọn **`15 phút / lần`** → bấm **`💾 Lưu`** → **`🔔 Test`** → **`▶️ Quét ngay`**.
   - **Dùng theo nhóm 24/7 (0đ):** điền **`Cloudflare Worker URL`** + **`GROUP_KEY`** + tên bạn → bấm **`💾 Lưu`** → **`🔄 Đồng bộ phiên lên Cloud (1 click)`**.

### Tính năng nổi bật của Chrome Extension v2
- Tự mượn phiên đăng nhập sẵn trên Chrome (**không bao giờ lưu mật khẩu, không cần mở F12**).
- Tự động khôi phục lịch quét mỗi khi mở lại Chrome.
- **Badge trực tiếp trên icon Chrome:** xanh dương `OK` · xanh lá `số slot mở` · đỏ `!` khi hết phiên/lỗi.
- **Cảnh báo phiên hết hạn** về Discord (có cooldown 3 giờ chống spam) để bạn đăng nhập lại kịp thời.
- Tùy chọn báo định kỳ màu xám mỗi lần quét (bật khi test, tắt khi mời đông bạn bè).

---

## ☁️ Nâng cấp Nhóm 24/7 & Trạm lọc trùng (Cloudflare Workers — 0đ)

Chi tiết từng click (3 phút trên web `dash.cloudflare.com`, không cần cài Node.js): xem [cloudflare-worker/README.md](cloudflare-worker/README.md).

- **Chế độ Cloud 24/7 (`/sync` + Cron 10 phút):** giữ phiên PHP sống bền + tự quét khi tắt máy. Khi phiên chạm giới hạn cứng của server, bất kỳ 1 bạn nào trong nhóm bấm **`🔄 Đồng bộ phiên lên Cloud`** là cả nhóm dùng tiếp.
- **Chế độ Trạm lọc trùng (`/report`):** kể cả khi tường lửa trường chặn IP Cloud, 3–6 bạn trong nhóm mở Chrome dùng mạng Việt Nam gửi về Worker — Worker lưu trạng thái chung trong **Cloudflare KV** và chỉ bắn **đúng 1 tin Discord duy nhất** mỗi khi có slot mới mở!

---

## 🖥️ Chạy 24/7 trên Android (Termux) hoặc VPS Việt Nam

Xem hướng dẫn tại [vps-worker/README.md](vps-worker/README.md). Chạy bằng Python 3 thuần (không cần `pip install`, tốn < 20 MB RAM).

---

## Cấu trúc thư mục

```text
iuh-drl-watcher/
├── chrome-extension/        # ⭐ Tiện ích Chrome v2 (Manifest V3 + icon + badge + chế độ nhóm)
├── cloudflare-worker/       # ⭐ Cloudflare Worker 0đ (Cron 24/7 + Trạm lọc trùng nhóm KV)
├── vps-worker/              # Script Python 3 thuần cho VPS Việt Nam / Android Termux
├── src/ & dist/             # Google Apps Script & sổ theo dõi điểm HK2 trên Google Sheets
├── CONTRIBUTING.md          # Hướng dẫn đóng góp code
└── LICENSE                  # MIT License
```

## Lưu ý quy chế IUH (QĐ 2489/QĐ-ĐHCN)
- Công cụ chỉ **cảnh báo sớm**, **không tự bấm đăng ký** vì trên cổng IUH đăng ký xong không tự hủy được và bỏ không tham gia có thể bị trừ 50%–100% điểm.
- Không quên **tự đánh giá ĐRL cuối kỳ** (không tự đánh giá = 0 điểm cả học kỳ).
