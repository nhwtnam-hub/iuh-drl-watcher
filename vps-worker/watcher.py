#!/usr/bin/env python3
"""
IUH DRL Watcher — Vietnam VPS 24/7 Edition (Zero external dependencies, Python 3 stdlib)
- Canh bảng "Đăng ký tham gia" trên https://doantn.iuh.edu.vn/doanvien.html 24/7
- Gửi thông báo Discord Webhook sạch cho kênh chung (an toàn để mời bạn bè)
- Tách riêng kênh báo hết phiên (PRIVATE_DISCORD_WEBHOOK_URL) để không làm phiền bạn bè
- Có sẵn endpoint POST /sync bảo vệ bằng SYNC_SECRET để đồng bộ Cookie 1-click từ Chrome Extension
"""

from __future__ import annotations

import html as html_lib
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

VN_TZ = timezone(timedelta(hours=7))
BASE_DIR = Path(__file__).resolve().parent
STATE_FILE = BASE_DIR / "state.json"
ENV_FILE = BASE_DIR / ".env"
DOANTN_URL = "https://doantn.iuh.edu.vn/doanvien.html"


def load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        os.environ.setdefault(k, v)


load_env_file(ENV_FILE)


def env_int(name: str, default: int) -> int:
    try:
        val = int(os.environ.get(name, str(default)).strip())
        return val if val >= 0 else default
    except ValueError:
        return default


CONFIG = {
    "DISCORD_WEBHOOK_URL": os.environ.get("DISCORD_WEBHOOK_URL", "").strip(),
    "PRIVATE_DISCORD_WEBHOOK_URL": os.environ.get("PRIVATE_DISCORD_WEBHOOK_URL", "").strip(),
    "SYNC_SECRET": os.environ.get("SYNC_SECRET", "").strip(),
    "SYNC_HOST": os.environ.get("SYNC_HOST", "0.0.0.0").strip(),
    "SYNC_PORT": env_int("SYNC_PORT", 8787),
    "CHECK_INTERVAL_MINUTES": env_int("CHECK_INTERVAL_MINUTES", 15),
    "KEEP_ALIVE_MINUTES": env_int("KEEP_ALIVE_MINUTES", 15),
    "NOTIFY_NO_CHANGE": os.environ.get("NOTIFY_NO_CHANGE", "true").strip().lower() == "true",
    "TARGET_SEMESTER": os.environ.get("TARGET_SEMESTER", "").strip(),
    "SESSION_EXPIRED_COOLDOWN_HOURS": env_int("SESSION_EXPIRED_COOLDOWN_HOURS", 6),
}

STATE_LOCK = threading.Lock()


def now_vn_str() -> str:
    return datetime.now(VN_TZ).strftime("%H:%M:%S %d/%m/%Y")


def log(msg: str) -> None:
    print(f"[{now_vn_str()}] {msg}", flush=True)


def load_state() -> dict:
    if STATE_FILE.exists():
        try:
            return json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {
        "cookie": "",
        "user_agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36",
        "baseline_done": False,
        "activities": {},
        "expired_notified_at": 0,
    }


def save_state(state: dict) -> None:
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    tmp.replace(STATE_FILE)


def normalize_cookie(raw: str) -> str:
    s = (raw or "").strip()
    s = re.sub(r"^cookie\s*:\s*", "", s, flags=re.I).strip()
    if s and "=" not in s:
        return f"PHPSESSID={s}"
    return s


def strip_tags(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = html_lib.unescape(s).replace("\u00a0", " ")
    return re.sub(r"\s+", " ", s).strip()


def is_login_page(html_text: str) -> bool:
    if not html_text:
        return True
    return bool(
        re.search(r'id=["\']frmLogin["\']', html_text, re.I)
        or re.search(r'name=["\']security_code["\']', html_text, re.I)
        or re.search(r'name=["\']btLogin["\']', html_text, re.I)
        or re.search(r'http-equiv=["\']refresh["\'][^>]*url\s*=\s*[^"\']*login\.html', html_text, re.I)
        or re.search(r'location(?:\.href)?\s*=\s*["\'][^"\']*login\.html', html_text, re.I)
    )


def parse_doantn_table(html_text: str) -> list[dict]:
    results = []
    seen = set()
    tables = re.findall(r"<table[\s\S]*?</table>", html_text or "", flags=re.I)

    for tbl in tables:
        if not re.search(r"Hoạt\s*động", tbl, re.I):
            continue
        if not (re.search(r"Điểm\s*tích\s*lu", tbl, re.I) or re.search(r"Kết\s*thúc\s*đăng\s*ký", tbl, re.I)):
            continue

        rows = re.findall(r"<tr[\s\S]*?</tr>", tbl, flags=re.I)
        for row in rows:
            if re.search(r"<th\b", row, re.I):
                continue
            tds = re.findall(r"<td[\s\S]*?</td>", row, flags=re.I)
            if len(tds) < 6:
                continue
            if not re.fullmatch(r"\d+", strip_tags(tds[0])):
                continue

            name_raw = strip_tags(tds[1])
            semester = strip_tags(tds[2])
            points = strip_tags(tds[3])
            deadline = strip_tags(tds[4])
            action_text = strip_tags(tds[5])
            if not name_raw:
                continue

            slot_m = re.search(r"\((\d+)\s*/\s*(\d+)\)", name_raw)
            reg = int(slot_m.group(1)) if slot_m else None
            cap = int(slot_m.group(2)) if slot_m else None
            unlimited = bool(re.search(r"\((?:ko|không)\s*giới\s*hạn\)", name_raw, re.I))

            title = re.sub(r"\(\d+\s*/\s*\d+\)", "", name_raw)
            title = re.sub(r"\((?:ko|không)\s*giới\s*hạn\)", "", title, flags=re.I)
            title = re.sub(r"\s+", " ", title).strip()

            lower = action_text.lower()
            if re.search(r"đã\s*đăng\s*ký", lower):
                state = "REGISTERED"
            elif re.search(r"đã\s*kết\s*thúc|hết\s*hạn", lower):
                state = "CLOSED"
            elif re.search(r"đã\s*đủ\s*số\s*lượng|hết\s*chỗ|full", lower) or (
                reg is not None and cap is not None and cap > 0 and reg >= cap
            ):
                state = "FULL"
            elif re.search(r"đăng\s*ký", lower) or "ConfirmRegister" in tds[5] or unlimited or (
                reg is not None and cap is not None and reg < cap
            ):
                state = "OPEN"
            else:
                state = "CLOSED"

            act_id = f"{title}|{semester}|{deadline}"
            if act_id in seen:
                continue
            seen.add(act_id)

            results.append(
                {
                    "id": act_id,
                    "title": title,
                    "semester": semester,
                    "points": points,
                    "deadline": deadline,
                    "reg": reg,
                    "cap": cap,
                    "unlimited": unlimited,
                    "remaining": max(0, cap - reg) if (reg is not None and cap is not None) else None,
                    "action_text": action_text,
                    "state": state,
                }
            )
    return results


def fetch_doanvien(cookie: str, user_agent: str) -> str:
    req = urllib.request.Request(
        DOANTN_URL,
        headers={
            "Cookie": cookie,
            "User-Agent": user_agent or "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read().decode("utf-8", errors="replace")


def send_discord(webhook_url: str, payload: dict) -> None:
    if not webhook_url:
        return
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        webhook_url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "IUH-DRL-Watcher-VPS/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        resp.read()
    time.sleep(0.65)


def send_activity_alert(act: dict, is_reopen: bool) -> None:
    webhook = CONFIG["DISCORD_WEBHOOK_URL"]
    if not webhook:
        return
    badge = "🔥 SLOT VỪA MỞ LẠI" if is_reopen else "🆕 HOẠT ĐỘNG MỚI ĐANG MỞ"
    slot_txt = (
        "Không giới hạn"
        if act["unlimited"]
        else (f"{act['reg']}/{act['cap']} (còn **{act['remaining']}** slot)" if act["reg"] is not None else act["action_text"])
    )
    cal_url = (
        "https://calendar.google.com/calendar/render?action=TEMPLATE"
        f"&text={urllib.parse.quote('[ĐRL +' + str(act['points']) + 'đ] ' + act['title'])}"
        f"&details={urllib.parse.quote('Cổng ĐK: https://doantn.iuh.edu.vn/login.html | Lưu ý IUH: Đăng ký xong không tự hủy được.')}"
    )

    embed = {
        "title": f"{badge} — {act['title']}"[:250],
        "url": "https://doantn.iuh.edu.vn/login.html",
        "color": 0x22C55E,
        "fields": [
            {"name": "Điểm tích lũy", "value": f"**+{act['points']} điểm**", "inline": True},
            {"name": "Slot", "value": slot_txt, "inline": True},
            {"name": "Hạn đăng ký", "value": act["deadline"] or "Chưa rõ", "inline": True},
            {"name": "Học kỳ", "value": act["semester"] or "-", "inline": True},
            {
                "name": "Thao tác nhanh",
                "value": (
                    "👉 [Mở cổng đăng ký doantn.iuh.edu.vn](https://doantn.iuh.edu.vn/login.html)\n"
                    f"📅 [Thêm nhanh vào Google Calendar]({cal_url})"
                ),
                "inline": False,
            },
        ],
        "footer": {"text": "IUH ĐRL Watcher (VPS 24/7) • Đăng ký xong KHÔNG tự hủy được, kiểm tra kỹ lịch trước khi bấm!"},
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    send_discord(webhook, {"content": "🚨 **Có slot ĐRL đang mở trên `doantn.iuh.edu.vn`!**", "embeds": [embed]})


def send_expired_alert() -> None:
    target = CONFIG["PRIVATE_DISCORD_WEBHOOK_URL"] or CONFIG["DISCORD_WEBHOOK_URL"]
    if not target:
        return
    embed = {
        "title": "🔑 Phiên đăng nhập doantn.iuh.edu.vn trên VPS đã hết hạn",
        "url": "https://doantn.iuh.edu.vn/login.html",
        "color": 0xEF4444,
        "description": (
            "Trang `doantn.iuh.edu.vn` có CAPTCHA nên VPS không tự đăng nhập lại.\n\n"
            "**Cập nhật lại trong 5 giây:**\n"
            "1. Mở `doantn.iuh.edu.vn/login.html` trên Chrome và đăng nhập tay.\n"
            "2. Bấm icon **IUH ĐRL Sync** → bấm **🔄 Đồng bộ phiên lên Cloud (1 click)**."
        ),
        "footer": {"text": f"Nhắc lại sau {CONFIG['SESSION_EXPIRED_COOLDOWN_HOURS']} giờ nếu chưa cập nhật"},
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    send_discord(target, {"content": "⚠️ **Cần đồng bộ lại phiên `doantn.iuh.edu.vn` cho VPS!**", "embeds": [embed]})


def check_once(notify: bool = True) -> dict:
    with STATE_LOCK:
        state = load_state()
        cookie = state.get("cookie", "")
        ua = state.get("user_agent", "")

    if not cookie:
        log("SKIP: Chưa có Cookie. Hãy bấm nút 'Đồng bộ phiên lên Cloud' trên Chrome Extension.")
        return {"ok": False, "error": "Chưa có cookie."}

    try:
        html_text = fetch_doanvien(cookie, ua)
    except Exception as e:
        log(f"ERROR fetch doanvien.html: {e}")
        return {"ok": False, "error": str(e)}

    if is_login_page(html_text):
        log("SESSION_EXPIRED: Server trả về login.html.")
        with STATE_LOCK:
            state = load_state()
            now_ts = time.time()
            cooldown = CONFIG["SESSION_EXPIRED_COOLDOWN_HOURS"] * 3600
            if notify and (now_ts - state.get("expired_notified_at", 0) >= cooldown):
                try:
                    send_expired_alert()
                    state["expired_notified_at"] = now_ts
                    save_state(state)
                except Exception as e:
                    log(f"ERROR send_expired_alert: {e}")
        return {"ok": False, "sessionValid": False, "error": "Phiên đã hết hạn (chuyển về login.html)."}

    acts = parse_doantn_table(html_text)
    target_sem = CONFIG["TARGET_SEMESTER"]
    if target_sem:
        acts = [a for a in acts if target_sem in a["semester"]]

    alerts_sent = 0
    with STATE_LOCK:
        state = load_state()
        state["expired_notified_at"] = 0
        prev_map = state.get("activities", {})
        baseline_done = state.get("baseline_done", False)

        for a in acts:
            old_state = prev_map.get(a["id"])
            if notify and baseline_done:
                if (old_state is None and a["state"] == "OPEN") or (old_state is not None and old_state != "OPEN" and a["state"] == "OPEN"):
                    try:
                        send_activity_alert(a, is_reopen=(old_state is not None))
                        alerts_sent += 1
                    except Exception as e:
                        log(f"ERROR send_activity_alert: {e}")
            prev_map[a["id"]] = a["state"]

        state["activities"] = prev_map
        state["baseline_done"] = True
        save_state(state)

    open_count = sum(1 for a in acts if a["state"] == "OPEN")
    if notify and alerts_sent == 0 and CONFIG["NOTIFY_NO_CHANGE"] and CONFIG["DISCORD_WEBHOOK_URL"]:
        try:
            send_discord(
                CONFIG["DISCORD_WEBHOOK_URL"],
                {
                    "embeds": [
                        {
                            "title": "🔎 Đã quét doantn.iuh.edu.vn — Chưa có slot mới",
                            "description": f"Hiện có **{len(acts)}** hoạt động trên bảng Đăng ký tham gia (**{open_count}** đang mở). Vẫn đang canh tự động!",
                            "color": 0x64748B,
                            "footer": {"text": "IUH ĐRL Watcher • Báo cáo định kỳ"},
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        }
                    ]
                },
            )
        except Exception as e:
            log(f"ERROR send heartbeat: {e}")

    tag = "CHECK" if notify else "KEEP_ALIVE"
    log(f"{tag} OK: {len(acts)} hoạt động ({open_count} đang mở), báo Discord: {alerts_sent}.")
    return {"ok": True, "sessionValid": True, "count": len(acts), "openCount": open_count, "alerts": alerts_sent}


class SyncHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return  # Giảm log ồn

    def _send_json(self, code: int, obj: dict) -> None:
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/health":
            self._send_json(200, {"ok": True, "time": now_vn_str()})
        else:
            self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self):
        if self.path != "/sync":
            self._send_json(404, {"ok": False, "error": "Not found"})
            return

        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > 65536:
            self._send_json(400, {"ok": False, "error": "Payload không hợp lệ."})
            return

        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            self._send_json(400, {"ok": False, "error": "JSON không hợp lệ."})
            return

        expected = CONFIG["SYNC_SECRET"]
        if not expected or not secrets.compare_digest(str(body.get("secret", "")).strip(), expected):
            self._send_json(403, {"ok": False, "error": "Sai mã SYNC_SECRET."})
            return

        cookie = normalize_cookie(body.get("cookie", ""))
        if not cookie:
            self._send_json(400, {"ok": False, "error": "Thiếu cookie."})
            return

        with STATE_LOCK:
            state = load_state()
            state["cookie"] = cookie
            if body.get("userAgent"):
                state["user_agent"] = str(body["userAgent"])[:300]
            state["expired_notified_at"] = 0
            save_state(state)

        res = check_once(notify=True)
        self._send_json(200 if res.get("ok") else 400, res)


def scheduler_loop() -> None:
    check_sec = max(60, CONFIG["CHECK_INTERVAL_MINUTES"] * 60)
    keep_sec = CONFIG["KEEP_ALIVE_MINUTES"] * 60
    last_check = 0.0
    last_keep = 0.0

    while True:
        now = time.time()
        if now - last_check >= check_sec:
            check_once(notify=True)
            last_check = time.time()
            last_keep = last_check
        elif keep_sec > 0 and now - last_keep >= keep_sec:
            check_once(notify=False)
            last_keep = time.time()
        time.sleep(15)


def main() -> None:
    if not CONFIG["SYNC_SECRET"]:
        generated = secrets.token_hex(16)
        CONFIG["SYNC_SECRET"] = generated
        log(f"CẢNH BÁO: Chưa đặt SYNC_SECRET trong .env — đang dùng mã tạm: {generated}")

    t = threading.Thread(target=scheduler_loop, daemon=True)
    t.start()

    addr = (CONFIG["SYNC_HOST"], CONFIG["SYNC_PORT"])
    httpd = ThreadingHTTPServer(addr, SyncHandler)
    log(
        f"IUH DRL Watcher VPS đang chạy tại http://{addr[0]}:{addr[1]}/sync "
        f"(quét mỗi {CONFIG['CHECK_INTERVAL_MINUTES']}p, giữ phiên mỗi {CONFIG['KEEP_ALIVE_MINUTES']}p)."
    )
    httpd.serve_forever()


if __name__ == "__main__":
    main()
