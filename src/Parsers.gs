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
