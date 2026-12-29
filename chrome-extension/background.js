/**
 * background.js — Canh trực tiếp bảng "Đăng ký tham gia" trên doantn.iuh.edu.vn
 * bằng chính phiên đăng nhập Chrome của bạn (không cần copy Cookie hay mở F12!).
 */

const ALARM_NAME = 'iuh_drl_check';
const DOANTN_URL = 'https://doantn.iuh.edu.vn/doanvien.html';

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'APPLY_ALARM') {
    applyAlarm(msg.intervalMin).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'CHECK_NOW') {
    runLocalCheck(true).then((res) => sendResponse(res)).catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (msg.type === 'SYNC_CLOUD') {
    syncCookieToCloud().then((res) => sendResponse(res)).catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    runLocalCheck(false).catch(() => {});
  }
});

async function applyAlarm(intervalMin) {
  await chrome.alarms.clear(ALARM_NAME);
  const mins = parseInt(intervalMin, 10);
  if (mins >= 1) {
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: mins });
  }
}

async function getDoantnCookieHeader() {
  const cookies = await chrome.cookies.getAll({ url: 'https://doantn.iuh.edu.vn/' });
  if (!cookies || cookies.length === 0) return '';
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

async function syncCookieToCloud() {
  const cfg = await chrome.storage.local.get(['webAppUrl', 'syncSecret']);
  if (!cfg.webAppUrl || !cfg.syncSecret) {
    return { ok: false, error: 'Chưa điền Google Apps Script Web App URL hoặc SYNC_SECRET.' };
  }
  const cookieHeader = await getDoantnCookieHeader();
  if (!cookieHeader) {
    return { ok: false, error: 'Không thấy cookie doantn.iuh.edu.vn. Hãy mở và đăng nhập doantn.iuh.edu.vn trước!' };
  }

  const resp = await fetch(cfg.webAppUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      secret: cfg.syncSecret,
      cookie: cookieHeader,
      userAgent: navigator.userAgent
    })
  });
  const text = await resp.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: `Phản hồi không phải JSON (HTTP ${resp.status}). Kiểm tra lại Web App URL.` };
  }
}

function isLoginPage(html) {
  return (
    /id=["']frmLogin["']/i.test(html) ||
    /name=["']security_code["']/i.test(html) ||
    /http-equiv=["']refresh["'][^>]*url\s*=\s*[^"']*login\.html/i.test(html)
  );
}

function stripTags(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseTable(html) {
  const results = [];
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
  for (const tbl of tables) {
    if (!/Hoạt\s*động/i.test(tbl) || !/Điểm\s*tích\s*lu/i.test(tbl)) continue;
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
      else if (/đã\s*đủ\s*số\s*lượng/i.test(actionText) || (reg !== null && cap !== null && reg >= cap)) state = 'FULL';
      else if (/đăng\s*ký/i.test(actionText) || unlimited || (reg !== null && cap !== null && reg < cap)) state = 'OPEN';

      const id = `${title}|${semester}|${deadline}`;
      results.push({ id, title, semester, points, deadline, reg, cap, unlimited, actionText, state });
    }
  }
  return results;
}

async function runLocalCheck(manual) {
  const cfg = await chrome.storage.local.get(['webhookUrl', 'notifyNoChange', 'lastStates', 'baselineDone']);
  const resp = await fetch(DOANTN_URL, { credentials: 'include' });
  const html = await resp.text();

  if (isLoginPage(html)) {
    return { ok: false, expired: true, error: 'Phiên đăng nhập doantn.iuh.edu.vn đã hết hạn. Hãy mở doantn.iuh.edu.vn/login.html và đăng nhập lại!' };
  }

  const acts = parseTable(html);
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
      await fetch(cfg.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
              { name: 'Đăng ký ngay', value: '👉 [Mở cổng doantn.iuh.edu.vn](https://doantn.iuh.edu.vn/login.html)', inline: false }
            ],
            footer: { text: 'IUH ĐRL Watcher • Đăng ký xong KHÔNG tự hủy được, nhớ kiểm tra lịch trước khi bấm!' },
            timestamp: new Date().toISOString()
          }]
        })
      });
      alerts++;
    }
  }

  const openCount = acts.filter((x) => x.state === 'OPEN').length;
  const shouldHeartbeat = (cfg.notifyNoChange !== undefined ? Boolean(cfg.notifyNoChange) : true);
  if (alerts === 0 && shouldHeartbeat && cfg.webhookUrl) {
    await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [{
          title: '🔎 Đã quét doantn.iuh.edu.vn — Chưa có slot mới',
          description: `Hiện có **${acts.length}** hoạt động trên bảng Đăng ký tham gia (**${openCount}** đang mở). Vẫn đang canh tự động!`,
          color: 0x64748B,
          footer: { text: 'IUH ĐRL Sync • Báo cáo định kỳ (có thể tắt trong tiện ích Chrome)' },
          timestamp: new Date().toISOString()
        }]
      })
    });
  }

  await chrome.storage.local.set({ lastStates: next, baselineDone: true });
  return {
    ok: true,
    count: acts.length,
    openCount,
    alerts,
    initialized: !cfg.baselineDone && manual
  };
}
