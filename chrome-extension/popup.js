const $ = (id) => document.getElementById(id);

document.addEventListener('DOMContentLoaded', async () => {
  const data = await chrome.storage.local.get(['webhookUrl', 'intervalMin', 'notifyNoChange', 'webAppUrl', 'syncSecret']);
  if (data.webhookUrl) $('webhookUrl').value = data.webhookUrl;
  $('intervalMin').value = data.intervalMin !== undefined ? String(data.intervalMin) : '15';
  $('notifyNoChange').checked = data.notifyNoChange !== undefined ? Boolean(data.notifyNoChange) : true;
  if (data.webAppUrl) $('webAppUrl').value = data.webAppUrl;
  if (data.syncSecret) $('syncSecret').value = data.syncSecret;
});

async function saveSettings() {
  const payload = {
    webhookUrl: $('webhookUrl').value.trim(),
    intervalMin: $('intervalMin').value,
    notifyNoChange: $('notifyNoChange').checked,
    webAppUrl: $('webAppUrl').value.trim(),
    syncSecret: $('syncSecret').value.trim()
  };
  await chrome.storage.local.set(payload);
  await chrome.runtime.sendMessage({ type: 'APPLY_ALARM', intervalMin: payload.intervalMin });
  return payload;
}

$('btnSave').addEventListener('click', async () => {
  const p = await saveSettings();
  const label = p.intervalMin === '0' ? 'Đã tắt canh trên Chrome.' : `Đã lưu! Tự canh bảng Đăng ký tham gia mỗi ${p.intervalMin} phút.`;
  $('status').textContent = `✅ ${label}`;
});

$('btnCheckNow').addEventListener('click', async () => {
  await saveSettings();
  $('status').textContent = '⏳ Đang kiểm tra doantn.iuh.edu.vn/doanvien.html...';
  const res = await chrome.runtime.sendMessage({ type: 'CHECK_NOW' });
  if (res && res.ok) {
    $('status').textContent = `✅ Đọc được ${res.count} hoạt động (${res.openCount} đang mở).\nThông báo vừa gửi sang Discord: ${res.alerts}.`;
  } else {
    $('status').textContent = `⚠️ ${(res && res.error) || 'Không kiểm tra được.'}`;
  }
});

$('btnSyncCloud').addEventListener('click', async () => {
  await saveSettings();
  $('status').textContent = '⏳ Đang đồng bộ phiên lên Google Apps Script...';
  const res = await chrome.runtime.sendMessage({ type: 'SYNC_CLOUD' });
  if (res && res.ok) {
    $('status').textContent = `✅ Đồng bộ 1-click thành công!\nGoogle Cloud đã đọc được ${res.count} hoạt động trên doanvien.html.`;
  } else {
    $('status').textContent = `⚠️ ${(res && res.error) || 'Đồng bộ thất bại.'}`;
  }
});
