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
