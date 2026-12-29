/**
 * Main.gs
 * Điểm vào chính, menu quản trị ngay trong Google Sheets, Trigger 24/7 (15p / 30p / 1h)
 * và endpoint doPost() nhận đồng bộ Cookie 1-click từ Chrome Extension (không cần F12).
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🎯 IUH ĐRL Watcher')
    .addItem('1️⃣ Khởi tạo bảng tính', 'initSheets')
    .addItem('2️⃣ Cài Webhook kênh chung (bạn bè)', 'promptSetDiscordWebhook')
    .addItem('🔒 Cài Webhook kênh riêng (lịch cá nhân & hết phiên)', 'promptSetPrivateWebhook')
    .addItem('3️⃣ Cập nhật Cookie doantn thủ công', 'promptSetDoantnCookie')
    .addItem('🔑 Xem mã đồng bộ 1-click (Chrome Extension)', 'showSyncSetupInfo')
    .addItem('⚙️ Cài đặt (Học kỳ / Tin công khai / Đệm giờ)', 'promptAdvancedSettings')
    .addSeparator()
    .addItem('🔔 Gửi tin nhắn test Discord', 'testDiscordWebhook')
    .addItem('▶️ Chạy kiểm tra ngay', 'runWatcherManual')
    .addSeparator()
    .addItem('⏰ Bật canh 24/7 — mỗi 30 phút (khuyên dùng)', 'setupTrigger30m')
    .addItem('⏰ Bật canh 24/7 — mỗi 1 tiếng', 'setupTrigger1h')
    .addItem('⚡ Bật canh 24/7 — mỗi 15 phút (giữ phiên PHP bền hơn)', 'setupTrigger15m')
    .addItem('⏹️ Tắt canh tự động', 'removeTriggers')
    .addSeparator()
    .addItem('📅 Tạo lịch nhắc tự đánh giá ĐRL HK2', 'promptCreateSelfEvalReminder')
    .addToUi();
}

/**
 * Endpoint Web App nhận đồng bộ Cookie 1-click từ Chrome Extension IUH ĐRL Sync.
 * Bảo vệ bằng SYNC_SECRET (chỉ người sở hữu mã mới gửi được).
 */
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) ? e.postData.contents : '{}');
    var expectedSecret = getOrCreateSyncSecret_();

    if (!body.secret || String(body.secret).trim() !== expectedSecret) {
      return jsonResponse_({ ok: false, error: 'Sai mã SYNC_SECRET.' });
    }

    var rawCookie = String(body.cookie || '').trim();
    if (!rawCookie) {
      return jsonResponse_({ ok: false, error: 'Thiếu cookie.' });
    }

    var normalized = normalizeCookieInput_(rawCookie);
    setConfigProp(PROP_KEYS.DOANTN_COOKIE, normalized);
    deleteConfigProp(PROP_KEYS.SESSION_EXPIRED_NOTIFIED_AT);

    var cfg = getConfig();
    var r = UrlFetchApp.fetch(cfg.doantnPortalUrl, {
      method: 'get',
      followRedirects: true,
      muteHttpExceptions: true,
      headers: {
        'Cookie': cfg.doantnCookie,
        'User-Agent': body.userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36'
      }
    });
    var html = r.getContentText('UTF-8');
    var sheets = initSheets();

    if (isDoantnLoginPage_(html)) {
      appendRunLog_(sheets.logSheet, 'SYNC', 'EXPIRED', 'Nhận cookie từ Extension nhưng server vẫn chuyển về login.html.');
      return jsonResponse_({ ok: false, sessionValid: false, error: 'Cookie đã hết hạn hoặc bị khóa theo IP máy. Hãy đăng nhập lại trên trình duyệt.' });
    }

    var acts = parseDoantnActivities_(html, cfg.doantnPortalUrl);
    appendRunLog_(sheets.logSheet, 'SYNC', 'OK', 'Đồng bộ 1-click thành công! Đọc được ' + acts.length + ' hoạt động trên doanvien.html.');
    return jsonResponse_({ ok: true, sessionValid: true, count: acts.length });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function showSyncSetupInfo() {
  var secret = getOrCreateSyncSecret_();
  var ui = SpreadsheetApp.getUi();
  ui.alert(
    'Thông tin kết nối Chrome Extension (Đồng bộ Cookie 1-click)',
    'Mã SYNC_SECRET của riêng bạn (giữ kín):\n' + secret + '\n\n' +
    'Cách bật 1 lần duy nhất:\n' +
    '1. Mở Tiện ích mở rộng -> Apps Script -> nút "Triển khai" (Deploy) -> "Tùy chọn triển khai mới" -> chọn "Ứng dụng web".\n' +
    '2. Quyền truy cập: "Bất kỳ ai" (đã được bảo vệ bằng SYNC_SECRET ở trên) -> bấm "Triển khai" -> copy Web App URL.\n' +
    '3. Dán Web App URL và SYNC_SECRET vào tiện ích Chrome "IUH ĐRL Sync" -> từ nay chỉ cần bấm 1 nút để cập nhật phiên!',
    ui.ButtonSet.OK
  );
}

/**
 * Hàm được Trigger 24/7 gọi định kỳ.
 */
function runWatcher() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    runAllWatchers_();
  } finally {
    lock.releaseLock();
  }
}

function runWatcherManual() {
  var ui = SpreadsheetApp.getUi();
  try {
    var res = runAllWatchers_();
    ui.alert(
      'Hoàn tất kiểm tra',
      res.isFirstRun
        ? 'Đã khởi tạo mốc ban đầu với ' + res.seededCount + ' mục. Từ lần chạy sau sẽ báo ngay khi có HĐ mới hoặc slot mở lại!'
        : 'Đã quét xong! Số thông báo mới gửi sang Discord: ' + res.alertsSent + '.\nXem chi tiết trong tab NhatKy_Chay.',
      ui.ButtonSet.OK
    );
  } catch (e) {
    ui.alert('Có lỗi khi chạy', e.message, ui.ButtonSet.OK);
  }
}

function promptSetDiscordWebhook() {
  var ui = SpreadsheetApp.getUi();
  var resp = ui.prompt(
    'Cài đặt Webhook kênh chung (#canh-slot-drl)',
    'Dán Webhook URL của kênh chung (bạn & bạn bè cùng xem).\nLịch Google Calendar cá nhân mặc định sẽ KHÔNG bị lộ ra kênh chung này.',
    ui.ButtonSet.OK_CANCEL
  );
  if (resp.getSelectedButton() !== ui.Button.OK) return;

  var url = resp.getResponseText().trim();
  if (!/^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\//i.test(url)) {
    ui.alert('URL không hợp lệ', 'Webhook URL phải bắt đầu bằng https://discord.com/api/webhooks/...', ui.ButtonSet.OK);
    return;
  }

  setConfigProp(PROP_KEYS.DISCORD_WEBHOOK_URL, url);
  initSheets();
  ui.alert('Đã lưu Webhook kênh chung!', 'Hãy bấm "🔔 Gửi tin nhắn test Discord" để kiểm tra kết nối.', ui.ButtonSet.OK);
}

function promptSetPrivateWebhook() {
  var ui = SpreadsheetApp.getUi();
  var resp = ui.prompt(
    'Cài đặt Webhook kênh riêng tư (chỉ mình bạn xem)',
    'Tạo 1 kênh riêng tư trong server Discord (chỉ mình bạn có quyền xem), copy Webhook URL dán vào đây.\n' +
    'Kênh này sẽ nhận: (1) Đối chiếu Google Calendar cá nhân của bạn, (2) Cảnh báo hết phiên Cookie.\n' +
    '(Để trống và bấm OK nếu muốn xóa kênh riêng.)',
    ui.ButtonSet.OK_CANCEL
  );
  if (resp.getSelectedButton() !== ui.Button.OK) return;

  var url = resp.getResponseText().trim();
  if (!url) {
    deleteConfigProp(PROP_KEYS.PRIVATE_DISCORD_WEBHOOK_URL);
    ui.alert('Đã xóa kênh riêng', 'Hệ thống sẽ chỉ dùng kênh chung.', ui.ButtonSet.OK);
    return;
  }
  if (!/^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\//i.test(url)) {
    ui.alert('URL không hợp lệ', 'Webhook URL phải bắt đầu bằng https://discord.com/api/webhooks/...', ui.ButtonSet.OK);
    return;
  }

  setConfigProp(PROP_KEYS.PRIVATE_DISCORD_WEBHOOK_URL, url);
  ui.alert('Đã lưu Webhook kênh riêng!', 'Lịch cá nhân & cảnh báo hết phiên sẽ gửi riêng vào kênh này.', ui.ButtonSet.OK);
}

function promptSetDoantnCookie() {
  var ui = SpreadsheetApp.getUi();
  var resp = ui.prompt(
    'Cập nhật Cookie doantn.iuh.edu.vn',
    'Dán giá trị PHPSESSID (hoặc nguyên dòng cookie:) sau khi đăng nhập doantn.iuh.edu.vn.\n' +
    '(Mẹo: cài Chrome Extension "IUH ĐRL Sync" để cập nhật bằng 1 click mà không cần mở F12!)',
    ui.ButtonSet.OK_CANCEL
  );
  if (resp.getSelectedButton() !== ui.Button.OK) return;

  var raw = resp.getResponseText().trim();
  if (!raw) {
    deleteConfigProp(PROP_KEYS.DOANTN_COOKIE);
    ui.alert('Đã xóa Cookie', 'Đã tạm dừng canh bảng Đăng ký tham gia trên doantn.iuh.edu.vn.', ui.ButtonSet.OK);
    return;
  }

  var normalized = normalizeCookieInput_(raw);
  setConfigProp(PROP_KEYS.DOANTN_COOKIE, normalized);
  deleteConfigProp(PROP_KEYS.SESSION_EXPIRED_NOTIFIED_AT);

  var cfg = getConfig();
  try {
    var r = UrlFetchApp.fetch(cfg.doantnPortalUrl, {
      method: 'get',
      followRedirects: true,
      muteHttpExceptions: true,
      headers: { 'Cookie': cfg.doantnCookie }
    });
    var html = r.getContentText('UTF-8');
    if (isDoantnLoginPage_(html)) {
      ui.alert(
        'Cookie chưa vào được trang bên trong',
        'Trang vẫn chuyển về đăng nhập (do phiên hết hạn sau ~24 phút không hoạt động hoặc khóa theo IP).\n' +
        'Hãy bấm F5 trên doanvien.html, đăng nhập lại rồi cập nhật ngay lập tức.',
        ui.ButtonSet.OK
      );
    } else {
      var list = parseDoantnActivities_(html, cfg.doantnPortalUrl);
      ui.alert(
        'Kết nối doantn.iuh.edu.vn thành công!',
        'Đã đọc được ' + list.length + ' hoạt động trong tab "Đăng ký tham gia".',
        ui.ButtonSet.OK
      );
    }
  } catch (e) {
    ui.alert('Đã lưu Cookie nhưng lỗi khi kiểm tra', e.message, ui.ButtonSet.OK);
  }
}

function promptAdvancedSettings() {
  var ui = SpreadsheetApp.getUi();
  var cfg = getConfig();

  var r1 = ui.prompt(
    '1/3 — Lọc theo Học kỳ (tùy chọn)',
    'Hiện tại: "' + (cfg.targetSemester || 'Tất cả') + '"\nVí dụ nhập: 2/2026 - 2027 (hoặc gõ ALL để nhận tất cả).',
    ui.ButtonSet.OK_CANCEL
  );
  if (r1.getSelectedButton() === ui.Button.CANCEL) return;
  var semInput = r1.getResponseText().trim();
  if (semInput.toUpperCase() === 'ALL') setConfigProp(PROP_KEYS.TARGET_SEMESTER, '');
  else if (semInput) setConfigProp(PROP_KEYS.TARGET_SEMESTER, semInput);

  var r2 = ui.prompt(
    '2/3 — Bật hay Tắt nguồn tin tức chung (youth.iuh.edu.vn & ctsv.iuh.edu.vn)?',
    'Hiện tại: ' + (cfg.enablePublicWatchers ? 'ĐANG BẬT' : 'ĐANG TẮT (chỉ canh bảng Đăng ký tham gia doantn)') +
    '\nNhập ON để bật, OFF để tắt, hoặc để trống để giữ nguyên:',
    ui.ButtonSet.OK_CANCEL
  );
  if (r2.getSelectedButton() === ui.Button.CANCEL) return;
  var pubInput = r2.getResponseText().trim().toUpperCase();
  if (pubInput === 'ON') setConfigProp(PROP_KEYS.ENABLE_PUBLIC_WATCHERS, 'true');
  else if (pubInput === 'OFF') setConfigProp(PROP_KEYS.ENABLE_PUBLIC_WATCHERS, 'false');

  var r3 = ui.prompt(
    '3/3 — Khoảng đệm di chuyển Google Calendar (phút)',
    'Hiện tại: ' + cfg.bufferMinutes + ' phút.\nNhập số mới (vd: 30) hoặc để trống để giữ nguyên:',
    ui.ButtonSet.OK_CANCEL
  );
  if (r3.getSelectedButton() === ui.Button.CANCEL) return;
  var buf = parseInt(r3.getResponseText().trim(), 10);
  if (!isNaN(buf) && buf >= 0 && buf <= 180) {
    setConfigProp(PROP_KEYS.BUFFER_MINUTES, String(buf));
  }

  ui.alert('Đã lưu cài đặt!', 'Cấu hình mới sẽ áp dụng ngay từ lần chạy tiếp theo.', ui.ButtonSet.OK);
}

function testDiscordWebhook() {
  var ui = SpreadsheetApp.getUi();
  var cfg = getConfig();
  try {
    sendSimpleInfoDiscord_(
      cfg,
      '🎉 Test kết nối IUH ĐRL Watcher (Kênh chung) thành công!',
      '• **Chế độ theo dõi**: ' + (cfg.enablePublicWatchers ? 'doantn + youth/ctsv' : 'Chỉ bảng Đăng ký tham gia (doantn.iuh.edu.vn)') + '\n' +
      '• **Quyền riêng tư**: ' + (cfg.showPersonalCalendarInShared ? 'Hiện lịch cá nhân' : 'Ẩn lịch cá nhân (an toàn để mời bạn bè) ✅') + '\n' +
      '• **Cookie doantn**: ' + (cfg.doantnCookie ? 'Đã kết nối ✅' : 'Chưa kết nối ⚠️'),
      DISCORD_COLORS.GREEN,
      false
    );

    if (cfg.privateDiscordWebhookUrl) {
      var now = new Date();
      var calCheck = checkCalendarAvailability_(
        { start: now, end: new Date(now.getTime() + 3600000), dateOnly: false, location: 'IUH' },
        cfg
      );
      sendSimpleInfoDiscord_(
        cfg,
        '🔒 Test kênh riêng tư (Google Calendar) thành công!',
        '• **Kiểm tra thử 1 giờ tới trên lịch của bạn**: ' + calCheck.label + '\n' +
        '• **Mục tiêu ĐRL HK2**: ' + cfg.goalPoints + ' điểm (Xuất sắc)',
        DISCORD_COLORS.BLUE,
        true
      );
    }

    ui.alert('Thành công!', 'Kiểm tra Discord của bạn — tin nhắn test đã được gửi!', ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Lỗi gửi test', e.message, ui.ButtonSet.OK);
  }
}

function setupTrigger15m() {
  setupTriggerMinutes_(15, 'mỗi 15 phút (giữ phiên PHP bền hơn)');
}

function setupTrigger30m() {
  setupTriggerMinutes_(30, 'mỗi 30 phút');
}

function setupTrigger1h() {
  removeTriggers_(true);
  ScriptApp.newTrigger('runWatcher')
    .timeBased()
    .everyHours(1)
    .create();

  var sheets = initSheets();
  appendRunLog_(sheets.logSheet, 'SYSTEM', 'TRIGGER_ON', 'Đã bật lịch chạy tự động 24/7 mỗi 1 tiếng.');
  try {
    SpreadsheetApp.getUi().alert('Đã bật canh tự động!', 'Hệ thống sẽ kiểm tra mỗi 1 tiếng một lần (24/7).', SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (e) {}
}

// Giữ alias tương thích ngược nếu người dùng gọi tên cũ
function setupTriggers() {
  setupTrigger30m();
}

function setupTriggerMinutes_(minutes, label) {
  removeTriggers_(true);
  ScriptApp.newTrigger('runWatcher')
    .timeBased()
    .everyMinutes(minutes)
    .create();

  var sheets = initSheets();
  appendRunLog_(sheets.logSheet, 'SYSTEM', 'TRIGGER_ON', 'Đã bật lịch chạy tự động 24/7 ' + label + '.');
  try {
    SpreadsheetApp.getUi().alert(
      'Đã bật canh tự động 24/7!',
      'Hệ thống sẽ tự kiểm tra ' + label + ' kể cả khi tắt máy tính.',
      SpreadsheetApp.getUi().ButtonSet.OK
    );
  } catch (e) {}
}

function removeTriggers() {
  removeTriggers_(false);
}

function removeTriggers_(silent) {
  var triggers = ScriptApp.getProjectTriggers();
  var removed = 0;
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'runWatcher') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  if (!silent) {
    var sheets = initSheets();
    appendRunLog_(sheets.logSheet, 'SYSTEM', 'TRIGGER_OFF', 'Đã tắt ' + removed + ' trigger chạy tự động.');
    try {
      SpreadsheetApp.getUi().alert('Đã tắt canh tự động', 'Đã gỡ ' + removed + ' lịch chạy nền.', SpreadsheetApp.getUi().ButtonSet.OK);
    } catch (e) {}
  }
}

function promptCreateSelfEvalReminder() {
  var ui = SpreadsheetApp.getUi();
  var resp = ui.prompt(
    'Tạo lịch nhắc Tự đánh giá ĐRL cuối HK2',
    'Quy định IUH: Không tự đánh giá ĐRL sẽ nhận 0 điểm cả học kỳ!\nNhập ngày nhắc dự kiến dạng DD/MM/YYYY (ví dụ: 15/05/2027):',
    ui.ButtonSet.OK_CANCEL
  );
  if (resp.getSelectedButton() !== ui.Button.OK) return;

  var m = resp.getResponseText().trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) {
    ui.alert('Sai định dạng ngày', 'Vui lòng nhập dạng DD/MM/YYYY (ví dụ 15/05/2027).', ui.ButtonSet.OK);
    return;
  }

  var start = buildVnDate_(m[3], m[2], m[1], 19, 0);
  var end = buildVnDate_(m[3], m[2], m[1], 20, 0);
  var cal = getTargetCalendar_(getConfig().calendarId);
  var ev = cal.createEvent(
    '⚠️ NHẮC QUAN TRỌNG: Tự đánh giá Điểm Rèn Luyện HK2 (IUH)',
    start,
    end,
    {
      description: 'Đăng nhập https://doantn.iuh.edu.vn/login.html để tự đánh giá ĐRL và rà soát toàn bộ điểm hoạt động đã tham gia trong HK2. (Không tự đánh giá = 0 điểm!)'
    }
  );
  ev.addPopupReminder(1440);
  ev.addPopupReminder(120);

  ui.alert('Đã tạo lịch nhắc!', 'Đã thêm sự kiện nhắc tự đánh giá ĐRL vào Google Calendar ngày ' + resp.getResponseText().trim() + '.', ui.ButtonSet.OK);
}
