/**
 * Watchers.gs
 * Tầng 1: Theo dõi nguồn công khai 24/7 (youth.iuh.edu.vn WP API & ctsv.iuh.edu.vn)
 * Tầng 2: Theo dõi trực tiếp cổng doantn.iuh.edu.vn bằng session cookie do người dùng tự đăng nhập
 */

var PUBLIC_ENDPOINTS = {
  YOUTH_WP_API: 'https://youth.iuh.edu.vn/wp-json/wp/v2/posts?per_page=10',
  CTSV_EVENTS: 'https://ctsv.iuh.edu.vn/news.html@217@Tin-tuc-Su-kien',
  CTSV_NOTICES: 'https://ctsv.iuh.edu.vn/news.html@150@Thong-bao'
};

function runAllWatchers_() {
  var cfg = getConfig();
  var sheets = initSheets();
  var stateMap = loadStateMap_(sheets.stateSheet);
  var isFirstRun = !cfg.baselineInitialized;
  var alertsSent = 0;
  var seededCount = 0;

  // Tầng 2: doantn.iuh.edu.vn (ưu tiên cao nhất vì có số slot thật)
  if (cfg.doantnCookie) {
    try {
      var doantnRes = runDoantnWatcher_(cfg, sheets, stateMap, isFirstRun, alertsSent);
      alertsSent = doantnRes.alertsSent;
      seededCount += doantnRes.seededCount;
    } catch (e) {
      appendRunLog_(sheets.logSheet, 'DOANTN', 'ERROR', e.message);
    }
  } else {
    appendRunLog_(sheets.logSheet, 'DOANTN', 'SKIP', 'Chưa nhập Cookie doantn.iuh.edu.vn (đang chỉ canh nguồn công khai).');
  }

  // Tầng 1: youth.iuh.edu.vn & ctsv.iuh.edu.vn (công khai 24/7, không vướng CAPTCHA)
  if (cfg.enablePublicWatchers) {
    try {
      var pubRes = runPublicWatchers_(cfg, sheets, stateMap, isFirstRun, alertsSent);
      alertsSent = pubRes.alertsSent;
      seededCount += pubRes.seededCount;
    } catch (e) {
      appendRunLog_(sheets.logSheet, 'PUBLIC', 'ERROR', e.message);
    }
  }

  if (isFirstRun) {
    setConfigProp(PROP_KEYS.BASELINE_INITIALIZED, 'true');
    appendRunLog_(sheets.logSheet, 'SYSTEM', 'INIT', 'Đã khởi tạo baseline gồm ' + seededCount + ' mục.');
    if (cfg.discordWebhookUrl) {
      sendSimpleInfoDiscord_(
        cfg,
        '✅ IUH ĐRL Watcher đã khởi tạo thành công!',
        'Đã ghi nhận **' + seededCount + '** hoạt động hiện có làm mốc ban đầu (không spam tin cũ).\n' +
        'Từ bây giờ, hệ thống sẽ tự động báo ngay khi bảng **Đăng ký tham gia** trên `doantn.iuh.edu.vn` có:\n' +
        '• **Hoạt động mới** đang mở đăng ký\n' +
        '• **Slot trống mở lại** từ trạng thái `Đã đủ số lượng`',
        DISCORD_COLORS.GREEN,
        false
      );
    }
  }

  return { alertsSent: alertsSent, seededCount: seededCount, isFirstRun: isFirstRun };
}

function runDoantnWatcher_(cfg, sheets, stateMap, isFirstRun, alertsSent) {
  var seededCount = 0;
  var resp = UrlFetchApp.fetch(cfg.doantnPortalUrl, {
    method: 'get',
    followRedirects: true,
    muteHttpExceptions: true,
    headers: {
      'Cookie': cfg.doantnCookie,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) IUH-DRL-Watcher/1.0'
    }
  });

  var code = resp.getResponseCode();
  var html = resp.getContentText('UTF-8');

  if (code !== 200) {
    appendRunLog_(sheets.logSheet, 'DOANTN', 'HTTP_' + code, 'Không tải được ' + cfg.doantnPortalUrl);
    return { alertsSent: alertsSent, seededCount: seededCount };
  }

  if (isDoantnLoginPage_(html)) {
    handleSessionExpired_(cfg, sheets.logSheet);
    return { alertsSent: alertsSent, seededCount: seededCount };
  }

  // Session còn sống → xóa cờ báo hết hạn nếu có
  if (cfg.sessionExpiredNotifiedAt) {
    deleteConfigProp(PROP_KEYS.SESSION_EXPIRED_NOTIFIED_AT);
  }

  var activities = parseDoantnActivities_(html, cfg.doantnPortalUrl);
  var openCount = 0;

  for (var i = 0; i < activities.length; i++) {
    var act = activities[i];

    // Lọc theo học kỳ nếu người dùng có cài TARGET_SEMESTER
    if (cfg.targetSemester && act.semester && act.semester.indexOf(cfg.targetSemester) === -1) {
      continue;
    }

    if (act.state === 'OPEN') openCount++;
    if (act.state === 'REGISTERED') {
      ensureRegisteredInTracker_(sheets.trackerSheet, act);
    }

    var prev = stateMap[act.id];
    var slotDisplay = act.unlimited
      ? 'Không giới hạn'
      : (act.registered !== null && act.capacity !== null ? act.registered + '/' + act.capacity : act.statusText);

    var eventType = null;
    if (!prev) {
      if (isFirstRun) {
        seededCount++;
      } else if (act.state === 'OPEN') {
        eventType = 'NEW_OPEN';
      } else if (act.state === 'FULL' && cfg.notifyNewFull) {
        eventType = 'NEW_FULL';
      }
    } else if (prev.state !== 'OPEN' && act.state === 'OPEN') {
      eventType = 'SLOT_REOPENED';
    }

    // Gửi báo động ngay nếu có slot mới / mở lại (chỉ đọc trang chi tiết khi cần báo)
    if (eventType && cfg.discordWebhookUrl && alertsSent < cfg.maxAlertsPerRun) {
      var detailText = fetchDoantnDetailText_(act.url, cfg.doantnPortalUrl, cfg.doantnCookie);
      var schedule = extractEventSchedule_(act.title + '\n' + detailText, cfg.defaultDurationMinutes);
      var calCheck = checkCalendarAvailability_(schedule, cfg);
      sendDoantnActivityAlert_(cfg, act, eventType, schedule, calCheck);
      alertsSent++;
    }

    upsertStateRow_(sheets.stateSheet, stateMap, {
      id: act.id,
      source: 'DOANTN',
      title: act.title,
      semester: act.semester,
      points: act.points,
      slot: slotDisplay,
      state: act.state,
      deadline: act.deadline,
      url: act.url
    });
  }

  appendRunLog_(
    sheets.logSheet,
    'DOANTN',
    'OK',
    'Quét ' + activities.length + ' HĐ (' + openCount + ' đang mở, báo mới: ' + alertsSent + ').'
  );
  return { alertsSent: alertsSent, seededCount: seededCount };
}

function fetchDoantnDetailText_(detailUrl, portalUrl, cookie) {
  if (!detailUrl || detailUrl === portalUrl) return '';
  try {
    var r = UrlFetchApp.fetch(detailUrl, {
      method: 'get',
      followRedirects: true,
      muteHttpExceptions: true,
      headers: {
        'Cookie': cookie,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) IUH-DRL-Watcher/1.0'
      }
    });
    if (r.getResponseCode() === 200) {
      return stripHtml_(r.getContentText('UTF-8')).slice(0, 4000);
    }
  } catch (e) {
    // Bỏ qua nếu trang chi tiết lỗi
  }
  return '';
}

function handleSessionExpired_(cfg, logSheet) {
  var now = Date.now();
  var cooldownMs = cfg.sessionExpiredCooldownHours * 3600000;
  var shouldNotify = !cfg.sessionExpiredNotifiedAt || (now - cfg.sessionExpiredNotifiedAt) >= cooldownMs;

  appendRunLog_(logSheet, 'DOANTN', 'SESSION_EXPIRED', 'Phiên đăng nhập hết hạn (trả về trang CAPTCHA login).');

  if (shouldNotify && cfg.discordWebhookUrl) {
    sendSessionExpiredAlert_(cfg);
    setConfigProp(PROP_KEYS.SESSION_EXPIRED_NOTIFIED_AT, String(now));
  }
}

function runPublicWatchers_(cfg, sheets, stateMap, isFirstRun, alertsSent) {
  var seededCount = 0;
  var collected = [];

  // 1) Đoàn trường IUH (WordPress JSON API)
  try {
    var yr = UrlFetchApp.fetch(PUBLIC_ENDPOINTS.YOUTH_WP_API, { muteHttpExceptions: true });
    if (yr.getResponseCode() === 200) {
      collected = collected.concat(parseYouthWpPosts_(yr.getContentText('UTF-8')));
    }
  } catch (e) {
    appendRunLog_(sheets.logSheet, 'YOUTH', 'ERROR', e.message);
  }

  // 2) Phòng CTSV IUH (Tin tức - Sự kiện & Thông báo)
  var ctsvPages = [
    { url: PUBLIC_ENDPOINTS.CTSV_EVENTS, label: 'Tin tức - Sự kiện' },
    { url: PUBLIC_ENDPOINTS.CTSV_NOTICES, label: 'Thông báo SV' }
  ];
  for (var c = 0; c < ctsvPages.length; c++) {
    try {
      var cr = UrlFetchApp.fetch(ctsvPages[c].url, { muteHttpExceptions: true });
      if (cr.getResponseCode() === 200) {
        collected = collected.concat(parseCtsvNewsList_(cr.getContentText('UTF-8'), ctsvPages[c].label));
      }
    } catch (e) {
      appendRunLog_(sheets.logSheet, 'CTSV', 'ERROR', e.message);
    }
  }

  var newCount = 0;
  for (var i = 0; i < collected.length; i++) {
    var item = collected[i];
    if (stateMap[item.id]) continue;

    if (isFirstRun) {
      seededCount++;
    } else {
      var searchHaystack = item.title + ' ' + (item.contentText || '');
      if (matchesKeywordFilter_(searchHaystack, cfg.publicKeywordFilter)) {
        newCount++;
        if (cfg.discordWebhookUrl && alertsSent < cfg.maxAlertsPerRun) {
          var bodyText = item.contentText || '';
          if (!bodyText && item.source === 'CTSV') {
            bodyText = fetchPublicDetailText_(item.url);
          }
          var schedule = extractEventSchedule_(item.title + '\n' + bodyText, cfg.defaultDurationMinutes);
          var calCheck = checkCalendarAvailability_(schedule, cfg);
          sendPublicNewsAlert_(cfg, item, schedule, calCheck);
          alertsSent++;
        }
      }
    }

    upsertStateRow_(sheets.stateSheet, stateMap, {
      id: item.id,
      source: item.source,
      title: item.title,
      semester: item.category || '',
      points: '',
      slot: 'Tin công khai',
      state: 'SEEN',
      deadline: item.publishedAt || '',
      url: item.url
    });
  }

  appendRunLog_(
    sheets.logSheet,
    'PUBLIC',
    'OK',
    'Kiểm tra ' + collected.length + ' tin công khai (tin mới khớp từ khóa: ' + newCount + ').'
  );
  return { alertsSent: alertsSent, seededCount: seededCount };
}

function fetchPublicDetailText_(url) {
  try {
    var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (r.getResponseCode() === 200) {
      return stripHtml_(r.getContentText('UTF-8')).slice(0, 4000);
    }
  } catch (e) {
    // ignore
  }
  return '';
}
