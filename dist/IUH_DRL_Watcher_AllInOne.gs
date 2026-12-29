/**
 * IUH DRL Watcher - All-in-One Google Apps Script Bundle (v2)
 * Chi canh bang Dang ky tham gia tren doantn.iuh.edu.vn, ho tro kenh chung ban be + 30p/1h + dong bo 1-click.
 */

// ============================================================================
// FILE: Config.gs
// ============================================================================
/**
 * Config.gs
 * Quản lý cấu hình lưu an toàn trong Script Properties (không lộ ra ô bảng tính).
 */

var DEFAULT_CONFIG = {
  DISCORD_WEBHOOK_URL: '',
  PRIVATE_DISCORD_WEBHOOK_URL: '', // Tùy chọn: kênh riêng chỉ mình bạn xem lịch Google Calendar & báo hết phiên
  DOANTN_COOKIE: '',
  DOANTN_PORTAL_URL: 'https://doantn.iuh.edu.vn/doanvien.html',
  CALENDAR_ID: 'primary',
  BUFFER_MINUTES: 30,
  DEFAULT_DURATION_MINUTES: 120,
  TARGET_SEMESTER: '', // Để trống = theo dõi mọi học kỳ; vd: "2/2026 - 2027"
  GOAL_POINTS: 90,
  NOTIFY_NEW_FULL_ACTIVITIES: 'false',
  ENABLE_PUBLIC_WATCHERS: 'false', // Mặc định TẮT tin tức chung, chỉ báo bảng "Đăng ký tham gia" trên doantn.iuh.edu.vn
  SHOW_PERSONAL_CALENDAR_IN_SHARED: 'false', // Ẩn chi tiết lịch cá nhân khỏi kênh Discord chung khi mời bạn bè
  PUBLIC_KEYWORD_FILTER: 'đăng ký|điểm rèn luyện|đrl|hội thảo|tuyên truyền|tập huấn|hiến máu|tình nguyện|cuộc thi|diễn đàn|chuyên đề|học bổng|sinh viên 5 tốt|tự đánh giá',
  MAX_ALERTS_PER_RUN: 5,
  SESSION_EXPIRED_COOLDOWN_HOURS: 6,
  TIMEZONE: 'Asia/Ho_Chi_Minh'
};

var PROP_KEYS = {
  DISCORD_WEBHOOK_URL: 'DISCORD_WEBHOOK_URL',
  PRIVATE_DISCORD_WEBHOOK_URL: 'PRIVATE_DISCORD_WEBHOOK_URL',
  DOANTN_COOKIE: 'DOANTN_COOKIE',
  DOANTN_PORTAL_URL: 'DOANTN_PORTAL_URL',
  CALENDAR_ID: 'CALENDAR_ID',
  BUFFER_MINUTES: 'BUFFER_MINUTES',
  DEFAULT_DURATION_MINUTES: 'DEFAULT_DURATION_MINUTES',
  TARGET_SEMESTER: 'TARGET_SEMESTER',
  GOAL_POINTS: 'GOAL_POINTS',
  NOTIFY_NEW_FULL_ACTIVITIES: 'NOTIFY_NEW_FULL_ACTIVITIES',
  ENABLE_PUBLIC_WATCHERS: 'ENABLE_PUBLIC_WATCHERS',
  SHOW_PERSONAL_CALENDAR_IN_SHARED: 'SHOW_PERSONAL_CALENDAR_IN_SHARED',
  PUBLIC_KEYWORD_FILTER: 'PUBLIC_KEYWORD_FILTER',
  SESSION_EXPIRED_NOTIFIED_AT: 'SESSION_EXPIRED_NOTIFIED_AT',
  BASELINE_INITIALIZED: 'BASELINE_INITIALIZED',
  SYNC_SECRET: 'SYNC_SECRET'
};

function getConfig() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();

  return {
    discordWebhookUrl: (all[PROP_KEYS.DISCORD_WEBHOOK_URL] || DEFAULT_CONFIG.DISCORD_WEBHOOK_URL).trim(),
    privateDiscordWebhookUrl: (all[PROP_KEYS.PRIVATE_DISCORD_WEBHOOK_URL] || DEFAULT_CONFIG.PRIVATE_DISCORD_WEBHOOK_URL).trim(),
    doantnCookie: normalizeCookieInput_(all[PROP_KEYS.DOANTN_COOKIE] || DEFAULT_CONFIG.DOANTN_COOKIE),
    doantnPortalUrl: (all[PROP_KEYS.DOANTN_PORTAL_URL] || DEFAULT_CONFIG.DOANTN_PORTAL_URL).trim(),
    calendarId: (all[PROP_KEYS.CALENDAR_ID] || DEFAULT_CONFIG.CALENDAR_ID).trim(),
    bufferMinutes: toPositiveInt_(all[PROP_KEYS.BUFFER_MINUTES], DEFAULT_CONFIG.BUFFER_MINUTES),
    defaultDurationMinutes: toPositiveInt_(all[PROP_KEYS.DEFAULT_DURATION_MINUTES], DEFAULT_CONFIG.DEFAULT_DURATION_MINUTES),
    targetSemester: (all[PROP_KEYS.TARGET_SEMESTER] || DEFAULT_CONFIG.TARGET_SEMESTER).trim(),
    goalPoints: toPositiveInt_(all[PROP_KEYS.GOAL_POINTS], DEFAULT_CONFIG.GOAL_POINTS),
    notifyNewFull: String(all[PROP_KEYS.NOTIFY_NEW_FULL_ACTIVITIES] || DEFAULT_CONFIG.NOTIFY_NEW_FULL_ACTIVITIES).toLowerCase() === 'true',
    enablePublicWatchers: String(
      all[PROP_KEYS.ENABLE_PUBLIC_WATCHERS] !== undefined
        ? all[PROP_KEYS.ENABLE_PUBLIC_WATCHERS]
        : DEFAULT_CONFIG.ENABLE_PUBLIC_WATCHERS
    ).toLowerCase() === 'true',
    showPersonalCalendarInShared: String(
      all[PROP_KEYS.SHOW_PERSONAL_CALENDAR_IN_SHARED] !== undefined
        ? all[PROP_KEYS.SHOW_PERSONAL_CALENDAR_IN_SHARED]
        : DEFAULT_CONFIG.SHOW_PERSONAL_CALENDAR_IN_SHARED
    ).toLowerCase() === 'true',
    publicKeywordFilter: all[PROP_KEYS.PUBLIC_KEYWORD_FILTER] !== undefined
      ? String(all[PROP_KEYS.PUBLIC_KEYWORD_FILTER])
      : DEFAULT_CONFIG.PUBLIC_KEYWORD_FILTER,
    maxAlertsPerRun: DEFAULT_CONFIG.MAX_ALERTS_PER_RUN,
    sessionExpiredCooldownHours: DEFAULT_CONFIG.SESSION_EXPIRED_COOLDOWN_HOURS,
    timezone: DEFAULT_CONFIG.TIMEZONE,
    baselineInitialized: all[PROP_KEYS.BASELINE_INITIALIZED] === 'true',
    sessionExpiredNotifiedAt: Number(all[PROP_KEYS.SESSION_EXPIRED_NOTIFIED_AT] || 0),
    syncSecret: (all[PROP_KEYS.SYNC_SECRET] || '').trim()
  };
}

function setConfigProp(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
}

function deleteConfigProp(key) {
  PropertiesService.getScriptProperties().deleteProperty(key);
}

function getOrCreateSyncSecret_() {
  var cfg = getConfig();
  if (cfg.syncSecret) return cfg.syncSecret;
  var secret = Utilities.getUuid().replace(/-/g, '');
  setConfigProp(PROP_KEYS.SYNC_SECRET, secret);
  return secret;
}

/**
 * Chuẩn hóa chuỗi cookie người dùng dán vào:
 * - Chấp nhận chỉ giá trị PHPSESSID (vd: "abc123...")
 * - Hoặc dạng "PHPSESSID=abc123..."
 * - Hoặc nguyên dòng header "Cookie: PHPSESSID=..."
 */
function normalizeCookieInput_(raw) {
  if (!raw) return '';
  var s = String(raw).trim();
  if (!s) return '';
  s = s.replace(/^cookie\s*:\s*/i, '').trim();
  if (s.indexOf('=') === -1) {
    return 'PHPSESSID=' + s;
  }
  return s;
}

function toPositiveInt_(val, fallback) {
  var n = parseInt(val, 10);
  return isNaN(n) || n < 0 ? fallback : n;
}

// ============================================================================
// FILE: Parsers.gs
// ============================================================================
/**
 * Parsers.gs
 * Bộ phân tích HTML/JSON cho doantn.iuh.edu.vn, ctsv.iuh.edu.vn, youth.iuh.edu.vn
 * và trích xuất ngày/giờ/địa điểm tiếng Việt.
 */

function decodeHtmlEntities_(str) {
  if (!str) return '';
  var map = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&#039;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&ndash;': '–',
    '&mdash;': '—',
    '&ldquo;': '“',
    '&rdquo;': '”',
    '&lsquo;': '‘',
    '&rsquo;': '’',
    '&hellip;': '…',
    '&ecirc;': 'ê',
    '&aacute;': 'á',
    '&agrave;': 'à',
    '&atilde;': 'ã',
    '&acirc;': 'â',
    '&oacute;': 'ó',
    '&ograve;': 'ò',
    '&ocirc;': 'ô',
    '&uacute;': 'ú',
    '&iacute;': 'í'
  };
  var out = String(str).replace(/&[a-zA-Z0-9#]+;/g, function (entity) {
    if (map[entity]) return map[entity];
    var numMatch = entity.match(/^&#(\d+);$/);
    if (numMatch) return String.fromCharCode(parseInt(numMatch[1], 10));
    var hexMatch = entity.match(/^&#x([0-9a-fA-F]+);$/i);
    if (hexMatch) return String.fromCharCode(parseInt(hexMatch[1], 16));
    return entity;
  });
  return out;
}

function stripHtml_(html) {
  if (!html) return '';
  var text = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  text = decodeHtmlEntities_(text);
  return text.replace(/[ \t\r]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

function collapseSpaces_(str) {
  return decodeHtmlEntities_(String(str || ''))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveUrl_(baseUrl, href) {
  if (!href) return '';
  var clean = decodeHtmlEntities_(String(href).trim());
  if (!clean || clean === '#' || /^javascript:/i.test(clean)) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  var originMatch = String(baseUrl).match(/^(https?:\/\/[^\/]+)/i);
  var origin = originMatch ? originMatch[1] : baseUrl.replace(/\/+$/, '');
  if (clean.charAt(0) === '/') return origin + clean;
  return origin + '/' + clean.replace(/^\.\//, '');
}

/**
 * Kiểm tra trang trả về từ doantn.iuh.edu.vn có phải trang đăng nhập (hết session) không.
 */
function isDoantnLoginPage_(html) {
  if (!html) return true;
  var s = String(html);
  return (
    /id=["']frmLogin["']/i.test(s) ||
    /name=["']security_code["']/i.test(s) ||
    /name=["']btLogin["']/i.test(s) ||
    /captcha\/captcha\.php/i.test(s) ||
    /http-equiv=["']refresh["'][^>]*url\s*=\s*[^"']*login\.html/i.test(s) ||
    /location(?:\.href)?\s*=\s*["'][^"']*login\.html/i.test(s)
  );
}

/**
 * Phân tích bảng "Đăng ký tham gia" trên doantn.iuh.edu.vn.
 * Cột bảng: [TT | Hoạt động(T/gia) | Học kỳ | Điểm tích luỹ | Kết thúc đăng ký | Đăng ký]
 */
function parseDoantnActivities_(html, baseUrl) {
  var origin = baseUrl || 'https://doantn.iuh.edu.vn/';
  var results = [];
  var seenIds = {};

  var tableRegex = /<table[\s\S]*?<\/table>/gi;
  var tables = String(html || '').match(tableRegex) || [];

  for (var t = 0; t < tables.length; t++) {
    var tableHtml = tables[t];
    var isTargetTable =
      /Hoạt\s*động/i.test(tableHtml) &&
      (/Điểm\s*tích\s*lu/i.test(tableHtml) || /Kết\s*thúc\s*đăng\s*ký/i.test(tableHtml));

    if (!isTargetTable) continue;

    var rowRegex = /<tr[\s\S]*?<\/tr>/gi;
    var rows = tableHtml.match(rowRegex) || [];

    for (var r = 0; r < rows.length; r++) {
      var rowHtml = rows[r];
      if (/<th\b/i.test(rowHtml)) continue;

      var cellMatches = rowHtml.match(/<td[\s\S]*?<\/td>/gi);
      if (!cellMatches || cellMatches.length < 6) continue;

      var ttText = collapseSpaces_(cellMatches[0]);
      if (!/^\d+$/.test(ttText)) continue;

      var nameCellHtml = cellMatches[1];
      var nameRaw = collapseSpaces_(nameCellHtml);
      var semester = collapseSpaces_(cellMatches[2]);
      var pointsText = collapseSpaces_(cellMatches[3]);
      var deadline = collapseSpaces_(cellMatches[4]);
      var actionCellHtml = cellMatches[5];
      var actionText = collapseSpaces_(actionCellHtml);

      if (!nameRaw) continue;

      // Trích link chi tiết (href hoặc onclick chứa URL)
      var detailHref = '';
      var hrefMatch = nameCellHtml.match(/href=["']([^"']+)["']/i);
      if (hrefMatch) {
        detailHref = resolveUrl_(origin, hrefMatch[1]);
      }
      if (!detailHref) {
        var onclickMatch = nameCellHtml.match(/['"]([^'"]*(?:\.html|\.php|detail|hoatdong)[^'"]*)['"]/i);
        if (onclickMatch) {
          detailHref = resolveUrl_(origin, onclickMatch[1]);
        }
      }

      // Phân tích (registered/capacity) hoặc (Ko giới hạn)
      var registered = null;
      var capacity = null;
      var unlimited = false;

      var slotMatch = nameRaw.match(/\((\d+)\s*\/\s*(\d+)\)/);
      if (slotMatch) {
        registered = parseInt(slotMatch[1], 10);
        capacity = parseInt(slotMatch[2], 10);
      } else if (/\((?:ko|không)\s*giới\s*hạn\)/i.test(nameRaw)) {
        unlimited = true;
      }

      var cleanTitle = nameRaw
        .replace(/\(\d+\s*\/\s*\d+\)/g, '')
        .replace(/\((?:ko|không)\s*giới\s*hạn\)/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      var pointsNum = parseFloat(pointsText.replace(',', '.'));
      if (isNaN(pointsNum)) pointsNum = 0;

      // Xác định trạng thái mở / full / đã đăng ký / đã kết thúc
      var state = classifyDoantnState_(actionText, actionCellHtml, registered, capacity, unlimited);

      var stableKey = buildDoantnActivityKey_(cleanTitle, semester, deadline, detailHref);
      if (seenIds[stableKey]) continue;
      seenIds[stableKey] = true;

      results.push({
        id: stableKey,
        source: 'DOANTN',
        title: cleanTitle,
        rawTitle: nameRaw,
        semester: semester,
        points: pointsNum,
        deadline: deadline,
        registered: registered,
        capacity: capacity,
        unlimited: unlimited,
        slotsRemaining: (registered !== null && capacity !== null) ? Math.max(0, capacity - registered) : null,
        statusText: actionText,
        state: state, // OPEN | FULL | REGISTERED | CLOSED
        url: detailHref || origin
      });
    }
  }

  return results;
}

function classifyDoantnState_(actionText, actionCellHtml, registered, capacity, unlimited) {
  var lower = String(actionText || '').toLowerCase();
  if (/đã\s*đăng\s*ký/i.test(lower)) return 'REGISTERED';
  if (/đã\s*kết\s*thúc|hết\s*hạn/i.test(lower)) return 'CLOSED';
  if (/đã\s*đủ\s*số\s*lượng|hết\s*chỗ|full/i.test(lower)) return 'FULL';

  if (registered !== null && capacity !== null && registered >= capacity && capacity > 0) {
    return 'FULL';
  }

  if (/đăng\s*ký/i.test(lower) || /ConfirmRegister/i.test(actionCellHtml || '')) {
    return 'OPEN';
  }

  if (unlimited || (registered !== null && capacity !== null && registered < capacity)) {
    return 'OPEN';
  }

  return 'CLOSED';
}

function buildDoantnActivityKey_(title, semester, deadline, detailHref) {
  if (detailHref) {
    var idMatch = detailHref.match(/(?:id=|@detail@|hoatdong[-_/]?)(\d+)/i);
    if (idMatch) {
      return 'DOANTN_' + idMatch[1];
    }
  }
  var norm = normalizeSlugKey_(title + '_' + semester + '_' + deadline);
  return 'DOANTN_' + norm.slice(0, 80);
}

function normalizeSlugKey_(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Phân tích danh sách bài viết từ ctsv.iuh.edu.vn (Tin tức - Sự kiện / Thông báo).
 */
function parseCtsvNewsList_(html, categoryLabel) {
  var baseUrl = 'https://ctsv.iuh.edu.vn/';
  var items = [];
  var seen = {};
  var s = String(html || '');

  // Khớp thẻ <a> có href="news.html@detail@<cat>@<id>@..." (dù title đứng trước hay sau href)
  var anchorRegex = /<a\b([^>]*href=["'](news\.html@detail@(\d+)@(\d+)@[^"']+)["'][^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = anchorRegex.exec(s)) !== null) {
    var attrs = m[1];
    var relHref = m[2];
    var catId = m[3];
    var artId = m[4];
    var innerText = collapseSpaces_(m[5]);

    var key = 'CTSV_' + catId + '_' + artId;
    if (seen[key]) continue;

    var titleMatch = attrs.match(/title=["']([^"']+)["']/i);
    var title = titleMatch ? collapseSpaces_(titleMatch[1]) : innerText;
    if (!title || title.length < 6) continue;

    seen[key] = true;
    items.push({
      id: key,
      source: 'CTSV',
      category: categoryLabel || ('Cat ' + catId),
      title: title,
      url: resolveUrl_(baseUrl, relHref)
    });
  }

  return items;
}

/**
 * Phân tích JSON trả về từ WordPress REST API của youth.iuh.edu.vn.
 */
function parseYouthWpPosts_(jsonText) {
  var data = JSON.parse(jsonText);
  if (!Array.isArray(data)) return [];

  var items = [];
  for (var i = 0; i < data.length; i++) {
    var p = data[i];
    if (!p || !p.id) continue;
    var title = collapseSpaces_(p.title && p.title.rendered ? p.title.rendered : '');
    var contentText = stripHtml_(p.content && p.content.rendered ? p.content.rendered : (p.excerpt && p.excerpt.rendered ? p.excerpt.rendered : ''));
    items.push({
      id: 'YOUTH_' + p.id,
      source: 'YOUTH',
      category: 'Đoàn trường IUH',
      title: title,
      publishedAt: p.date || '',
      url: p.link || 'https://youth.iuh.edu.vn/',
      contentText: contentText
    });
  }
  return items;
}

/**
 * Kiểm tra tiêu đề/nội dung có liên quan đến từ khóa săn ĐRL / sự kiện không.
 */
function matchesKeywordFilter_(text, filterPattern) {
  if (!filterPattern || !String(filterPattern).trim()) return true;
  try {
    var regex = new RegExp(filterPattern, 'i');
    return regex.test(String(text || ''));
  } catch (e) {
    return true;
  }
}

/**
 * Trích xuất thời gian diễn ra và địa điểm từ văn bản tiếng Việt.
 * Trả về: { start: Date|null, end: Date|null, dateOnly: boolean, matchedText: string, location: string }
 */
function extractEventSchedule_(text, defaultDurationMinutes) {
  var durationMin = defaultDurationMinutes || 120;
  var clean = String(text || '').replace(/\u00A0/g, ' ');
  var location = extractLocation_(clean);

  // 1) Dạng khoảng giờ + ngày: "07h30 - 11h00 ngày 05/01/2027" hoặc "từ 08:00 đến 11:30, 12-01-2027"
  var rangeBeforeDate = clean.match(
    /(?:từ\s*)?(\d{1,2})\s*[hHgG:]\s*(\d{2})\s*(?:-|–|—|đến|tới)\s*(\d{1,2})\s*[hHgG:]\s*(\d{2})(?:[^0-9]{0,25}?)(?:ngày\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{4})/i
  );
  if (rangeBeforeDate) {
    var s1 = buildVnDate_(rangeBeforeDate[7], rangeBeforeDate[6], rangeBeforeDate[5], rangeBeforeDate[1], rangeBeforeDate[2]);
    var e1 = buildVnDate_(rangeBeforeDate[7], rangeBeforeDate[6], rangeBeforeDate[5], rangeBeforeDate[3], rangeBeforeDate[4]);
    if (s1 && e1 && e1 > s1) {
      return { start: s1, end: e1, dateOnly: false, matchedText: rangeBeforeDate[0].trim(), location: location };
    }
  }

  // 2) Dạng ngày trước + khoảng giờ: "ngày 05/01/2027 (07h30 - 11h00)" hoặc "29/12/2026 từ 19h00 đến 21h00"
  var dateBeforeRange = clean.match(
    /(?:ngày\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{4})(?:[^0-9]{0,25}?)(?:từ\s*|lúc\s*)?(\d{1,2})\s*[hHgG:]\s*(\d{2})\s*(?:-|–|—|đến|tới)\s*(\d{1,2})\s*[hHgG:]\s*(\d{2})/i
  );
  if (dateBeforeRange) {
    var s2 = buildVnDate_(dateBeforeRange[3], dateBeforeRange[2], dateBeforeRange[1], dateBeforeRange[4], dateBeforeRange[5]);
    var e2 = buildVnDate_(dateBeforeRange[3], dateBeforeRange[2], dateBeforeRange[1], dateBeforeRange[6], dateBeforeRange[7]);
    if (s2 && e2 && e2 > s2) {
      return { start: s2, end: e2, dateOnly: false, matchedText: dateBeforeRange[0].trim(), location: location };
    }
  }

  // 3) Dạng giờ đơn + ngày: "19h00, 29/12/2026" hoặc "08:30 ngày 05/01/2027"
  var timeBeforeDate = clean.match(
    /(?:lúc\s*|vào\s*)?(\d{1,2})\s*[hHgG:]\s*(\d{2})(?:[^0-9]{0,20}?)(?:ngày\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{4})/i
  );
  if (timeBeforeDate) {
    var s3 = buildVnDate_(timeBeforeDate[5], timeBeforeDate[4], timeBeforeDate[3], timeBeforeDate[1], timeBeforeDate[2]);
    if (s3) {
      var e3 = new Date(s3.getTime() + durationMin * 60000);
      return { start: s3, end: e3, dateOnly: false, matchedText: timeBeforeDate[0].trim(), location: location };
    }
  }

  // 4) Dạng ngày + giờ đơn: "ngày 29/12/2026 lúc 19h00"
  var dateBeforeTime = clean.match(
    /(?:ngày\s*)?(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{4})(?:[^0-9]{0,20}?)(?:lúc\s*|vào\s*)?(\d{1,2})\s*[hHgG:]\s*(\d{2})/i
  );
  if (dateBeforeTime) {
    var s4 = buildVnDate_(dateBeforeTime[3], dateBeforeTime[2], dateBeforeTime[1], dateBeforeTime[4], dateBeforeTime[5]);
    if (s4) {
      var e4 = new Date(s4.getTime() + durationMin * 60000);
      return { start: s4, end: e4, dateOnly: false, matchedText: dateBeforeTime[0].trim(), location: location };
    }
  }

  // 5) Chỉ có ngày (dd/mm/yyyy hoặc dd-mm-yyyy)
  var dateOnlyMatch = clean.match(/(?:ngày|thời gian[^0-9]{0,20})?\b(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(202\d)\b/i);
  if (dateOnlyMatch) {
    var dOnly = buildVnDate_(dateOnlyMatch[3], dateOnlyMatch[2], dateOnlyMatch[1], 7, 0);
    if (dOnly) {
      var dEnd = buildVnDate_(dateOnlyMatch[3], dateOnlyMatch[2], dateOnlyMatch[1], 21, 0);
      return { start: dOnly, end: dEnd, dateOnly: true, matchedText: dateOnlyMatch[0].trim(), location: location };
    }
  }

  return { start: null, end: null, dateOnly: false, matchedText: '', location: location };
}

function buildVnDate_(yearStr, monthStr, dayStr, hourStr, minStr) {
  var y = parseInt(yearStr, 10);
  var m = parseInt(monthStr, 10);
  var d = parseInt(dayStr, 10);
  var hh = parseInt(hourStr, 10);
  var mm = parseInt(minStr, 10);

  if (m < 1 || m > 12 || d < 1 || d > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  // Tạo thời gian chuẩn múi giờ Việt Nam (UTC+7, không có DST)
  var dt = new Date(Date.UTC(y, m - 1, d, hh - 7, mm, 0));
  if (isNaN(dt.getTime())) return null;
  return dt;
}

function extractLocation_(text) {
  if (!text) return '';
  var explicit = text.match(/(?:địa\s*điểm|tại\s*phòng|tại\s*hội\s*trường|hình\s*thức)\s*[:\-]\s*([^\n.;]{3,90})/i);
  if (explicit) return explicit[1].trim();

  var hall = text.match(/\b((?:Hội\s*trường|Phòng|Sân|Nhà|Cơ\s*sở)\s+[A-Z0-9][^\n,.;]{1,50})/i);
  if (hall) return hall[1].trim();

  if (/\b(online|trực\s*tuyến|zoom|ms\s*teams|google\s*meet)\b/i.test(text)) {
    return 'Trực tuyến (Online)';
  }
  return '';
}

// ============================================================================
// FILE: CalendarChecker.gs
// ============================================================================
/**
 * CalendarChecker.gs
 * Đối chiếu khung giờ hoạt động với Google Calendar cá nhân (có tính khoảng đệm di chuyển)
 * và tạo link 1-click để thêm hoạt động vào Google Calendar.
 */

/**
 * Kiểm tra lịch cá nhân trên Google Calendar.
 * Trả về:
 *  - status: 'FREE' | 'TIGHT' | 'CONFLICT' | 'DATE_ONLY' | 'UNKNOWN'
 *  - label: nhãn tiếng Việt có icon
 *  - summary: mô tả ngắn gọn các sự kiện trùng/sát giờ
 */
function checkCalendarAvailability_(schedule, cfg) {
  if (!schedule || !schedule.start || !schedule.end) {
    return {
      status: 'UNKNOWN',
      label: '⚪ CHƯA RÕ GIỜ (mở link xem chi tiết)',
      summary: 'Không tự đọc được ngày/giờ diễn ra từ trang web.'
    };
  }

  var cal = getTargetCalendar_(cfg.calendarId);
  if (!cal) {
    return {
      status: 'UNKNOWN',
      label: '⚪ KHÔNG ĐỌC ĐƯỢC LỊCH',
      summary: 'Kiểm tra lại CALENDAR_ID trong cài đặt.'
    };
  }

  // Trường hợp chỉ biết ngày, chưa rõ giờ cụ thể
  if (schedule.dateOnly) {
    var dayEvents = cal.getEvents(schedule.start, schedule.end);
    var busyDay = filterBusyEvents_(dayEvents);
    if (busyDay.length === 0) {
      return {
        status: 'FREE',
        label: '🟢 RẢNH CẢ NGÀY',
        summary: 'Ngày ' + formatVnDate_(schedule.start) + ' không có lịch bận nào.'
      };
    }
    var listDay = busyDay.slice(0, 4).map(function (ev) {
      return '• ' + formatEventSpan_(ev);
    }).join('\n');
    return {
      status: 'DATE_ONLY',
      label: '🟡 CẦN XEM GIỜ (ngày này có ' + busyDay.length + ' lịch)',
      summary: listDay
    };
  }

  // Kiểm tra trùng trực tiếp trong khung [start, end]
  var directEvents = filterBusyEvents_(cal.getEvents(schedule.start, schedule.end));
  if (directEvents.length > 0) {
    var conflictText = directEvents.slice(0, 3).map(function (ev) {
      return '• ' + formatEventSpan_(ev);
    }).join('\n');
    return {
      status: 'CONFLICT',
      label: '🔴 TRÙNG LỊCH',
      summary: conflictText
    };
  }

  // Kiểm tra khoảng đệm di chuyển [start - buffer, end + buffer]
  var bufferMs = (cfg.bufferMinutes || 30) * 60000;
  var bufferedStart = new Date(schedule.start.getTime() - bufferMs);
  var bufferedEnd = new Date(schedule.end.getTime() + bufferMs);
  var nearEvents = filterBusyEvents_(cal.getEvents(bufferedStart, bufferedEnd));

  if (nearEvents.length > 0) {
    var nearText = nearEvents.slice(0, 3).map(function (ev) {
      return '• ' + formatEventSpan_(ev);
    }).join('\n');
    return {
      status: 'TIGHT',
      label: '🟡 CẬN GIỜ (cách lịch khác < ' + cfg.bufferMinutes + ' phút)',
      summary: nearText
    };
  }

  return {
    status: 'FREE',
    label: '🟢 RẢNH — ĐĂNG KÝ ĐƯỢC',
    summary: 'Trống hoàn toàn (kể cả đệm ±' + cfg.bufferMinutes + ' phút).'
  };
}

function getTargetCalendar_(calendarId) {
  try {
    if (!calendarId || calendarId === 'primary') {
      return CalendarApp.getDefaultCalendar();
    }
    return CalendarApp.getCalendarById(calendarId) || CalendarApp.getDefaultCalendar();
  } catch (e) {
    return null;
  }
}

function filterBusyEvents_(events) {
  if (!events || !events.length) return [];
  var out = [];
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    // Bỏ qua sự kiện cả ngày dạng nhắc nhở ngày lễ nếu không chặn giờ (giữ lại sự kiện có giờ)
    if (ev.isAllDayEvent && ev.isAllDayEvent()) continue;
    out.push(ev);
  }
  return out;
}

function formatEventSpan_(ev) {
  var title = ev.getTitle ? ev.getTitle() : '(Không tiêu đề)';
  var start = ev.getStartTime ? formatVnTime_(ev.getStartTime()) : '';
  var end = ev.getEndTime ? formatVnTime_(ev.getEndTime()) : '';
  return start + '–' + end + ': ' + title;
}

function formatVnDate_(dt) {
  return Utilities.formatDate(dt, 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy');
}

function formatVnTime_(dt) {
  return Utilities.formatDate(dt, 'Asia/Ho_Chi_Minh', 'HH:mm');
}

function formatVnDateTime_(dt) {
  return Utilities.formatDate(dt, 'Asia/Ho_Chi_Minh', 'HH:mm dd/MM/yyyy');
}

/**
 * Tạo link 1-click mở Google Calendar đã điền sẵn tên HĐ, ngày giờ, địa điểm & lưu ý điểm danh.
 */
function buildGoogleCalendarTemplateUrl_(title, schedule, url, points) {
  var base = 'https://calendar.google.com/calendar/render?action=TEMPLATE';
  var params = [
    'text=' + encodeURIComponent('[ĐRL' + (points ? ' +' + points + 'đ' : '') + '] ' + title)
  ];

  if (schedule && schedule.start && schedule.end) {
    var fmt = schedule.dateOnly ? 'yyyyMMdd' : "yyyyMMdd'T'HHmmss'Z'";
    var tz = schedule.dateOnly ? 'Asia/Ho_Chi_Minh' : 'UTC';
    var startStr = Utilities.formatDate(schedule.start, tz, fmt);
    var endDate = schedule.dateOnly
      ? new Date(schedule.start.getTime() + 86400000)
      : schedule.end;
    var endStr = Utilities.formatDate(endDate, tz, fmt);
    params.push('dates=' + encodeURIComponent(startStr + '/' + endStr));
  }

  if (schedule && schedule.location) {
    params.push('location=' + encodeURIComponent(schedule.location));
  }

  var details = 'Nguồn: ' + (url || 'https://doantn.iuh.edu.vn/login.html') +
    '\nLưu ý IUH: Đăng ký xong không tự hủy được; vắng mặt có thể bị trừ 50%-100% điểm. Nhớ điểm danh và kiểm tra lại bảng điểm sau khi kết thúc!';
  params.push('details=' + encodeURIComponent(details));

  return base + '&' + params.join('&');
}

// ============================================================================
// FILE: DiscordNotifier.gs
// ============================================================================
/**
 * DiscordNotifier.gs
 * Gửi thông báo giàu định dạng (Discord Embed) qua Discord Webhook.
 * Hỗ trợ tách 2 kênh:
 *  - Kênh chung (DISCORD_WEBHOOK_URL): sạch, an toàn cho bạn bè cùng xem (không lộ lịch cá nhân)
 *  - Kênh riêng (PRIVATE_DISCORD_WEBHOOK_URL): đối chiếu Google Calendar cá nhân & nhắc hết phiên
 */

var DISCORD_COLORS = {
  GREEN: 0x22C55E,
  AMBER: 0xF59E0B,
  RED: 0xEF4444,
  BLUE: 0x3B82F6
};

function sendDiscordPayload_(webhookUrl, payload) {
  if (!webhookUrl) {
    throw new Error('Chưa cấu hình DISCORD_WEBHOOK_URL. Hãy vào menu "IUH ĐRL Watcher" -> "Cài đặt Webhook Discord".');
  }

  var resp = UrlFetchApp.fetch(webhookUrl, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  var code = resp.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('Discord Webhook trả về HTTP ' + code + ': ' + resp.getContentText().slice(0, 300));
  }
  Utilities.sleep(650); // Tránh đụng rate limit của Discord
  return true;
}

function sendDoantnActivityAlert_(cfg, activity, eventType, schedule, calCheck) {
  var isUrgent = (eventType === 'SLOT_REOPENED' || eventType === 'NEW_OPEN');

  var badge =
    eventType === 'SLOT_REOPENED' ? '🔥 SLOT VỪA MỞ LẠI' :
    eventType === 'NEW_OPEN' ? '🆕 HOẠT ĐỘNG MỚI ĐANG MỞ ĐĂNG KÝ' :
    '📌 HOẠT ĐỘNG MỚI (hiện đã đầy — đang canh mở lại)';

  var slotStr = activity.unlimited
    ? 'Không giới hạn'
    : (activity.registered !== null && activity.capacity !== null
      ? activity.registered + '/' + activity.capacity + ' (còn **' + activity.slotsRemaining + '** slot)'
      : activity.statusText);

  var timeStr = (schedule && schedule.start)
    ? (schedule.dateOnly
      ? formatVnDate_(schedule.start) + ' (chưa rõ giờ cụ thể)'
      : formatVnDateTime_(schedule.start) + ' → ' + formatVnTime_(schedule.end))
    : 'Chưa trích xuất được — bấm link xem chi tiết';

  var calUrl = buildGoogleCalendarTemplateUrl_(activity.title, schedule, activity.url, activity.points);

  // 1) Gửi lên kênh CHUNG (cho cả bạn & bạn bè)
  if (cfg.discordWebhookUrl) {
    var sharedFields = [
      { name: 'Điểm tích lũy', value: '**+' + (activity.points || '?') + ' điểm**', inline: true },
      { name: 'Slot', value: slotStr, inline: true },
      { name: 'Hạn đăng ký', value: activity.deadline || 'Chưa rõ', inline: true },
      { name: 'Thời gian diễn ra', value: timeStr, inline: false }
    ];

    if (schedule && schedule.location) {
      sharedFields.push({ name: 'Địa điểm', value: schedule.location, inline: true });
    }
    if (activity.semester) {
      sharedFields.push({ name: 'Học kỳ', value: activity.semester, inline: true });
    }

    // Chỉ hiện đối chiếu Google Calendar trên kênh chung nếu người dùng chủ động bật
    if (cfg.showPersonalCalendarInShared) {
      sharedFields.push({
        name: 'Đối chiếu Google Calendar',
        value: '**' + calCheck.label + '**\n' + calCheck.summary,
        inline: false
      });
    }

    sharedFields.push({
      name: 'Thao tác nhanh',
      value:
        '👉 [Mở cổng đăng ký doantn.iuh.edu.vn](https://doantn.iuh.edu.vn/login.html)\n' +
        (activity.url && activity.url !== cfg.doantnPortalUrl ? '📄 [Xem chi tiết hoạt động](' + activity.url + ')\n' : '') +
        '📅 [Thêm nhanh vào Google Calendar của bạn](' + calUrl + ')',
      inline: false
    });

    var sharedColor = eventType === 'NEW_FULL' ? DISCORD_COLORS.AMBER : DISCORD_COLORS.GREEN;
    if (cfg.showPersonalCalendarInShared) {
      if (calCheck.status === 'CONFLICT') sharedColor = DISCORD_COLORS.RED;
      else if (calCheck.status !== 'FREE') sharedColor = DISCORD_COLORS.AMBER;
    }

    sendDiscordPayload_(cfg.discordWebhookUrl, {
      content: isUrgent ? '🚨 **Có slot ĐRL đang mở trên `doantn.iuh.edu.vn`!**' : '',
      embeds: [{
        title: truncate_(badge + ' — ' + activity.title, 250),
        url: activity.url || cfg.doantnPortalUrl,
        color: sharedColor,
        fields: sharedFields,
        footer: { text: 'IUH ĐRL Watcher • Đăng ký xong KHÔNG tự hủy được, nhớ kiểm tra kỹ lịch trước khi bấm!' },
        timestamp: new Date().toISOString()
      }]
    });
  }

  // 2) Nếu có cài kênh RIÊNG (chỉ mình bạn thấy) -> gửi kèm kết quả đối chiếu Google Calendar cá nhân
  if (cfg.privateDiscordWebhookUrl) {
    var privColor =
      calCheck.status === 'FREE' ? DISCORD_COLORS.GREEN :
      calCheck.status === 'CONFLICT' ? DISCORD_COLORS.RED :
      DISCORD_COLORS.AMBER;

    sendDiscordPayload_(cfg.privateDiscordWebhookUrl, {
      content: (isUrgent && calCheck.status !== 'CONFLICT') ? '✅ **Lịch cá nhân của bạn phù hợp với HĐ mới mở!**' : '',
      embeds: [{
        title: truncate_('📅 Kiểm tra lịch cá nhân — ' + activity.title, 250),
        url: activity.url || cfg.doantnPortalUrl,
        color: privColor,
        fields: [
          { name: 'Trạng thái Google Calendar', value: '**' + calCheck.label + '**\n' + calCheck.summary, inline: false },
          { name: 'Thời gian', value: timeStr, inline: true },
          { name: 'Slot / Điểm', value: slotStr + ' • **+' + (activity.points || '?') + 'đ**', inline: true },
          { name: 'Thêm vào lịch', value: '📅 [Thêm nhanh vào Google Calendar](' + calUrl + ')', inline: false }
        ],
        footer: { text: 'Kênh riêng tư — chỉ mình bạn thấy chi tiết Google Calendar' },
        timestamp: new Date().toISOString()
      }]
    });
  }

  return true;
}

function sendPublicNewsAlert_(cfg, item, schedule, calCheck) {
  var color = DISCORD_COLORS.BLUE;
  var sourceLabel = item.source === 'YOUTH' ? 'Đoàn trường (youth.iuh.edu.vn)' : 'Phòng CTSV (ctsv.iuh.edu.vn)';
  var fields = [
    { name: 'Nguồn tin', value: sourceLabel + (item.category ? ' — ' + item.category : ''), inline: false }
  ];

  if (schedule && schedule.start) {
    var timeStr = schedule.dateOnly
      ? formatVnDate_(schedule.start)
      : formatVnDateTime_(schedule.start) + ' → ' + formatVnTime_(schedule.end);
    fields.push({ name: 'Thời gian phát hiện', value: timeStr, inline: true });
    if (schedule.location) {
      fields.push({ name: 'Địa điểm', value: schedule.location, inline: true });
    }
    if (cfg.showPersonalCalendarInShared) {
      fields.push({ name: 'Đối chiếu Google Calendar', value: '**' + calCheck.label + '**\n' + calCheck.summary, inline: false });
    }
  }

  var calUrl = buildGoogleCalendarTemplateUrl_(item.title, schedule, item.url, '');
  fields.push({
    name: 'Liên kết',
    value:
      '📰 [Đọc thông báo gốc](' + item.url + ')\n' +
      '👉 [Kiểm tra cổng đăng ký ĐRL](https://doantn.iuh.edu.vn/login.html)\n' +
      '📅 [Thêm vào Google Calendar](' + calUrl + ')',
    inline: false
  });

  return sendDiscordPayload_(cfg.discordWebhookUrl, {
    embeds: [{
      title: truncate_('📣 TIN MỚI IUH: ' + item.title, 250),
      url: item.url,
      color: color,
      fields: fields,
      footer: { text: 'IUH ĐRL Watcher • Nguồn công khai' },
      timestamp: new Date().toISOString()
    }]
  });
}

function sendSessionExpiredAlert_(cfg) {
  // Ưu tiên gửi vào kênh RIÊNG để không làm phiền bạn bè trong kênh chung
  var targetWebhook = cfg.privateDiscordWebhookUrl || cfg.discordWebhookUrl;
  if (!targetWebhook) return false;

  var embed = {
    title: '🔑 Phiên đăng nhập doantn.iuh.edu.vn đã hết hạn',
    url: 'https://doantn.iuh.edu.vn/login.html',
    color: DISCORD_COLORS.RED,
    description:
      'Trang `doantn.iuh.edu.vn` có CAPTCHA nên không tự đăng nhập lại được.\n\n' +
      '**Cách cập nhật trong 5 giây (không cần F12 nếu đã cài Chrome Extension):**\n' +
      '1. Đăng nhập lại [doantn.iuh.edu.vn/login.html](https://doantn.iuh.edu.vn/login.html).\n' +
      '2. Bấm icon tiện ích **IUH ĐRL Sync** trên thanh Chrome → bấm **🔄 Đồng bộ phiên lên Cloud**.\n\n' +
      '*(Hoặc cập nhật thủ công trong Google Sheet → 🎯 IUH ĐRL Watcher → Cập nhật Cookie.)*',
    footer: { text: 'Sẽ nhắc lại sau ' + cfg.sessionExpiredCooldownHours + ' giờ nếu chưa cập nhật' },
    timestamp: new Date().toISOString()
  };

  return sendDiscordPayload_(targetWebhook, {
    content: '⚠️ **Cần đăng nhập lại `doantn.iuh.edu.vn` để tiếp tục canh bảng Đăng ký tham gia!**',
    embeds: [embed]
  });
}

function sendSimpleInfoDiscord_(cfg, title, description, color, preferPrivate) {
  var target = (preferPrivate && cfg.privateDiscordWebhookUrl) ? cfg.privateDiscordWebhookUrl : cfg.discordWebhookUrl;
  return sendDiscordPayload_(target, {
    embeds: [{
      title: truncate_(title, 250),
      description: truncate_(description, 3900),
      color: color || DISCORD_COLORS.BLUE,
      timestamp: new Date().toISOString()
    }]
  });
}

function truncate_(str, maxLen) {
  var s = String(str || '');
  return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s;
}

// ============================================================================
// FILE: SheetStore.gs
// ============================================================================
/**
 * SheetStore.gs
 * Quản lý 3 trang tính trong Google Sheets:
 * 1. TrangThai_HoatDong : lưu snapshot chống spam báo lặp & phát hiện slot mở lại
 * 2. TheoDoi_DiemRL     : sổ theo dõi mục tiêu điểm rèn luyện HK2 (mục tiêu ≥ 90đ Xuất sắc)
 * 3. NhatKy_Chay        : lịch sử chạy 24/7 để dễ kiểm tra lỗi/trạng thái
 */

var SHEET_NAMES = {
  STATE: 'TrangThai_HoatDong',
  TRACKER: 'TheoDoi_DiemRL',
  LOG: 'NhatKy_Chay'
};

function initSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Không tìm thấy Google Spreadsheet đang mở.');

  // 1. TrangThai_HoatDong
  var stateSheet = getOrCreateSheet_(ss, SHEET_NAMES.STATE);
  if (stateSheet.getLastRow() === 0) {
    stateSheet.appendRow([
      'ID', 'Nguồn', 'Tiêu đề', 'Học kỳ', 'Điểm', 'Slot',
      'Trạng thái', 'Hạn ĐK', 'Link', 'Lần thấy đầu', 'Cập nhật cuối'
    ]);
    styleHeaderRow_(stateSheet, 11, '#1E3A8A');
    stateSheet.setFrozenRows(1);
    stateSheet.setColumnWidths(1, 1, 160);
    stateSheet.setColumnWidths(3, 1, 340);
    stateSheet.setColumnWidths(9, 1, 240);
  }

  // 2. TheoDoi_DiemRL
  var trackerSheet = getOrCreateSheet_(ss, SHEET_NAMES.TRACKER);
  if (trackerSheet.getLastRow() === 0) {
    var cfg = getConfig();
    trackerSheet.getRange('A1:G1').setValues([[
      'MỤC TIÊU ĐRL HK2', cfg.goalPoints, 'ĐIỂM NỀN MẶC ĐỊNH (tự điền)', 65,
      'ĐIỂM CỘNG DỰ KIẾN', '=SUMIF(F5:F100;"<>Hủy";D5:D100)', '=D1+F1'
    ]]);
    trackerSheet.getRange('A2:G2').setValues([[
      'Xếp loại mục tiêu', 'Xuất sắc (90-100)', 'Còn thiếu dự kiến', '=MAX(0;B1-G1)',
      'Đã xác nhận trên web', '=SUMIF(F5:F100;"Đã cộng điểm";D5:D100)', '=D1+F2'
    ]]);
    trackerSheet.getRange('A1:G2').setFontWeight('bold').setBackground('#EFF6FF');

    trackerSheet.getRange('A4:H4').setValues([[
      'Mã HĐ', 'Tên hoạt động', 'Học kỳ', 'Điểm (+)',
      'Ngày diễn ra', 'Trạng thái', 'Đã thêm Calendar?', 'Ghi chú / Link'
    ]]);
    styleHeaderRow_(trackerSheet, 8, '#0F766E', 4);
    trackerSheet.setFrozenRows(4);
    trackerSheet.setColumnWidths(2, 1, 340);
    trackerSheet.setColumnWidths(6, 1, 150);
    trackerSheet.setColumnWidths(8, 1, 260);
  }

  // 3. NhatKy_Chay
  var logSheet = getOrCreateSheet_(ss, SHEET_NAMES.LOG);
  if (logSheet.getLastRow() === 0) {
    logSheet.appendRow(['Thời gian', 'Nguồn', 'Trạng thái', 'Chi tiết']);
    styleHeaderRow_(logSheet, 4, '#334155');
    logSheet.setFrozenRows(1);
    logSheet.setColumnWidths(1, 1, 155);
    logSheet.setColumnWidths(4, 1, 460);
  }

  return { stateSheet: stateSheet, trackerSheet: trackerSheet, logSheet: logSheet };
}

function getOrCreateSheet_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  return sh;
}

function styleHeaderRow_(sheet, numCols, hexColor, rowIndex) {
  var r = rowIndex || 1;
  sheet.getRange(r, 1, 1, numCols)
    .setBackground(hexColor)
    .setFontColor('#FFFFFF')
    .setFontWeight('bold');
}

function loadStateMap_(stateSheet) {
  var map = {};
  var lastRow = stateSheet.getLastRow();
  if (lastRow < 2) return map;

  var values = stateSheet.getRange(2, 1, lastRow - 1, 11).getValues();
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var id = String(row[0] || '').trim();
    if (!id) continue;
    map[id] = {
      rowIndex: i + 2,
      id: id,
      source: String(row[1] || ''),
      title: String(row[2] || ''),
      semester: String(row[3] || ''),
      points: row[4],
      slot: String(row[5] || ''),
      state: String(row[6] || ''),
      deadline: String(row[7] || ''),
      url: String(row[8] || ''),
      firstSeen: String(row[9] || ''),
      lastUpdated: String(row[10] || '')
    };
  }
  return map;
}

function upsertStateRow_(stateSheet, stateMap, record) {
  var nowStr = formatVnDateTime_(new Date());
  var existing = stateMap[record.id];

  var rowValues = [
    record.id,
    record.source || '',
    record.title || '',
    record.semester || '',
    record.points !== undefined && record.points !== null ? record.points : '',
    record.slot || '',
    record.state || '',
    record.deadline || '',
    record.url || '',
    existing ? existing.firstSeen : nowStr,
    nowStr
  ];

  if (existing) {
    stateSheet.getRange(existing.rowIndex, 1, 1, 11).setValues([rowValues]);
    existing.state = record.state;
    existing.slot = record.slot;
    existing.lastUpdated = nowStr;
  } else {
    stateSheet.appendRow(rowValues);
    stateMap[record.id] = {
      rowIndex: stateSheet.getLastRow(),
      id: record.id,
      state: record.state,
      slot: record.slot,
      firstSeen: nowStr,
      lastUpdated: nowStr
    };
  }
}

/**
 * Tự động ghi nhận hoạt động có trạng thái "Đã đăng ký" vào bảng TheoDoi_DiemRL (không trùng lặp).
 */
function ensureRegisteredInTracker_(trackerSheet, activity) {
  var lastRow = trackerSheet.getLastRow();
  if (lastRow >= 5) {
    var ids = trackerSheet.getRange(5, 1, lastRow - 4, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || '').trim() === activity.id) return false;
    }
  }

  trackerSheet.appendRow([
    activity.id,
    activity.title,
    activity.semester || '',
    activity.points || 0,
    activity.deadline || '',
    'Đã đăng ký',
    'Chưa',
    activity.url || ''
  ]);
  return true;
}

function appendRunLog_(logSheet, source, status, detail) {
  try {
    var nowStr = formatVnDateTime_(new Date());
    logSheet.insertRowBefore(2);
    logSheet.getRange(2, 1, 1, 4).setValues([[nowStr, source, status, String(detail || '').slice(0, 500)]]);
    // Giữ tối đa 200 dòng nhật ký mới nhất để Sheet luôn nhẹ
    var maxRows = 205;
    if (logSheet.getLastRow() > maxRows) {
      logSheet.deleteRows(maxRows + 1, logSheet.getLastRow() - maxRows);
    }
  } catch (e) {
    // Không để lỗi ghi log làm gián đoạn luồng chính
  }
}

// ============================================================================
// FILE: Watchers.gs
// ============================================================================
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

// ============================================================================
// FILE: Main.gs
// ============================================================================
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

