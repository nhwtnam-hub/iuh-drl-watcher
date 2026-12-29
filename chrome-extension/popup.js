const $ = (id) => document.getElementById(id);

function fmtTime(ms) {
  if (!ms) return 'chưa có';
  const d = new Date(ms);
  const pad = (n) => (n < 10 ? '0' + n : '' + n);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function normalizeWorkerBase(raw) {
  return String(raw || '').trim().replace(/\/+(?:sync|report|health|test-discord)?$/i, '').replace(/\/+$/, '');
}

async function refreshStatus() {
  try {
    const [alarm, data] = await Promise.all([
      chrome.alarms.get('iuh_drl_check'),
      chrome.storage.local.get(['lastCheckedAt', 'lastStatus', 'lastMessage', 'intervalMin', 'nextRunAt', 'webAppUrl'])
    ]);
    const lines = [];
    const modeLabel = data.webAppUrl ? 'Nhóm (Worker/VPS)' : 'Cá nhân (Discord trực tiếp)';
    lines.push(`⚙️ Chế độ: ${modeLabel}`);
    if (alarm) {
      lines.push(`⏰ Lịch tự quét: ĐANG BẬT (${alarm.periodInMinutes || data.intervalMin}p/lần) — lần tới lúc ${fmtTime(alarm.scheduledTime)}`);
    } else if (data.nextRunAt && data.intervalMin && data.intervalMin !== '0') {
      lines.push(`⏰ Lịch tự quét: ĐANG BẬT (${data.intervalMin}p/lần) — lần tới lúc ${fmtTime(data.nextRunAt)}`);
    } else {
      lines.push('⏸️ Lịch tự quét trên Chrome: ĐANG TẮT');
    }
    if (data.lastCheckedAt) {
      const icon = data.lastStatus === 'OK' ? '✅' : (data.lastStatus === 'EXPIRED' ? '🔑' : '⚠️');
      lines.push(`${icon} Quét cuối (${fmtTime(data.lastCheckedAt)}): ${data.lastMessage || ''}`);
    } else {
      lines.push('Chưa có lần quét nào — bấm "▶️ Quét ngay".');
    }
    $('status').textContent = lines.join('\n');
  } catch (err) {
    $('status').textContent = `⚠️ Lỗi đọc trạng thái: ${err.message}`;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const data = await chrome.storage.local.get([
    'webhookUrl', 'intervalMin', 'notifyNoChange', 'webAppUrl', 'syncSecret', 'contributor'
  ]);
  if (data.webhookUrl) $('webhookUrl').value = data.webhookUrl;
  $('intervalMin').value = data.intervalMin !== undefined ? String(data.intervalMin) : '15';
  $('notifyNoChange').checked = data.notifyNoChange !== undefined ? Boolean(data.notifyNoChange) : true;
  if (data.webAppUrl) $('webAppUrl').value = data.webAppUrl;
  if (data.syncSecret) $('syncSecret').value = data.syncSecret;
  if (data.contributor) $('contributor').value = data.contributor;
  await refreshStatus();
});

async function saveSettings() {
  const payload = {
    webhookUrl: $('webhookUrl').value.trim(),
    intervalMin: $('intervalMin').value,
    notifyNoChange: $('notifyNoChange').checked,
    webAppUrl: $('webAppUrl').value.trim(),
    syncSecret: $('syncSecret').value.trim(),
    contributor: $('contributor').value.trim()
  };
  await chrome.storage.local.set(payload);
  await chrome.runtime.sendMessage({ type: 'APPLY_ALARM', intervalMin: payload.intervalMin });
  return payload;
}

$('btnSave').addEventListener('click', async () => {
  const p = await saveSettings();
  await refreshStatus();
  const label = p.intervalMin === '0' ? 'Đã tắt tự quét trên Chrome.' : `Đã lưu & đặt lịch mỗi ${p.intervalMin} phút!`;
  $('status').textContent = `✅ ${label}\n` + $('status').textContent;
});

$('btnTestDiscord').addEventListener('click', async () => {
  const p = await saveSettings();
  $('status').textContent = '⏳ Đang gửi tin test sang Discord...';
  try {
    if (p.webAppUrl && p.syncSecret && !/script\.google\.com/i.test(p.webAppUrl)) {
      const url = `${normalizeWorkerBase(p.webAppUrl)}/test-discord`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: p.syncSecret, contributor: p.contributor || 'Thành viên' })
      });
      const json = await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));
      $('status').textContent = json.ok
        ? '✅ Cloudflare Worker đã gửi tin test về Discord thành công!'
        : `⚠️ Lỗi Worker: ${json.error || resp.status}`;
      return;
    }

    if (!p.webhookUrl) {
      $('status').textContent = '⚠️ Hãy điền Cloudflare Worker URL + Mã nhóm, HOẶC Discord Webhook URL.';
      return;
    }
    const resp = await fetch(p.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [{
          title: '🔔 Test kết nối IUH ĐRL Sync v2 thành công!',
          description: 'Tiện ích Chrome gửi tin nhắn về kênh này bình thường.',
          color: 0x3B82F6,
          timestamp: new Date().toISOString()
        }]
      })
    });
    if (resp.ok) {
      $('status').textContent = '✅ Đã gửi tin test về Discord thành công! Hãy kiểm tra kênh #canh-slot-drl.';
    } else {
      const txt = await resp.text().catch(() => '');
      $('status').textContent = `⚠️ Discord trả về HTTP ${resp.status}: ${txt.slice(0, 120)}`;
    }
  } catch (err) {
    $('status').textContent = `⚠️ Lỗi kết nối: ${err.message}`;
  }
});

$('btnCheckNow').addEventListener('click', async () => {
  await saveSettings();
  $('status').textContent = '⏳ Đang kiểm tra doantn.iuh.edu.vn/doanvien.html...';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'CHECK_NOW' });
    await refreshStatus();
    if (res && res.ok) {
      $('status').textContent = `✅ Quét xong: ${res.count} HĐ (${res.openCount} đang mở) | Slot mới báo: ${res.alerts}\n` + $('status').textContent;
    } else if (res && res.error) {
      $('status').textContent = `⚠️ ${res.error}\n` + $('status').textContent;
    } else {
      $('status').textContent = '⚠️ Hãy bấm ↻ (Tải lại) trên chrome://extensions rồi thử lại!';
    }
  } catch (err) {
    $('status').textContent = `⚠️ Lỗi gọi background: ${err.message}\nHãy bấm ↻ (Tải lại) trên chrome://extensions!`;
  }
});

$('btnSyncCloud').addEventListener('click', async () => {
  await saveSettings();
  $('status').textContent = '⏳ Đang đồng bộ phiên lên Cloud/VPS...';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'SYNC_CLOUD' });
    if (res && res.ok) {
      $('status').textContent = `✅ Đồng bộ 1-click thành công!\nCloud đã đọc được ${res.count} HĐ (${res.openCount || 0} đang mở).`;
    } else {
      $('status').textContent = `⚠️ ${(res && res.error) || 'Đồng bộ thất bại.'}`;
    }
  } catch (err) {
    $('status').textContent = `⚠️ Lỗi đồng bộ: ${err.message}`;
  }
});
