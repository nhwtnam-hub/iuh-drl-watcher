import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');
const DIST_DIR = path.join(ROOT, 'dist');
const SCRATCH_DIR = path.resolve('C:/Users/nhwtn/.gemini/antigravity/brain/41c4fe3d-aab2-43bb-a748-125875656578/scratch');

const ORDER = [
  'Config.gs',
  'Parsers.gs',
  'CalendarChecker.gs',
  'DiscordNotifier.gs',
  'SheetStore.gs',
  'Watchers.gs',
  'Main.gs'
];

// 1) Build dist/IUH_DRL_Watcher_AllInOne.gs
fs.mkdirSync(DIST_DIR, { recursive: true });
const header = [
  '/**',
  ' * IUH ĐRL Watcher — All-in-One Google Apps Script Bundle',
  ' * Tự động sinh từ src/*.gs (chạy 24/7 trên Google Cloud, hoàn toàn miễn phí).',
  ' * Cách dùng: dán toàn bộ file này vào Code.gs trong Google Sheets -> Tiện ích mở rộng -> Apps Script.',
  ' */',
  ''
].join('\n');

const bundle = header + ORDER.map((f) => {
  const content = fs.readFileSync(path.join(SRC_DIR, f), 'utf8');
  return `// ============================================================================\n// FILE: ${f}\n// ============================================================================\n${content.trim()}\n`;
}).join('\n');

const distPath = path.join(DIST_DIR, 'IUH_DRL_Watcher_AllInOne.gs');
fs.writeFileSync(distPath, bundle, 'utf8');
console.log(`Built bundle: ${distPath} (${bundle.length} chars)`);

// 2) Create realistic Google Apps Script runtime mock in Node VM
function createMockGasEnv({ calendarEvents = [], fetchHandler }) {
  const propsStore = {};
  const sheetsStore = {};
  const discordPayloads = [];

  function makeSheet(name) {
    const rows = [];
    return {
      _rows: rows,
      getName: () => name,
      getLastRow: () => rows.length,
      appendRow: (r) => { rows.push([...r]); },
      insertRowBefore: (idx) => { rows.splice(idx - 1, 0, []); },
      deleteRows: (start, count) => { rows.splice(start - 1, count); },
      setFrozenRows: () => {},
      setColumnWidths: () => {},
      getRange: (a, b, c, d) => {
        // Support both A1 notation and (row, col, numRows, numCols)
        let rStart = 1, cStart = 1, numR = 1, numC = 1;
        if (typeof a === 'string') {
          const m = a.match(/([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?/);
          if (m) {
            cStart = m[1].charCodeAt(0) - 64;
            rStart = parseInt(m[2], 10);
            numC = m[3] ? (m[3].charCodeAt(0) - 64 - cStart + 1) : 1;
            numR = m[4] ? (parseInt(m[4], 10) - rStart + 1) : 1;
          }
        } else {
          rStart = a; cStart = b; numR = c || 1; numC = d || 1;
        }
        const rangeObj = {
          setValues: (vals) => {
            for (let i = 0; i < vals.length; i++) {
              const rowIdx = rStart - 1 + i;
              while (rows.length <= rowIdx) rows.push([]);
              for (let j = 0; j < vals[i].length; j++) {
                rows[rowIdx][cStart - 1 + j] = vals[i][j];
              }
            }
            return rangeObj;
          },
          getValues: () => {
            const out = [];
            for (let i = 0; i < numR; i++) {
              const row = rows[rStart - 1 + i] || [];
              const slice = [];
              for (let j = 0; j < numC; j++) slice.push(row[cStart - 1 + j] ?? '');
              out.push(slice);
            }
            return out;
          },
          setBackground: () => rangeObj,
          setFontColor: () => rangeObj,
          setFontWeight: () => rangeObj
        };
        return rangeObj;
      }
    };
  }

  const ss = {
    getSheetByName: (name) => sheetsStore[name] || null,
    insertSheet: (name) => {
      sheetsStore[name] = makeSheet(name);
      return sheetsStore[name];
    }
  };

  function formatDate(date, tz, pattern) {
    const offsetMin = tz === 'UTC' ? 0 : 7 * 60;
    const d = new Date(date.getTime() + offsetMin * 60000);
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    const Y = d.getUTCFullYear();
    const M = pad(d.getUTCMonth() + 1);
    const D = pad(d.getUTCDate());
    const H = pad(d.getUTCHours());
    const m = pad(d.getUTCMinutes());
    const s = pad(d.getUTCSeconds());
    return pattern
      .replace(/'T'/g, 'T')
      .replace(/'Z'/g, 'Z')
      .replace(/yyyy/g, Y)
      .replace(/MM/g, M)
      .replace(/dd/g, D)
      .replace(/HH/g, H)
      .replace(/mm/g, m)
      .replace(/ss/g, s);
  }

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    RegExp,
    Error,
    Number,
    String,
    Array,
    Boolean,
    parseInt,
    parseFloat,
    isNaN,
    encodeURIComponent,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperties: () => ({ ...propsStore }),
        setProperty: (k, v) => { propsStore[k] = String(v); },
        deleteProperty: (k) => { delete propsStore[k]; }
      })
    },
    Utilities: {
      formatDate,
      sleep: () => {}
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss
    },
    CalendarApp: {
      getDefaultCalendar: () => ({
        getEvents: (start, end) => calendarEvents.filter((ev) => ev.end > start && ev.start < end).map((ev) => ({
          isAllDayEvent: () => Boolean(ev.allDay),
          getTitle: () => ev.title,
          getStartTime: () => ev.start,
          getEndTime: () => ev.end
        }))
      }),
      getCalendarById: () => null
    },
    UrlFetchApp: {
      fetch: (url, opts = {}) => {
        if (String(url).startsWith('https://discord.com/api/webhooks/')) {
          discordPayloads.push(JSON.parse(opts.payload));
          return { getResponseCode: () => 204, getContentText: () => '' };
        }
        return fetchHandler(url, opts);
      }
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} })
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: 'IUH_DRL_Watcher_AllInOne.gs' });
  return { sandbox, propsStore, sheetsStore, discordPayloads };
}

// 3) Run unit & integration tests
console.log('\n--- Running Tests ---');

// Test A: Real HTML from doantn.iuh.edu.vn/login.html & ctsv.iuh.edu.vn
const loginHtmlPath = path.join(SCRATCH_DIR, 'doantn_iuh_edu_vn_login_html.html');
const ctsvHtmlPath = path.join(SCRATCH_DIR, 'ctsv_iuh_edu_vn_news_html_217_Tin_tuc_Su_kien.html');
const realLoginHtml = fs.readFileSync(loginHtmlPath, 'utf8');
const realCtsvHtml = fs.readFileSync(ctsvHtmlPath, 'utf8');

{
  const { sandbox } = createMockGasEnv({ fetchHandler: () => ({ getResponseCode: () => 200, getContentText: () => '' }) });
  assert.equal(sandbox.isDoantnLoginPage_(realLoginHtml), true, 'Must detect real doantn login page');

  const ctsvItems = sandbox.parseCtsvNewsList_(realCtsvHtml, 'Tin tức - Sự kiện');
  assert.ok(ctsvItems.length >= 10, `Expected >= 10 CTSV items, got ${ctsvItems.length}`);
  const cvSeminar = ctsvItems.find((x) => x.title.includes('Kỹ năng viết CV'));
  assert.ok(cvSeminar, 'Must extract real CV seminar article from CTSV HTML');
  assert.equal(cvSeminar.id, 'CTSV_217_624');

  // Test Vietnamese schedule extraction on real CTSV title!
  const sch = sandbox.extractEventSchedule_(cvSeminar.title, 120);
  assert.ok(sch.start instanceof Date, 'Must parse 19h00, 29/12/2026 from real CTSV title');
  assert.equal(sandbox.formatVnDateTime_(sch.start), '19:00 29/12/2026');
  assert.equal(sandbox.formatVnTime_(sch.end), '21:00');
  console.log('PASS [A]: Real doantn login detection + real CTSV HTML parsing + real title schedule extraction');
}

// Test B: Vietnamese date/time & location formats
{
  const { sandbox } = createMockGasEnv({ fetchHandler: () => ({ getResponseCode: () => 200, getContentText: () => '' }) });

  const s1 = sandbox.extractEventSchedule_('Thời gian: 07h30 - 11h00 ngày 05/01/2027. Địa điểm: Hội trường E4 cơ sở chính', 120);
  assert.equal(sandbox.formatVnDateTime_(s1.start), '07:30 05/01/2027');
  assert.equal(sandbox.formatVnTime_(s1.end), '11:00');
  assert.equal(s1.location, 'Hội trường E4 cơ sở chính');

  const s2 = sandbox.extractEventSchedule_('Diễn ra ngày 12-01-2027 từ 13:30 đến 16:00 qua Zoom online', 120);
  assert.equal(sandbox.formatVnDateTime_(s2.start), '13:30 12/01/2027');
  assert.equal(sandbox.formatVnTime_(s2.end), '16:00');
  assert.equal(s2.location, 'Trực tuyến (Online)');

  const s3 = sandbox.extractEventSchedule_('Thời gian dự kiến: ngày 20/01/2027 tại Phòng B2.05', 120);
  assert.equal(s3.dateOnly, true);
  assert.equal(sandbox.formatVnDate_(s3.start), '20/01/2027');
  assert.ok(s3.location.includes('Phòng B2.05'));
  console.log('PASS [B]: Vietnamese schedule & location extractor');
}

// Test C: Full End-to-End Pipeline (Baseline -> Slot Reopen + Calendar Check -> No Duplicate -> Session Expired + Cooldown)
{
  let mode = 'BASELINE';
  const tableFull = `
    <html><body>
    <table>
      <tr><th>TT</th><th>Hoạt động(T/gia)</th><th>Học kỳ</th><th>Điểm tích luỹ</th><th>Kết thúc đăng ký</th><th>Đăng ký</th></tr>
      <tr>
        <td>1</td>
        <td><a href="hoatdong.html?id=101">Tuyên Truyền Pháp Luật: TIÊU DÙNG THÔNG MINH (450/450)</a></td>
        <td>2/2026 - 2027</td><td>2</td><td>07-01-2027</td><td>Đã đủ số lượng</td>
      </tr>
      <tr>
        <td>2</td>
        <td><a href="hoatdong.html?id=102">KỸ NĂNG LÁI XE AN TOÀN CA 1 (1000/1000)</a></td>
        <td>2/2026 - 2027</td><td>2</td><td>29-12-2026</td><td>Đã đăng ký</td>
      </tr>
    </table>
    </body></html>
  `;

  const tableReopened = `
    <html><body>
    <table>
      <tr><th>TT</th><th>Hoạt động(T/gia)</th><th>Học kỳ</th><th>Điểm tích luỹ</th><th>Kết thúc đăng ký</th><th>Đăng ký</th></tr>
      <tr>
        <td>1</td>
        <td><a href="hoatdong.html?id=101">Tuyên Truyền Pháp Luật: TIÊU DÙNG THÔNG MINH (449/450)</a></td>
        <td>2/2026 - 2027</td><td>2</td><td>07-01-2027</td><td><a onclick="return ConfirmRegister()">Đăng ký</a></td>
      </tr>
      <tr>
        <td>2</td>
        <td><a href="hoatdong.html?id=102">KỸ NĂNG LÁI XE AN TOÀN CA 1 (1000/1000)</a></td>
        <td>2/2026 - 2027</td><td>2</td><td>29-12-2026</td><td>Đã đăng ký</td>
      </tr>
      <tr>
        <td>3</td>
        <td><a href="hoatdong.html?id=103">Hội thảo Khởi nghiệp Kỹ thuật Điện (12/200)</a></td>
        <td>2/2026 - 2027</td><td>3</td><td>10-01-2027</td><td><a onclick="return ConfirmRegister()">Đăng ký</a></td>
      </tr>
    </table>
    </body></html>
  `;

  const env = createMockGasEnv({
    calendarEvents: [
      // Conflict with activity 103 (08:00-10:00 on 08/01/2027)
      {
        title: 'Thực hành Mạch Điện',
        start: new Date('2027-01-08T07:30:00+07:00'),
        end: new Date('2027-01-08T10:30:00+07:00')
      },
      // Tight buffer (20 mins after activity 101 which is 13:30-15:30 on 06/01/2027)
      {
        title: 'Học nhóm Đồ án',
        start: new Date('2027-01-06T15:50:00+07:00'),
        end: new Date('2027-01-06T17:00:00+07:00')
      }
    ],
    fetchHandler: (url) => {
      if (url === 'https://doantn.iuh.edu.vn/') {
        if (mode === 'EXPIRED') return { getResponseCode: () => 200, getContentText: () => realLoginHtml };
        return { getResponseCode: () => 200, getContentText: () => (mode === 'BASELINE' ? tableFull : tableReopened) };
      }
      if (url.includes('id=101')) {
        return { getResponseCode: () => 200, getContentText: () => '<p>Thời gian: 13h30 - 15h30 ngày 06/01/2027. Địa điểm: Hội trường A7</p>' };
      }
      if (url.includes('id=103')) {
        return { getResponseCode: () => 200, getContentText: () => '<p>Thời gian: 08h00 - 10h00 ngày 08/01/2027. Địa điểm: Phòng X10.02</p>' };
      }
      if (url.includes('wp-json')) {
        return { getResponseCode: () => 200, getContentText: () => '[]' };
      }
      return { getResponseCode: () => 200, getContentText: () => '' };
    }
  });

  env.propsStore.DISCORD_WEBHOOK_URL = 'https://discord.com/api/webhooks/12345/fake';
  env.propsStore.DOANTN_COOKIE = 'PHPSESSID=test_session_123';
  env.propsStore.TARGET_SEMESTER = '2/2026 - 2027';

  // Run 1: Baseline (should seed 2 rows, send 1 init summary, auto-track registered row #102)
  const r1 = env.sandbox.runAllWatchers_();
  assert.equal(r1.isFirstRun, true);
  assert.equal(r1.seededCount, 2);
  assert.equal(env.discordPayloads.length, 1);
  assert.ok(env.discordPayloads[0].embeds[0].title.includes('khởi tạo thành công'));
  assert.equal(env.sheetsStore.TheoDoi_DiemRL._rows.length, 5, 'Registered activity #102 must auto-add to TheoDoi_DiemRL');

  // Run 2: Slot 101 reopens (TIGHT calendar) + New open activity 103 (CONFLICT calendar)
  mode = 'REOPENED';
  const r2 = env.sandbox.runAllWatchers_();
  assert.equal(r2.alertsSent, 2);
  assert.equal(env.discordPayloads.length, 3);

  const alert101 = env.discordPayloads[1].embeds[0];
  assert.ok(alert101.title.includes('SLOT VỪA MỞ LẠI'));
  assert.equal(alert101.color, 0xF59E0B, 'Tight schedule should be AMBER');
  assert.ok(JSON.stringify(alert101.fields).includes('CẬN GIỜ'));
  assert.ok(JSON.stringify(alert101.fields).includes('calendar.google.com/calendar/render'));

  const alert103 = env.discordPayloads[2].embeds[0];
  assert.ok(alert103.title.includes('HOẠT ĐỘNG MỚI'));
  assert.equal(alert103.color, 0xEF4444, 'Conflicting schedule should be RED');
  assert.ok(JSON.stringify(alert103.fields).includes('TRÙNG LỊCH'));
  assert.ok(JSON.stringify(alert103.fields).includes('Thực hành Mạch Điện'));

  // Run 3: Same state -> 0 new alerts (anti-spam)
  const r3 = env.sandbox.runAllWatchers_();
  assert.equal(r3.alertsSent, 0);
  assert.equal(env.discordPayloads.length, 3);

  // Run 4: Session expired -> sends 1 red alert
  mode = 'EXPIRED';
  env.sandbox.runAllWatchers_();
  assert.equal(env.discordPayloads.length, 4);
  assert.ok(env.discordPayloads[3].embeds[0].title.includes('hết hạn'));

  // Run 5: Still expired within cooldown -> does NOT spam again
  env.sandbox.runAllWatchers_();
  assert.equal(env.discordPayloads.length, 4);

  console.log('PASS [C]: Full E2E pipeline (baseline, slot reopen, calendar TIGHT/CONFLICT, anti-spam, session expiry cooldown)');
}

console.log('\nALL TESTS PASSED!');
