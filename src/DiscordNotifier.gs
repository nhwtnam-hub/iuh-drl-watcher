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
