/**
 * background.js (v2.0) — Canh trực tiếp bảng "Đăng ký tham gia" trên doantn.iuh.edu.vn
 *
 * Hỗ trợ 2 chế độ tự động:
 *  - Chế độ Nhóm (Cloudflare Worker): điền Worker URL + GROUP_KEY ->
 *      + Tự gửi kết quả quét về POST /report để Worker lọc trùng cho cả nhóm (không bao giờ spam đúp).
 *      + Bấm nút Sync gửi cookie lên POST /sync để Worker tự chạy 24/7 khi tắt máy.
 *  - Chế độ Cá nhân (trực tiếp Discord): chỉ cần điền Discord Webhook URL -> bắn thẳng về Discord.
 */

const ALARM_NAME = 'iuh_drl_check';
const DOANTN_URL = 'https://doantn.iuh.edu.vn/doanvien.html';
const EXPIRED_COOLDOWN_MS = 3 * 3600 * 1000;
const ERROR_COOLDOWN_MS = 2 * 3600 * 1000;

chrome.runtime.onInstalled.addListener(() => {
  restoreAlarmFromStorage().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  restoreAlarmFromStorage().catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'APPLY_ALARM') {
    applyAlarm(msg.intervalMin)
      .then((info) => sendResponse({ ok: true, ...info }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (msg.type === 'CHECK_NOW') {
    runLocalCheck(true)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (msg.type === 'SYNC_CLOUD') {
    syncCookieToCloud()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    runLocalCheck(false).catch(async (err) => {
      await recordStatus('ERROR', `Lỗi quét nền: ${err.message}`);
      await setBadge('!', '#ef4444');
    });
  }
});

async function restoreAlarmFromStorage() {
  const data = await chrome.storage.local.get(['intervalMin']);
  const mins = data.intervalMin !== undefined ? data.intervalMin : '15';
  await applyAlarm(mins);
}

async function applyAlarm(intervalMin) {
  await chrome.alarms.clear(ALARM_NAME);
  const mins = parseInt(intervalMin, 10);
  if (!isNaN(mins) && mins >= 1) {
    chrome.alarms.create(ALARM_NAME, { delayInMinutes: mins, periodInMinutes: mins });
    const nextRunAt = Date.now() + mins * 60000;
    await chrome.storage.local.set({ nextRunAt });
    return { active: true, intervalMin: mins, nextRunAt };
  }
  await chrome.storage.local.set({ nextRunAt: 0 });
  return { active: false, intervalMin: 0, nextRunAt: 0 };
}

async function recordStatus(status, message) {
  await chrome.storage.local.set({
    lastCheckedAt: Date.now(),
    lastStatus: status,
    lastMessage: message
  });
}

async function setBadge(text, color) {
  try {
    await chrome.action.setBadgeText({ text: String(text || '') });
    if (color) await chrome.action.setBadgeBackgroundColor({ color });
  } catch {
    // ignore
  }
}

function normalizeWorkerBaseUrl(rawUrl) {
  return String(rawUrl || '').trim().replace(/\/+(?:sync|report|health|test-discord)?$/i, '').replace(/\/+$/, '');
}

async function postDiscord(webhookUrl, body) {
  const resp = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`Discord HTTP ${resp.status} ${txt.slice(0, 120)}`);
  }
}

async function getDoantnCookieHeader() {
  const cookies = await chrome.cookies.getAll({ url: 'https://doantn.iuh.edu.vn/' });
  if (!cookies || cookies.length === 0) return '';
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

async function syncCookieToCloud() {
  const cfg = await chrome.storage.local.get(['webAppUrl', 'syncSecret', 'contributor']);
  if (!cfg.webAppUrl || !cfg.syncSecret) {
    return { ok: false, error: 'Chưa điền Cloudflare Worker / VPS URL hoặc Mã nhóm (GROUP_KEY).' };
  }
  const cookieHeader = await getDoantnCookieHeader();
  if (!cookieHeader) {
    return { ok: false, error: 'Không thấy cookie doantn.iuh.edu.vn. Hãy mở và đăng nhập doantn.iuh.edu.vn trước!' };
  }

  // Hỗ trợ cả Cloudflare Worker (base URL -> /sync), VPS (/sync), và Apps Script (/exec)
  const rawUrl = cfg.webAppUrl.trim();
  const syncEndpoint = /\/(?:sync|exec)$/i.test(rawUrl) ? rawUrl : `${normalizeWorkerBaseUrl(rawUrl)}/sync`;

  const resp = await fetch(syncEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      key: cfg.syncSecret,
      secret: cfg.syncSecret,
      cookie: cookieHeader,
      contributor: cfg.contributor || 'Thành viên',
      userAgent: navigator.userAgent
    })
  });
  const text = await resp.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: `Phản hồi không phải JSON (HTTP ${resp.status}). Kiểm tra lại URL.` };
  }
}

function isLoginPage(html) {
  return (
    /id=["']frmLogin["']/i.test(html) ||
    /name=["']security_code["']/i.test(html) ||
    /name=["']btLogin["']/i.test(html) ||
    /http-equiv=["']refresh["'][^>]*url\s*=\s*[^"']*login\.html/i.test(html) ||
    /location(?:\.href)?\s*=\s*["'][^"']*login\.html/i.test(html)
  );
}

function stripTags(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseTable(html) {
  const results = [];
  const seen = new Set();
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
  for (const tbl of tables) {
    if (!/Hoạt\s*động/i.test(tbl) || !(/Điểm\s*tích\s*lu/i.test(tbl) || /Kết\s*thúc\s*đăng\s*ký/i.test(tbl))) continue;
    const rows = tbl.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    for (const row of rows) {
      if (/<th\b/i.test(row)) continue;
      const tds = row.match(/<td[\s\S]*?<\/td>/gi);
      if (!tds || tds.length < 6) continue;
      if (!/^\d+$/.test(stripTags(tds[0]))) continue;

      const nameRaw = stripTags(tds[1]);
      const semester = stripTags(tds[2]);
      const points = stripTags(tds[3]);
      const deadline = stripTags(tds[4]);
      const actionText = stripTags(tds[5]);

      const slotMatch = nameRaw.match(/\((\d+)\s*\/\s*(\d+)\)/);
      const reg = slotMatch ? parseInt(slotMatch[1], 10) : null;
      const cap = slotMatch ? parseInt(slotMatch[2], 10) : null;
      const unlimited = /\((?:ko|không)\s*giới\s*hạn\)/i.test(nameRaw);
      const title = nameRaw.replace(/\(\d+\s*\/\s*\d+\)/g, '').replace(/\((?:ko|không)\s*giới\s*hạn\)/gi, '').trim();

      let state = 'CLOSED';
      if (/đã\s*đăng\s*ký/i.test(actionText)) state = 'REGISTERED';
      else if (/đã\s*kết\s*thúc|hết\s*hạn/i.test(actionText)) state = 'CLOSED';
      else if (/đã\s*đủ\s*số\s*lượng/i.test(actionText) || (reg !== null && cap !== null && cap > 0 && reg >= cap)) state = 'FULL';
      else if (/đăng\s*ký/i.test(actionText) || /ConfirmRegister/i.test(tds[5]) || unlimited || (reg !== null && cap !== null && reg < cap)) state = 'OPEN';

      const id = `${title}|${semester}|${deadline}`;
      if (seen.has(id)) continue;
      seen.add(id);

      results.push({ id, title, semester, points, deadline, reg, cap, unlimited, actionText, state });
    }
  }
  return results;
}

async function runLocalCheck(manual) {
  const cfg = await chrome.storage.local.get([
    'webhookUrl', 'webAppUrl', 'syncSecret', 'contributor',
    'notifyNoChange', 'lastStates', 'baselineDone',
    'lastExpiredAlertAt', 'lastErrorAlertAt'
  ]);

  let html = '';
  try {
    const resp = await fetch(DOANTN_URL, { credentials: 'include', cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} khi tải doanvien.html`);
    html = await resp.text();
  } catch (err) {
    const msg = `Không kết nối được doantn.iuh.edu.vn (${err.message}).`;
    await recordStatus('ERROR', msg);
    await setBadge('!', '#ef4444');
    if (cfg.webhookUrl && (manual || Date.now() - (cfg.lastErrorAlertAt || 0) >= ERROR_COOLDOWN_MS)) {
      await postDiscord(cfg.webhookUrl, {
        embeds: [{
          title: '⚠️ Lỗi kết nối khi quét doantn.iuh.edu.vn',
          description: `${msg}\n*(Sẽ tự thử lại ở lần quét kế tiếp.)*`,
          color: 0xF59E0B,
          timestamp: new Date().toISOString()
        }]
      }).catch(() => {});
      await chrome.storage.local.set({ lastErrorAlertAt: Date.now() });
    }
    return { ok: false, error: msg };
  }

  if (isLoginPage(html)) {
    const msg = 'Phiên đăng nhập doantn.iuh.edu.vn đã hết hạn — hãy đăng nhập lại!';
    await recordStatus('EXPIRED', msg);
    await setBadge('!', '#ef4444');

    const canAlert = manual || (Date.now() - (cfg.lastExpiredAlertAt || 0) >= EXPIRED_COOLDOWN_MS);
    if (cfg.webhookUrl && canAlert) {
      await postDiscord(cfg.webhookUrl, {
        embeds: [{
          title: '🔑 Phiên đăng nhập doantn.iuh.edu.vn đã hết hạn!',
          url: 'https://doantn.iuh.edu.vn/login.html',
          description: 'Hệ thống vẫn chạy nhưng phiên Chrome đã tự đăng xuất.\nHãy mở [doantn.iuh.edu.vn/login.html](https://doantn.iuh.edu.vn/login.html) và đăng nhập lại!',
          color: 0xEF4444,
          footer: { text: 'IUH ĐRL Sync • Nhắc lại sau 3 giờ nếu chưa đăng nhập' },
          timestamp: new Date().toISOString()
        }]
      }).catch(() => {});
      await chrome.storage.local.set({ lastExpiredAlertAt: Date.now() });
    }
    return { ok: false, expired: true, error: msg };
  }

  const acts = parseTable(html);
  const openCount = acts.filter((x) => x.state === 'OPEN').length;
  const shouldHeartbeat = cfg.notifyNoChange !== undefined ? Boolean(cfg.notifyNoChange) : true;

  // Ưu tiên Chế độ Nhóm (Cloudflare Worker /report) nếu đã cấu hình Worker URL (không phải Apps Script /exec)
  const useWorkerRelay = Boolean(cfg.webAppUrl && cfg.syncSecret && !/script\.google\.com/i.test(cfg.webAppUrl));
  if (useWorkerRelay) {
    const reportUrl = `${normalizeWorkerBaseUrl(cfg.webAppUrl)}/report`;
    const r = await fetch(reportUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: cfg.syncSecret,
        contributor: cfg.contributor || 'Thành viên',
        notifyNoChange: shouldHeartbeat,
        activities: acts
      })
    });
    const relayRes = await r.json().catch(() => ({ ok: false, error: `Worker HTTP ${r.status}` }));
    if (!relayRes.ok) {
      const msg = `Lỗi gửi về Cloudflare Worker: ${relayRes.error || r.status}`;
      await recordStatus('ERROR', msg);
      await setBadge('!', '#ef4444');
      return { ok: false, error: msg };
    }
    await chrome.storage.local.set({ lastExpiredAlertAt: 0, lastErrorAlertAt: 0 });
    await recordStatus('OK', `[Nhóm] ${acts.length} HĐ (${openCount} mở) → Worker lọc trùng`);
    await setBadge(openCount > 0 ? String(openCount) : 'OK', openCount > 0 ? '#22c55e' : '#3b82f6');
    return { ok: true, mode: 'WORKER_RELAY', count: acts.length, openCount, alerts: relayRes.alerts || 0 };
  }

  // Chế độ Cá nhân (bắn thẳng Discord Webhook)
  const prev = cfg.lastStates || {};
  const next = {};
  let alerts = 0;

  for (const a of acts) {
    next[a.id] = a.state;
    const oldState = prev[a.id];
    const shouldAlert = cfg.baselineDone && (
      (!oldState && a.state === 'OPEN') ||
      (oldState && oldState !== 'OPEN' && a.state === 'OPEN')
    );

    if (shouldAlert && cfg.webhookUrl) {
      const badge = oldState ? '🔥 SLOT VỪA MỞ LẠI' : '🆕 HOẠT ĐỘNG MỚI ĐANG MỞ';
      const slotTxt = a.unlimited ? 'Không giới hạn' : (a.reg !== null ? `${a.reg}/${a.cap} (còn **${a.cap - a.reg}** slot)` : a.actionText);
      const calUrl =
        'https://calendar.google.com/calendar/render?action=TEMPLATE' +
        `&text=${encodeURIComponent(`[ĐRL +${a.points}đ] ${a.title}`)}` +
        `&details=${encodeURIComponent('Cổng ĐK: https://doantn.iuh.edu.vn/login.html | Lưu ý IUH: Đăng ký xong không tự hủy được.')}`;

      await postDiscord(cfg.webhookUrl, {
        content: '🚨 **Có slot ĐRL đang mở trên `doantn.iuh.edu.vn`!**',
        embeds: [{
          title: `${badge} — ${a.title}`.slice(0, 250),
          url: 'https://doantn.iuh.edu.vn/login.html',
          color: 0x22C55E,
          fields: [
            { name: 'Điểm tích lũy', value: `**+${a.points} điểm**`, inline: true },
            { name: 'Slot', value: slotTxt, inline: true },
            { name: 'Hạn đăng ký', value: a.deadline || 'Chưa rõ', inline: true },
            { name: 'Học kỳ', value: a.semester || '-', inline: true },
            {
              name: 'Thao tác nhanh',
              value:
                '👉 [Mở cổng đăng ký doantn.iuh.edu.vn](https://doantn.iuh.edu.vn/login.html)\n' +
                `📅 [Thêm nhanh vào Google Calendar](${calUrl})`,
              inline: false
            }
          ],
          footer: { text: 'IUH ĐRL Watcher • Đăng ký xong KHÔNG tự hủy được, nhớ kiểm tra lịch trước khi bấm!' },
          timestamp: new Date().toISOString()
        }]
      });
      alerts++;
    }
  }

  if (alerts === 0 && shouldHeartbeat && cfg.webhookUrl) {
    await postDiscord(cfg.webhookUrl, {
      embeds: [{
        title: '🔎 Đã quét doantn.iuh.edu.vn — Chưa có slot mới',
        description: `Hiện có **${acts.length}** hoạt động trên bảng Đăng ký tham gia (**${openCount}** đang mở). Vẫn đang canh tự động!`,
        color: 0x64748B,
        footer: { text: 'IUH ĐRL Sync • Báo cáo định kỳ (có thể tắt trong tiện ích Chrome)' },
        timestamp: new Date().toISOString()
      }]
    });
  }

  await chrome.storage.local.set({
    lastStates: next,
    baselineDone: true,
    lastExpiredAlertAt: 0,
    lastErrorAlertAt: 0
  });
  await recordStatus('OK', `Đọc được ${acts.length} HĐ (${openCount} đang mở)`);
  await setBadge(openCount > 0 ? String(openCount) : 'OK', openCount > 0 ? '#22c55e' : '#3b82f6');

  return { ok: true, mode: 'DIRECT', count: acts.length, openCount, alerts };
}
