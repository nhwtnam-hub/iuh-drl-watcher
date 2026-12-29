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
