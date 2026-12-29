# Cloudflare Worker — Trạm canh 24/7 & Lọc trùng nhóm bạn bè (0 đồng)

Triển khai trực tiếp trên web **`dash.cloudflare.com`** trong **3 phút** (không cần cài Node.js hay gõ lệnh):

## Cách triển khai không cần dòng lệnh (3 phút)

### 1. Tạo KV Namespace (bộ nhớ trạng thái miễn phí)
1. Đăng ký / đăng nhập tài khoản miễn phí tại [dash.cloudflare.com](https://dash.cloudflare.com/).
2. Menu trái chọn **Storage & Databases → KV** → bấm **Create a namespace**.
3. Đặt tên là `DRL_KV` → bấm **Add**.

### 2. Tạo Worker & dán code
1. Menu trái chọn **Compute (Workers) → Workers & Pages** → bấm **Create** → **Create Worker** (hoặc *Start with Hello World*).
2. Đặt tên `iuh-drl-watcher` → bấm **Deploy**.
3. Bấm **Edit code** → xóa hết code mẫu → copy toàn bộ nội dung file `worker.js` dán vào → bấm **Deploy** (góc trên phải).
4. Copy địa chỉ Worker của bạn (dạng `https://iuh-drl-watcher.<ten-ban>.workers.dev`).

### 3. Gắn KV + Biến bí mật + Cron 10 phút
Vào tab **Settings** của Worker vừa tạo:
1. **Bindings → Add → KV namespace**:
   - Variable name: `DRL_KV`
   - KV namespace: chọn `DRL_KV` vừa tạo ở bước 1 → **Save**.
2. **Variables and Secrets → Add**:
   - `DISCORD_WEBHOOK_URL` *(Secret)*: dán Webhook URL kênh `#canh-slot-drl`.
   - `GROUP_KEY` *(Secret)*: tự đặt 1 mật khẩu nhóm (vd `iuh_dien_2026_abc`) để chia sẻ cho bạn thân cài Extension.
   - `PRIVATE_DISCORD_WEBHOOK_URL` *(Secret — tùy chọn)*: Webhook kênh riêng tư nhận thông báo khi phiên hết hạn.
   - `TARGET_SEMESTER` *(Text — tùy chọn)*: ví dụ `2/2026 - 2027` (hoặc để trống).
3. **Trigger Events → Cron Triggers → Add Cron Trigger**:
   - Nhập `*/10 * * * *` (chạy mỗi 10 phút để giữ phiên PHP bền nhất) → **Add trigger**.

### 4. Test ngay xem tường lửa IUH có mở cho Cloudflare không
Mở trình duyệt truy cập:
```text
https://iuh-drl-watcher.<ten-ban>.workers.dev/test-reach?key=<GROUP_KEY>
```
- **Nếu trả về `"ok": true`:** TUYỆT VỜI! Bấm **`🔄 Đồng bộ phiên lên Cloud (1 click)`** trên Chrome Extension → từ nay **tắt hết laptop & điện thoại vẫn canh 24/7**! Khi phiên hết hạn cứng, chỉ cần **1 bạn bất kỳ trong nhóm** đăng nhập và bấm Sync.
- **Nếu trả về `"ok": false` (trường chặn cả IP Cloudflare):** KHÔNG SAO CẢ! Mọi người trong nhóm chỉ cần điền `Worker URL` + `GROUP_KEY` vào tiện ích **`IUH ĐRL Sync`** — Worker tự động chuyển sang **Chế độ Trạm lọc trùng**: 4–6 bạn ai mở Chrome thì máy đó quét bằng mạng Việt Nam và gửi về Worker lọc trùng, **chỉ bắn đúng 1 tin Discord duy nhất** khi có slot mở!
