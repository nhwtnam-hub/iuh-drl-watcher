/**
 * IUH DRL Watcher — Cloudflare Worker (Dual-Mode, 0đ, 24/7)
 *
 * Hỗ trợ đồng thời 2 kiến trúc:
 *  - Kiến trúc 1 (Cloud 24/7 + Keep-Alive): Cron chạy mỗi 10 phút giữ phiên PHPSESSID
 *    và tự quét doantn.iuh.edu.vn/doanvien.html khi tắt hết laptop/điện thoại.
 *  - Kiến trúc 2 (Trạm lọc trùng nhóm bạn — Bất tử trước chặn IP Cloud):
 *    Nhận danh sách hoạt động từ Chrome Extension của nhiều bạn trong nhóm (POST /report),
 *    so sánh với trạng thái chung trong KV và chỉ bắn ĐÚNG 1 tin Discord duy nhất mỗi khi có slot mở!
 *
 * Biến môi trường (Settings -> Variables and Secrets):
 *  - DISCORD_WEBHOOK_URL          (bắt buộc) Webhook kênh chung #canh-slot-drl
 *  - GROUP_KEY                    (bắt buộc) Mã bí mật dùng chung cho nhóm (vd: iuh_dien_2026_secret)
 *  - PRIVATE_DISCORD_WEBHOOK_URL  (tùy chọn) Webhook kênh riêng tư nhận báo hết phiên
 *  - TARGET_SEMESTER              (tùy chọn) Lọc học kỳ, vd: "2/2026 - 2027"
 *
 * KV Namespace binding:
 *  - DRL_KV
 */

const DOANTN_URL = 'https://doantn.iuh.edu.vn/doanvien.html';
const DOANTN_LOGIN_URL = 'https://doantn.iuh.edu.vn/login.html';
const STATE_KEY = 'drl_global_state_v2';
const EXPIRED_COOLDOWN_MS = 3 * 3600 * 1000; // 3 giờ

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (request.method === 'GET' && (path === '/' || path === '/health')) {
        const state = await loadState(env);
        return jsonResp({
          ok: true,
          service: 'IUH DRL Watcher Cloudflare Worker v2',
          colo: request.cf ? request.cf.colo : 'unknown',
          cloudReachable: state.cloudReachable,
          hasActiveCookie: Boolean(state.cookie),
          cookieOwner: state.cookieOwner || '',
          trackedActivities: Object.keys(state.activities || {}).length,
          lastCheckAt: state.lastCheckAt || 0,
          lastCheckSource: state.lastCheckSource || '',
          lastCheckStatus: state.lastCheckStatus || 'IDLE'
        });
      }

      if (request.method === 'GET' && path === '/test-reach') {
        const key = url.searchParams.get('key') || '';
        if (!verifyGroupKey(key, env)) {
          return jsonResp({ ok: false, error: 'Sai mã GROUP_KEY.' }, 403);
        }
        const probe = await probeDoantnReachability();
        const state = await loadState(env);
        state.cloudReachable = probe.reachable;
        await saveState(env, state);
        return jsonResp({
          ok: probe.reachable,
          colo: request.cf ? request.cf.colo : 'unknown',
          ...probe
        }, probe.reachable ? 200 : 502);
      }

      if (request.method === 'POST' && path === '/test-discord') {
        const body = await readJson(request);
        if (!verifyGroupKey(body.key || body.secret, env)) {
          return jsonResp({ ok: false, error: 'Sai mã GROUP_KEY.' }, 403);
        }
        if (!env.DISCORD_WEBHOOK_URL) {
          return jsonResp({ ok: false, error: 'Chưa cấu hình biến DISCORD_WEBHOOK_URL trên Cloudflare.' }, 500);
        }
        await sendDiscord(env.DISCORD_WEBHOOK_URL, {
          embeds: [{
            title: '🔔 Test kết nối Cloudflare Worker → Discord thành công!',
            description:
              `• **Edge PoP:** \`${request.cf ? request.cf.colo : 'unknown'}\`\n` +
              `• **Chế độ:** Cloud 24/7 + Trạm lọc trùng nhóm bạn bè\n` +
              `• **Người test:** ${body.contributor || 'Ẩn danh'}`,
            color: 0x3B82F6,
            timestamp: new Date().toISOString()
          }]
        });
        return jsonResp({ ok: true, message: 'Đã gửi tin test sang Discord!' });
      }

      if (request.method === 'POST' && path === '/sync') {
        const body = await readJson(request);
        if (!verifyGroupKey(body.key || body.secret, env)) {
          return jsonResp({ ok: false, error: 'Sai mã GROUP_KEY.' }, 403);
        }
        const cookie = normalizeCookie(body.cookie);
        if (!cookie) {
          return jsonResp({ ok: false, error: 'Thiếu cookie.' }, 400);
        }

        const state = await loadState(env);
        state.cookie = cookie;
        state.cookieOwner = sanitizeName(body.contributor) || 'Thành viên nhóm';
        state.userAgent = String(body.userAgent || state.userAgent || defaultUA()).slice(0, 300);
        state.expiredNotifiedAt = 0;
        await saveState(env, state);

        // Kiểm tra ngay xem Cloudflare Edge có vào được doanvien.html với cookie mới không
        const res = await runCloudScan(env, true);
        return jsonResp(res, res.ok ? 200 : 400);
      }

      if (request.method === 'POST' && path === '/report') {
        const body = await readJson(request);
        if (!verifyGroupKey(body.key || body.secret, env)) {
          return jsonResp({ ok: false, error: 'Sai mã GROUP_KEY.' }, 403);
        }
        if (!Array.isArray(body.activities)) {
          return jsonResp({ ok: false, error: 'Thiếu mảng activities.' }, 400);
        }

        const contributor = sanitizeName(body.contributor) || 'Thành viên nhóm';
        const res = await processActivitiesAndNotify(env, body.activities, {
          source: `Chrome (${contributor})`,
          notifyNoChange: Boolean(body.notifyNoChange)
        });
        return jsonResp(res);
      }

      return jsonResp({ ok: false, error: 'Route không tồn tại. Dùng /health, /test-reach, /test-discord, /sync, /report.' }, 404);
    } catch (err) {
      return jsonResp({ ok: false, error: err.message || 'Internal error' }, 500);
    }
  },

  // Cron Trigger chạy mỗi 10 phút (*/10 * * * *) để giữ phiên PHP & quét 24/7
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runCloudScan(env, false));
  }
};

function defaultUA() {
  return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
}

function verifyGroupKey(provided, env) {
  const expected = String(env.GROUP_KEY || '').trim();
  if (!expected) return false;
  return String(provided || '').trim() === expected;
}

function sanitizeName(name) {
  return String(name || '').replace(/[^\p{L}\p{N}\s._-]/gu, '').trim().slice(0, 40);
}

function normalizeCookie(raw) {
  const s = String(raw || '').trim().replace(/^cookie\s*:\s*/i, '').trim();
  if (!s) return '';
  return s.includes('=') ? s : `PHPSESSID=${s}`;
}

async function readJson(request) {
  const text = await request.text();
  if (!text) return {};
  return JSON.parse(text);
}

function jsonResp(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
  });
}

async function loadState(env) {
  if (!env.DRL_KV) {
    throw new Error('Chưa gắn KV Namespace tên DRL_KV cho Worker.');
  }
  const raw = await env.DRL_KV.get(STATE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      // fallback
    }
  }
  return {
    cookie: '',
    cookieOwner: '',
    userAgent: defaultUA(),
    cloudReachable: null,
    baselineDone: false,
    activities: {},
    expiredNotifiedAt: 0,
    lastCheckAt: 0,
    lastCheckSource: '',
    lastCheckStatus: 'IDLE'
  };
}

async function saveState(env, state) {
  await env.DRL_KV.put(STATE_KEY, JSON.stringify(state));
}

async function probeDoantnReachability() {
  try {
    const resp = await fetch(DOANTN_LOGIN_URL, {
      headers: { 'User-Agent': defaultUA(), 'Accept-Language': 'vi-VN,vi;q=0.9' }
    });
    const text = await resp.text();
    return {
      reachable: resp.ok && text.length > 1000,
      httpStatus: resp.status,
      contentLength: text.length
    };
  } catch (err) {
    return { reachable: false, error: err.message };
  }
}

export function isLoginPage(html) {
  if (!html) return true;
  return (
    /id=["']frmLogin["']/i.test(html) ||
    /name=["']security_code["']/i.test(html) ||
    /name=["']btLogin["']/i.test(html) ||
    /http-equiv=["']refresh["'][^>]*url\s*=\s*[^"']*login\.html/i.test(html) ||
    /location(?:\.href)?\s*=\s*["'][^"']*login\.html/i.test(html)
  );
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'");
}

function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function parseDoantnTable(html) {
  const results = [];
  const seen = new Set();
  const tables = String(html || '').match(/<table[\s\S]*?<\/table>/gi) || [];

  for (const tbl of tables) {
    if (!/Hoạt\s*động/i.test(tbl)) continue;
    if (!(/Điểm\s*tích\s*lu/i.test(tbl) || /Kết\s*thúc\s*đăng\s*ký/i.test(tbl))) continue;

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
      if (!nameRaw) continue;

      const slotMatch = nameRaw.match(/\((\d+)\s*\/\s*(\d+)\)/);
      const reg = slotMatch ? parseInt(slotMatch[1], 10) : null;
      const cap = slotMatch ? parseInt(slotMatch[2], 10) : null;
      const unlimited = /\((?:ko|không)\s*giới\s*hạn\)/i.test(nameRaw);
      const title = nameRaw
        .replace(/\(\d+\s*\/\s*\d+\)/g, '')
        .replace(/\((?:ko|không)\s*giới\s*hạn\)/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      let state = 'CLOSED';
      if (/đã\s*đăng\s*ký/i.test(actionText)) state = 'REGISTERED';
      else if (/đã\s*kết\s*thúc|hết\s*hạn/i.test(actionText)) state = 'CLOSED';
      else if (/đã\s*đủ\s*số\s*lượng|hết\s*chỗ|full/i.test(actionText) || (reg !== null && cap !== null && cap > 0 && reg >= cap)) state = 'FULL';
      else if (/đăng\s*ký/i.test(actionText) || /ConfirmRegister/i.test(tds[5]) || unlimited || (reg !== null && cap !== null && reg < cap)) state = 'OPEN';

      const id = `${title}|${semester}|${deadline}`;
      if (seen.has(id)) continue;
      seen.add(id);

      results.push({ id, title, semester, points, deadline, reg, cap, unlimited, actionText, state });
    }
  }
  return results;
}

async function runCloudScan(env, manual) {
  const state = await loadState(env);
  if (!state.cookie) {
    return { ok: false, error: 'Chưa có phiên Cookie trên Cloud. Dùng chế độ Trạm lọc trùng (/report) hoặc bấm Sync 1-click.' };
  }

  let html = '';
  try {
    const resp = await fetch(DOANTN_URL, {
      headers: {
        'Cookie': state.cookie,
        'User-Agent': state.userAgent || defaultUA(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
      }
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    html = await resp.text();
    state.cloudReachable = true;
  } catch (err) {
    state.cloudReachable = false;
    state.lastCheckAt = Date.now();
    state.lastCheckSource = 'Cloudflare Cron';
    state.lastCheckStatus = `BLOCKED: ${err.message}`;
    await saveState(env, state);
    return {
      ok: false,
      cloudReachable: false,
      error: `Cloudflare không kết nối được doantn.iuh.edu.vn (${err.message}). Hãy dùng Kiến trúc 2: Trạm lọc trùng cho nhóm Chrome Extension!`
    };
  }

  if (isLoginPage(html)) {
    state.lastCheckAt = Date.now();
    state.lastCheckSource = 'Cloudflare Cron';
    state.lastCheckStatus = 'EXPIRED';

    const canNotify = !manual && (Date.now() - (state.expiredNotifiedAt || 0) >= EXPIRED_COOLDOWN_MS);
    const targetWebhook = env.PRIVATE_DISCORD_WEBHOOK_URL || env.DISCORD_WEBHOOK_URL;
    if (canNotify && targetWebhook) {
      await sendDiscord(targetWebhook, {
        content: '⚠️ **Phiên `doantn.iuh.edu.vn` trên Cloud 24/7 đã hết hạn!**',
        embeds: [{
          title: '🔑 Cần 1 bạn trong nhóm đồng bộ lại phiên (mất 5 giây)',
          url: DOANTN_LOGIN_URL,
          color: 0xEF4444,
          description:
            `Phiên gần nhất (của **${state.cookieOwner || 'thành viên'}**) đã hết hạn cứng.\n\n` +
            '**Ai đang rảnh giúp cả nhóm trong 5 giây:**\n' +
            '1. Mở [doantn.iuh.edu.vn/login.html](https://doantn.iuh.edu.vn/login.html) và đăng nhập tay.\n' +
            '2. Bấm icon **IUH ĐRL Sync** → bấm **🔄 Đồng bộ phiên lên Cloud (1 click)**!',
          footer: { text: 'Chỉ cần 1 người bấm là cả nhóm lại có bot 24/7 • Nhắc lại sau 3 giờ' },
          timestamp: new Date().toISOString()
        }]
      }).catch(() => {});
      state.expiredNotifiedAt = Date.now();
    }
    await saveState(env, state);
    return { ok: false, cloudReachable: true, sessionValid: false, error: 'Phiên Cookie đã hết hạn hoặc bị khóa theo IP máy.' };
  }

  const acts = parseDoantnTable(html);
  return await processActivitiesAndNotify(env, acts, {
    source: `Cloudflare 24/7 (phiên: ${state.cookieOwner || 'nhóm'})`,
    notifyNoChange: false,
    resetExpired: true
  });
}

export async function processActivitiesAndNotify(env, rawActivities, opts = {}) {
  const state = await loadState(env);
  const targetSem = String(env.TARGET_SEMESTER || '').trim();
  const acts = targetSem
    ? rawActivities.filter((a) => !a.semester || String(a.semester).includes(targetSem))
    : rawActivities;

  const prev = state.activities || {};
  const baselineDone = Boolean(state.baselineDone);
  let alertsSent = 0;

  for (const a of acts) {
    const id = a.id || `${a.title}|${a.semester || ''}|${a.deadline || ''}`;
    const oldState = prev[id];
    const shouldAlert = baselineDone && (
      (!oldState && a.state === 'OPEN') ||
      (oldState && oldState !== 'OPEN' && a.state === 'OPEN')
    );

    if (shouldAlert && env.DISCORD_WEBHOOK_URL) {
      const badge = oldState ? '🔥 SLOT VỪA MỞ LẠI' : '🆕 HOẠT ĐỘNG MỚI ĐANG MỞ';
      const remaining = (a.reg !== null && a.cap !== null && a.reg !== undefined && a.cap !== undefined)
        ? Math.max(0, a.cap - a.reg)
        : null;
      const slotTxt = a.unlimited
        ? 'Không giới hạn'
        : (remaining !== null ? `${a.reg}/${a.cap} (còn **${remaining}** slot)` : (a.actionText || 'Đang mở'));
      const calUrl =
        'https://calendar.google.com/calendar/render?action=TEMPLATE' +
        `&text=${encodeURIComponent(`[ĐRL +${a.points || '?'}đ] ${a.title}`)}` +
        `&details=${encodeURIComponent('Cổng ĐK: https://doantn.iuh.edu.vn/login.html | Lưu ý IUH: Đăng ký xong không tự hủy được.')}`;

      await sendDiscord(env.DISCORD_WEBHOOK_URL, {
        content: '🚨 **Có slot ĐRL đang mở trên `doantn.iuh.edu.vn`!**',
        embeds: [{
          title: `${badge} — ${a.title}`.slice(0, 250),
          url: DOANTN_LOGIN_URL,
          color: 0x22C55E,
          fields: [
            { name: 'Điểm tích lũy', value: `**+${a.points || '?'} điểm**`, inline: true },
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
          footer: { text: `IUH ĐRL Watcher • Nguồn: ${opts.source || 'Worker'} • Đăng ký xong KHÔNG tự hủy được!` },
          timestamp: new Date().toISOString()
        }]
      });
      alertsSent++;
    }

    prev[id] = a.state;
  }

  const openCount = acts.filter((a) => a.state === 'OPEN').length;
  if (alertsSent === 0 && opts.notifyNoChange && env.DISCORD_WEBHOOK_URL) {
    await sendDiscord(env.DISCORD_WEBHOOK_URL, {
      embeds: [{
        title: '🔎 Đã quét doantn.iuh.edu.vn — Chưa có slot mới',
        description: `Hiện có **${acts.length}** hoạt động (**${openCount}** đang mở). Nguồn: ${opts.source || 'Worker'}.`,
        color: 0x64748B,
        timestamp: new Date().toISOString()
      }]
    });
  }

  state.activities = prev;
  state.baselineDone = true;
  state.lastCheckAt = Date.now();
  state.lastCheckSource = opts.source || 'Worker';
  state.lastCheckStatus = `OK (${acts.length} HĐ, ${openCount} mở)`;
  if (opts.resetExpired) {
    state.expiredNotifiedAt = 0;
  }
  await saveState(env, state);

  return {
    ok: true,
    cloudReachable: state.cloudReachable,
    sessionValid: true,
    count: acts.length,
    openCount,
    alerts: alertsSent,
    initialized: !baselineDone
  };
}

async function sendDiscord(webhookUrl, payload) {
  const resp = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`Discord HTTP ${resp.status}: ${txt.slice(0, 120)}`);
  }
}
