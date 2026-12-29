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
