document.addEventListener('DOMContentLoaded', () => {
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  const STORAGE_KEY = 'roster_toster_saved_v1';
  const THEME_STORAGE_KEY = 'roster_toster_theme_v1';

  const state = {
    records: [],
    people: [],
    shifts: [],
    currentYear: 2026,
    currentMonth: 10,
    selectedDate: null,
    personFilter: 'ALL',
    shiftFilter: 'ALL',
    suggestionViewFilter: 'single',
    hasAnalyzedLeave: false,
    savedLeaveInputs: {
      days: '',
      sameExpiryMode: false,
      commonExpiry: '',
      expiries: []
    },
    analysis: {
      stackWithOff: [],
      stackAwayOff: [],
      singleDays: []
    },
    leaveHighlights: new Map()
  };

  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const MONTH_MAP = {
    jan: 0, january: 0,
    feb: 1, february: 1,
    mar: 2, march: 2,
    apr: 3, april: 3,
    may: 4,
    jun: 5, june: 5,
    jul: 6, july: 6,
    aug: 7, august: 7,
    sep: 8, sept: 8, september: 8,
    oct: 9, october: 9,
    nov: 10, november: 10,
    dec: 11, december: 11
  };

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function toISO(y, mZero, d) {
    return `${y}-${pad(mZero + 1)}-${pad(d)}`;
  }

  function getTodayISO() {
    const now = new Date();
    return toISO(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function isPastDate(dateISO) {
    return dateISO < getTodayISO();
  }

  function formatDisplayDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('en-US', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }

  function getShiftClass(shiftName) {
    const s = (shiftName || '').toLowerCase();
    if (s.includes('general') || s.includes('morning') || s === 'gs' || s === '1st') return 'shift-gs';
    if (s.includes('second') || s.includes('evening') || s === 'ss' || s === '2nd') return 'shift-ss';
    if (s.includes('night') || s === 'ns' || s === '3rd') return 'shift-ns';
    return 'shift-alt';
  }

  function getShiftColor(shiftName) {
    const cls = getShiftClass(shiftName);
    if (cls === 'shift-gs') return 'var(--shift-gs)';
    if (cls === 'shift-ss') return 'var(--shift-ss)';
    if (cls === 'shift-ns') return 'var(--shift-ns)';
    return 'var(--shift-alt)';
  }

  function cleanPersonName(raw) {
    return raw
      .replace(/\((?:from|through|till|until|w\.e\.f)[^)]*\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeShiftLabel(raw) {
    const s = raw.trim();
    if (/general\s*shift/i.test(s)) return 'General Shift';
    if (/second\s*shift/i.test(s)) return 'Second Shift';
    if (/night\s*shift/i.test(s)) return 'Night Shift';
    return s.replace(/\(.*?\)/g, '').trim() || 'General Shift';
  }

  function saveUploadedRosterToStorage(records, fileName) {
    try {
      const payload = {
        fileName,
        savedAt: new Date().toISOString(),
        records
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      refreshSavedRosterButton();
    } catch (err) {
      console.warn('Could not save roster to localStorage:', err);
    }
  }

  function getSavedRosterFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.records) && parsed.records.length) {
        return parsed;
      }
    } catch (err) {
      console.warn('Error reading saved roster:', err);
    }
    return null;
  }

  function refreshSavedRosterButton() {
    const saved = getSavedRosterFromStorage();
    const btn = document.getElementById('landingSavedBtn');
    const label = document.getElementById('landingSavedLabel');
    if (saved) {
      btn.classList.remove('hidden');
      label.textContent = `View Saved (${saved.fileName})`;
    } else {
      btn.classList.add('hidden');
    }
  }

  function showWorkspace() {
    document.getElementById('landingScreen').classList.add('hidden');
    document.getElementById('workspaceShell').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showLanding() {
    refreshSavedRosterButton();
    document.getElementById('workspaceShell').classList.add('hidden');
    document.getElementById('landingScreen').classList.remove('hidden');
    document.getElementById('landingStatus').textContent = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updatePlanButtonState() {
    const btn = document.getElementById('openLeaveModalBtn');
    if (state.personFilter === 'ALL') {
      btn.disabled = true;
      btn.title = 'Select a person in the Person filter to plan leaves';
    } else {
      btn.disabled = false;
      btn.title = `Plan leaves for ${state.personFilter}`;
    }
  }

  function updateLeaveViewDropdownState() {
    const pill = document.getElementById('leaveViewFilterPill');
    const select = document.getElementById('suggestionViewFilter');

    if (state.personFilter !== 'ALL' && state.hasAnalyzedLeave) {
      select.disabled = false;
      pill.classList.remove('is-disabled');
      pill.classList.add('leave-active-pill');
      select.title = 'Filter leave highlights on calendar';
    } else {
      select.disabled = true;
      pill.classList.add('is-disabled');
      pill.classList.remove('leave-active-pill');
      select.title = 'Apply a leave plan first to filter leave views';
    }
  }

  // Modal Popup & Toggle Controls
  const modalBackdrop = document.getElementById('leaveModalBackdrop');
  const sameExpiryToggle = document.getElementById('sameExpiryToggle');
  const singleExpiryContainer = document.getElementById('singleExpiryContainer');
  const multiExpiryContainer = document.getElementById('multiExpiryContainer');
  const balanceInput = document.getElementById('totalLeaveBalance');
  const balanceError = document.getElementById('leaveBalanceError');

  function syncExpiryModeUI(isSameMode) {
    if (isSameMode) {
      singleExpiryContainer.classList.remove('hidden');
      multiExpiryContainer.classList.add('hidden');
    } else {
      singleExpiryContainer.classList.add('hidden');
      multiExpiryContainer.classList.remove('hidden');
    }
  }

  sameExpiryToggle.addEventListener('change', (e) => {
    syncExpiryModeUI(e.target.checked);
  });

  balanceInput.addEventListener('input', () => {
    balanceInput.classList.remove('input-error');
    balanceError.classList.add('hidden');
  });

  function openLeaveModal() {
    if (state.personFilter === 'ALL') return;
    document.getElementById('modalPersonBadge').textContent = state.personFilter;
    balanceInput.classList.remove('input-error');
    balanceError.classList.add('hidden');

    balanceInput.value = state.savedLeaveInputs.days;
    sameExpiryToggle.checked = state.savedLeaveInputs.sameExpiryMode;
    document.getElementById('singleExpiryInput').value = state.savedLeaveInputs.commonExpiry;
    syncExpiryModeUI(state.savedLeaveInputs.sameExpiryMode);

    const list = document.getElementById('expiryList');
    list.innerHTML = '';
    state.savedLeaveInputs.expiries.forEach((expVal) => addExpiryDateRow(expVal));
    updateExpiryHint();

    modalBackdrop.classList.remove('hidden');
  }

  function closeLeaveModal() {
    modalBackdrop.classList.add('hidden');
  }

  document.getElementById('openLeaveModalBtn').addEventListener('click', openLeaveModal);
  document.getElementById('closeLeaveModalBtn').addEventListener('click', closeLeaveModal);
  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeLeaveModal();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modalBackdrop.classList.contains('hidden')) {
      closeLeaveModal();
    }
  });

  function applySavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') {
        document.documentElement.setAttribute('data-theme', saved);
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
      }
    } catch (err) {
      document.documentElement.setAttribute('data-theme', 'light');
    }
  }

  function toggleTheme() {
    const html = document.documentElement;
    const nextTheme = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', nextTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch (err) {
      console.warn('Could not save theme preference:', err);
    }
  }

  applySavedTheme();

  document.getElementById('themeToggle').addEventListener('click', toggleTheme);
  document.getElementById('landingThemeToggle').addEventListener('click', toggleTheme);

  const fileInput = document.getElementById('fileInput');
  document.getElementById('landingUploadBtn').addEventListener('click', () => fileInput.click());
  document.getElementById('headerUploadBtn').addEventListener('click', () => fileInput.click());
  document.getElementById('backLandingBtn').addEventListener('click', showLanding);

  document.getElementById('landingSavedBtn').addEventListener('click', () => {
    const saved = getSavedRosterFromStorage();
    if (saved) {
      loadRosterRecords(saved.records, saved.fileName, false);
    }
  });

  document.getElementById('landingSampleBtn').addEventListener('click', () => {
    loadRosterRecords(generateMarvelSampleRoster(), 'Marvel Sample Roster', false);
  });

  function updateExpiryHint() {
    const list = document.getElementById('expiryList');
    const hint = document.getElementById('expiryHint');
    const count = list.children.length;
    if (count === 0) {
      hint.textContent = 'No expiry dates set — all leaves apply across upcoming roster dates.';
    } else {
      hint.textContent = `${count} leave day(s) constrained by expiry; remaining balance has no expiry.`;
    }
  }

  function addExpiryDateRow(defaultVal = '') {
    const list = document.getElementById('expiryList');
    const idx = list.children.length + 1;
    const row = document.createElement('div');
    row.className = 'expiry-row';
    row.innerHTML = `
      <span class="expiry-tag">Leave #${idx} exp:</span>
      <input type="date" value="${defaultVal}" class="expiry-date-input" title="Expiry date for 1 leave day" />
      <button type="button" class="remove-expiry" title="Remove expiry date">
        <span class="material-symbols-rounded" style="font-size:18px;">close</span>
      </button>
    `;
    row.querySelector('.remove-expiry').addEventListener('click', () => {
      row.remove();
      Array.from(list.children).forEach((child, i) => {
        child.querySelector('.expiry-tag').textContent = `Leave #${i + 1} exp:`;
      });
      updateExpiryHint();
    });
    list.appendChild(row);
    updateExpiryHint();
  }

  document.getElementById('addExpiryBtn').addEventListener('click', () => addExpiryDateRow(''));

  // Drag & Drop File Upload
  const dropOverlay = document.getElementById('dropOverlay');
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropOverlay.classList.add('active');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) dropOverlay.classList.remove('active');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dropOverlay.classList.remove('active');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileUpload(e.target.files[0]);
      e.target.value = '';
    }
  });

  async function handleFileUpload(file) {
    const landingStatus = document.getElementById('landingStatus');
    const parseStatus = document.getElementById('parseStatus');
    landingStatus.textContent = `Analyzing "${file.name}"...`;
    parseStatus.textContent = `Analyzing "${file.name}"...`;

    try {
      const ext = file.name.split('.').pop().toLowerCase();
      let parsed = [];
      if (ext === 'pdf' || file.type === 'application/pdf') {
        parsed = await parsePDFRoster(file);
      } else {
        parsed = await parseExcelRoster(file);
      }

      if (!parsed.length) {
        const msg = `Could not detect schedule entries in "${file.name}". Check format or try another file.`;
        landingStatus.textContent = msg;
        parseStatus.textContent = msg;
        return;
      }

      saveUploadedRosterToStorage(parsed, file.name);
      loadRosterRecords(parsed, file.name, true);
    } catch (err) {
      console.error(err);
      const msg = `Error reading "${file.name}": ${err.message}`;
      landingStatus.textContent = msg;
      parseStatus.textContent = msg;
    }
  }

  function parseHeaderDate(token, contextYear, startMonthHint) {
    const clean = token.replace(/\./g, ',').trim();

    const isoMatch = clean.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (isoMatch) {
      return toISO(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    }

    const dmyMatch = clean.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (dmyMatch) {
      return toISO(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    }

    const dmText = clean.match(/(\d{1,2})[\s,-]+([A-Za-z]{3,9})(?:[\s,-]+(\d{4}))?/);
    if (dmText) {
      const day = Number(dmText[1]);
      const mKey = dmText[2].toLowerCase();
      if (MONTH_MAP[mKey] !== undefined) {
        const monthIdx = MONTH_MAP[mKey];
        let year = dmText[3] ? Number(dmText[3]) : contextYear;
        if (!dmText[3] && startMonthHint >= 8 && monthIdx <= 3) {
          year = contextYear + 1;
        }
        return toISO(year, monthIdx, day);
      }
    }
    return null;
  }

  async function parsePDFRoster(file) {
    if (!window.pdfjsLib) {
      throw new Error('PDF library still loading — please try again in a moment.');
    }
    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const allRecords = [];

    let baseYear = new Date().getFullYear();
    let startMonthHint = 0;
    const p1 = await pdf.getPage(1);
    const p1Content = await p1.getTextContent();
    const p1FullText = p1Content.items.map((it) => it.str).join(' ');
    const rangeMatch = p1FullText.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\s*-\s*(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
    if (rangeMatch) {
      baseYear = Number(rangeMatch[3]);
      const m0 = MONTH_MAP[rangeMatch[2].toLowerCase()];
      if (m0 !== undefined) startMonthHint = m0;
    }

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();

      const rows = [];
      const yTolerance = 4.5;

      for (const item of content.items) {
        const text = item.str.trim();
        if (!text) continue;
        const x = item.transform[4];
        const y = item.transform[5];

        let row = rows.find((r) => Math.abs(r.y - y) <= yTolerance);
        if (!row) {
          row = { y, items: [] };
          rows.push(row);
        }
        row.items.push({ x, text });
      }

      rows.sort((a, b) => b.y - a.y);
      rows.forEach((r) => r.items.sort((a, b) => a.x - b.x));

      const pageText = rows.map((r) => r.items.map((i) => i.text).join(' ')).join('\n');
      if (/shift\s+transition\s+plan/i.test(pageText) && !/\bON\b.*\bOFF\b/.test(pageText)) {
        continue;
      }

      let headerRowIdx = -1;
      let dateColumns = [];

      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        const detectedDates = [];
        for (const it of row.items) {
          const iso = parseHeaderDate(it.text, baseYear, startMonthHint);
          if (iso) {
            detectedDates.push({ x: it.x, dateISO: iso });
          }
        }
        if (detectedDates.length >= 2) {
          headerRowIdx = rIdx;
          dateColumns = detectedDates;
          break;
        }
      }

      if (headerRowIdx === -1 || !dateColumns.length) continue;

      let activeShift = 'General Shift';

      for (let rIdx = headerRowIdx + 1; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        const fullLine = row.items.map((i) => i.text).join(' ').trim();

        if (/^(total\s+coverage|minimum\s+target|week\s+\d+|three-shift\s+roster|roster\s+rules)/i.test(fullLine)) {
          break;
        }

        if (/(general|second|night|morning|evening)\s*shift/i.test(fullLine) && !/\b(ON|OFF)\b/.test(fullLine)) {
          activeShift = normalizeShiftLabel(fullLine);
          continue;
        }

        const firstColX = dateColumns[0].x - 28;
        const nameTokens = row.items.filter((it) => it.x < firstColX).map((it) => it.text);
        const statusItems = row.items.filter((it) => it.x >= firstColX);

        if (!nameTokens.length || !statusItems.length) continue;

        const personName = cleanPersonName(nameTokens.join(' '));
        if (!personName || /^(employee|name|total|minimum)$/i.test(personName)) continue;

        for (const st of statusItems) {
          const val = st.text.trim().toUpperCase();
          if (val === '-' || val === '—' || val === '') continue;

          let bestCol = null;
          let bestDist = Infinity;
          for (const col of dateColumns) {
            const dist = Math.abs(st.x - col.x);
            if (dist < bestDist) {
              bestDist = dist;
              bestCol = col;
            }
          }

          if (!bestCol || bestDist > 55) continue;

          const isOff = /^(OFF|WO|LEAVE|L|H|HOLIDAY)$/i.test(val);
          const isWork = /^(ON|P|PRESENT|W|WORK|GS|SS|NS|M|E|N)$/i.test(val);

          if (isOff || isWork) {
            allRecords.push({
              date: bestCol.dateISO,
              person: personName,
              shift: activeShift,
              isOff
            });
          }
        }
      }
    }

    return deduplicateRecords(allRecords);
  }

  async function parseExcelRoster(file) {
    if (!window.XLSX) {
      throw new Error('Excel library still loading — please try again in a moment.');
    }
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const allRecords = [];
    const baseYear = new Date().getFullYear();

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      if (!rows.length) continue;

      let headerRowIdx = -1;
      let dateCols = [];

      for (let r = 0; r < Math.min(rows.length, 15); r++) {
        const found = [];
        rows[r].forEach((cell, cIdx) => {
          if (cell === '' || cell === null) return;
          let iso = null;
          if (typeof cell === 'number' && cell > 35000 && cell < 60000) {
            const dt = XLSX.SSF.parse_date_code(cell);
            if (dt) iso = toISO(dt.y, dt.m - 1, dt.d);
          } else {
            iso = parseHeaderDate(String(cell), baseYear, 0);
          }
          if (iso) found.push({ cIdx, dateISO: iso });
        });
        if (found.length >= 2) {
          headerRowIdx = r;
          dateCols = found;
          break;
        }
      }

      if (headerRowIdx === -1) continue;

      let activeShift = 'General Shift';
      const nameColIdx = Math.max(0, dateCols[0].cIdx - 1);

      for (let r = headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        const rawName = String(row[nameColIdx] || '').trim();
        if (!rawName) continue;

        if (/(general|second|night|morning|evening)\s*shift/i.test(rawName)) {
          activeShift = normalizeShiftLabel(rawName);
          continue;
        }

        if (/^(total|minimum|coverage|target)/i.test(rawName)) continue;

        const personName = cleanPersonName(rawName);
        for (const col of dateCols) {
          const cellVal = String(row[col.cIdx] || '').trim().toUpperCase();
          if (!cellVal || cellVal === '-' || cellVal === '—') continue;

          const isOff = /^(OFF|WO|WEEK\s*OFF|LEAVE|L|H|HOLIDAY)$/i.test(cellVal);
          const isWork = !isOff;
          const shiftLabel = /^(ON|P|PRESENT|W)$/i.test(cellVal) ? activeShift : normalizeShiftLabel(cellVal);

          allRecords.push({
            date: col.dateISO,
            person: personName,
            shift: shiftLabel,
            isOff
          });
        }
      }
    }

    return deduplicateRecords(allRecords);
  }

  function deduplicateRecords(records) {
    const map = new Map();
    for (const rec of records) {
      const key = `${rec.date}__${rec.person}`;
      if (!map.has(key) || (!rec.isOff && map.get(key).isOff)) {
        map.set(key, rec);
      }
    }
    return Array.from(map.values());
  }

  function loadRosterRecords(records, sourceLabel = 'Roster', isSaved = false) {
    state.records = records;
    state.people = Array.from(new Set(records.map((r) => r.person))).sort();
    state.shifts = Array.from(new Set(records.filter((r) => !r.isOff).map((r) => r.shift))).sort();
    state.personFilter = 'ALL';
    state.shiftFilter = 'ALL';
    clearLeaveAnalysis();

    const sortedDates = Array.from(new Set(records.map((r) => r.date))).sort();
    const todayISO = getTodayISO();

    if (sortedDates.length) {
      // Focus current date if present in roster, otherwise closest upcoming date or start of roster
      const focusISO = sortedDates.includes(todayISO)
        ? todayISO
        : (sortedDates.find((d) => d >= todayISO) || sortedDates[0]);
      const [y, m] = focusISO.split('-').map(Number);
      state.currentYear = y;
      state.currentMonth = m - 1;
      state.selectedDate = focusISO;
    }

    const personFilter = document.getElementById('personFilter');
    personFilter.innerHTML = '<option value="ALL">All Team Members</option>';
    state.people.forEach((p) => {
      personFilter.innerHTML += `<option value="${p}">${p}</option>`;
    });

    const shiftFilter = document.getElementById('shiftFilter');
    shiftFilter.innerHTML = '<option value="ALL">All Shifts</option>';
    state.shifts.forEach((s) => {
      shiftFilter.innerHTML += `<option value="${s}">${s}</option>`;
    });

    const savedTag = isSaved || getSavedRosterFromStorage()?.fileName === sourceLabel ? ' • Saved locally' : '';
    document.getElementById('parseStatus').textContent =
      `${sourceLabel} • ${state.people.length} members (${sortedDates[0]} → ${sortedDates[sortedDates.length - 1]})${savedTag}`;

    updatePlanButtonState();
    updateLeaveViewDropdownState();
    showWorkspace();
    renderCalendar();
    if (state.selectedDate) renderDayInspector(state.selectedDate);
  }

  document.getElementById('prevMonth').addEventListener('click', () => {
    state.currentMonth--;
    if (state.currentMonth < 0) {
      state.currentMonth = 11;
      state.currentYear--;
    }
    renderCalendar();
  });

  document.getElementById('nextMonth').addEventListener('click', () => {
    state.currentMonth++;
    if (state.currentMonth > 11) {
      state.currentMonth = 0;
      state.currentYear++;
    }
    renderCalendar();
  });

  document.getElementById('personFilter').addEventListener('change', (e) => {
    state.personFilter = e.target.value;
    clearLeaveAnalysis();
    updatePlanButtonState();
    updateLeaveViewDropdownState();
    renderCalendar();
    if (state.selectedDate) renderDayInspector(state.selectedDate);
  });

  document.getElementById('shiftFilter').addEventListener('change', (e) => {
    state.shiftFilter = e.target.value;
    renderCalendar();
  });

  document.getElementById('suggestionViewFilter').addEventListener('change', (e) => {
    if (!state.hasAnalyzedLeave || state.personFilter === 'ALL') return;
    state.suggestionViewFilter = e.target.value;
    applyFilteredLeaveView(false);
  });

  function renderCalendar() {
    const grid = document.getElementById('calendarGrid');
    const monthLabel = document.getElementById('monthLabel');
    monthLabel.textContent = `${MONTHS[state.currentMonth]} ${state.currentYear}`;
    grid.innerHTML = '';

    const todayISO = getTodayISO();
    const firstDay = new Date(state.currentYear, state.currentMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(state.currentYear, state.currentMonth + 1, 0).getDate();
    const totalWeeks = Math.ceil((startOffset + daysInMonth) / 7);

    grid.style.gridTemplateRows = `repeat(${totalWeeks}, minmax(0, 1fr))`;

    for (let i = 0; i < startOffset; i++) {
      const blank = document.createElement('div');
      blank.className = 'day-cell other-month';
      grid.appendChild(blank);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateISO = toISO(state.currentYear, state.currentMonth, day);
      const dayRecords = state.records.filter((r) => r.date === dateISO);
      const leaveInfo = state.leaveHighlights.get(dateISO);
      const isToday = dateISO === todayISO;
      const isPast = dateISO < todayISO;

      const cell = document.createElement('div');
      cell.className = 'day-cell';
      if (isToday) cell.classList.add('today-cell');
      if (isPast) cell.classList.add('past-day');
      if (state.selectedDate === dateISO) cell.classList.add('selected');

      if (leaveInfo && !isPast) {
        if (leaveInfo.category === 'stack_with_off') {
          cell.classList.add('leave-stack-with-off');
          if (leaveInfo.isStackStart) cell.classList.add('leave-stack-start');
          if (leaveInfo.isStackEnd) cell.classList.add('leave-stack-end');
        } else if (leaveInfo.category === 'stack_away_off') {
          cell.classList.add('leave-stack-away-off');
          if (leaveInfo.isStackStart) cell.classList.add('leave-stack-start');
          if (leaveInfo.isStackEnd) cell.classList.add('leave-stack-end');
        }
      }

      const header = document.createElement('div');
      header.className = 'day-header';

      const numGroup = document.createElement('span');
      numGroup.className = 'day-num-group';
      numGroup.innerHTML = `<span>${day}</span>${isToday ? '<span class="today-badge">Today</span>' : ''}`;
      header.appendChild(numGroup);

      if (leaveInfo && !isPast) {
        if (leaveInfo.category === 'stack_with_off') {
          header.innerHTML += `<span class="stack-pill">${leaveInfo.totalBreakDays}d Break</span>`;
        } else if (leaveInfo.category === 'stack_away_off') {
          header.innerHTML += `<span class="stack-pill away">${leaveInfo.leaveCount}d Stack</span>`;
        }
      }
      cell.appendChild(header);

      if (state.personFilter === 'ALL') {
        const working = dayRecords.filter((r) => {
          if (r.isOff) return false;
          if (state.shiftFilter !== 'ALL' && r.shift !== state.shiftFilter) return false;
          return true;
        });

        const wrap = document.createElement('div');
        wrap.className = 'avatar-wrap';
        working.forEach((rec) => {
          const initials = rec.person.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase();
          const pill = document.createElement('span');
          pill.className = `avatar-circle ${getShiftClass(rec.shift)}`;
          pill.title = `${rec.person} (${rec.shift})`;
          pill.textContent = initials;
          wrap.appendChild(pill);
        });
        cell.appendChild(wrap);
      } else {
        const rec = dayRecords.find((r) => r.person === state.personFilter);
        const wrap = document.createElement('div');
        wrap.className = 'person-status-wrap';

        if (rec) {
          const matchesShift = state.shiftFilter === 'ALL' || rec.shift === state.shiftFilter;
          if (!matchesShift && !rec.isOff && (!leaveInfo || isPast)) {
            wrap.innerHTML = `<span class="status-sub" style="opacity:0.4;">${rec.shift.replace(' Shift', '')}</span>`;
          } else if (leaveInfo && !isPast) {
            let cls = 'leave-single';
            if (leaveInfo.category === 'stack_with_off') cls = 'leave-stacked-off';
            else if (leaveInfo.category === 'stack_away_off') cls = 'leave-stacked-away';

            wrap.innerHTML = `
              <div class="status-circle ${cls}">LV</div>
              <span class="status-sub" style="color:${leaveInfo.category === 'stack_away_off' ? 'var(--teal)' : 'var(--amber)'};">${leaveInfo.tagLabel}</span>
            `;
          } else if (rec.isOff) {
            wrap.innerHTML = `
              <div class="status-circle off">OFF</div>
              <span class="status-sub">Off</span>
            `;
          } else {
            wrap.innerHTML = `
              <div class="status-circle work">ON</div>
              <span class="status-sub">${rec.shift.replace(' Shift', '')}</span>
            `;
          }
        }
        cell.appendChild(wrap);
      }

      cell.addEventListener('click', () => {
        state.selectedDate = dateISO;
        renderCalendar();
        renderDayInspector(dateISO);
      });

      grid.appendChild(cell);
    }
  }

  function renderDayInspector(dateISO) {
    const titleEl = document.getElementById('selectedDateTitle');
    const badgeEl = document.getElementById('dayCoverageBadge');
    const bodyEl = document.getElementById('dayDetailBody');

    const todayISO = getTodayISO();
    const isToday = dateISO === todayISO;
    const isPast = dateISO < todayISO;

    titleEl.textContent = `${formatDisplayDate(dateISO)}${isToday ? ' (Today)' : isPast ? ' (Past)' : ''}`;
    const dayRecords = state.records.filter((r) => r.date === dateISO);

    if (!dayRecords.length) {
      badgeEl.textContent = 'No Data';
      badgeEl.className = 'coverage-badge low';
      bodyEl.innerHTML = `<p style="font-size:0.84rem;color:var(--text-muted);">No roster entries recorded for this date.</p>`;
      return;
    }

    const working = dayRecords.filter((r) => !r.isOff);
    const offPeople = dayRecords.filter((r) => r.isOff);
    const pct = Math.round((working.length / dayRecords.length) * 100);

    badgeEl.textContent = `${pct}% Working (${working.length}/${dayRecords.length})`;
    badgeEl.className = pct > 50 ? 'coverage-badge' : 'coverage-badge low';

    const leaveInfo = !isPast ? state.leaveHighlights.get(dateISO) : null;
    let html = '';

    if (leaveInfo) {
      const isAway = leaveInfo.category === 'stack_away_off';
      const borderCol = isAway ? 'var(--teal)' : 'var(--orange)';
      const bgCol = isAway ? 'var(--teal-bg)' : 'var(--amber-bg)';
      const titleCol = isAway ? 'var(--teal)' : 'var(--amber)';

      let desc = 'Standalone 1-day eligible leave option (no stack).';
      if (leaveInfo.category === 'stack_with_off') {
        desc = `Uses <b>${leaveInfo.leaveCount} leave day(s)</b> connected to week-offs for a <b>${leaveInfo.totalBreakDays}-day continuous break</b> (${leaveInfo.rangeLabel}).`;
      } else if (leaveInfo.category === 'stack_away_off') {
        desc = `Multi-day stack of <b>${leaveInfo.leaveCount} consecutive leave days</b> away from scheduled offs (${leaveInfo.rangeLabel}).`;
      }

      html += `
        <div style="background:${bgCol};border:1px solid ${borderCol};border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:0.8rem;">
          <strong style="color:${titleCol};">Suggested Leave (${leaveInfo.tagLabel})</strong><br/>
          <span style="color:var(--text);">
            ${desc} Team stays at <b>${leaveInfo.afterTeamPct}%</b> (Shift: <b>${leaveInfo.afterShiftPct}%</b>).
          </span>
        </div>
      `;
    }

    const shiftGroups = new Map();
    working.forEach((r) => {
      if (!shiftGroups.has(r.shift)) shiftGroups.set(r.shift, []);
      shiftGroups.get(r.shift).push(r.person);
    });

    shiftGroups.forEach((members, shiftName) => {
      html += `
        <div class="shift-group">
          <div class="shift-group-title">
            <span>${shiftName}</span>
            <span>${members.length} working</span>
          </div>
          <div class="person-chip-list">
            ${members
              .sort()
              .map(
                (m) => `
                <span class="person-chip">
                  <i class="dot" style="background:${getShiftColor(shiftName)}"></i>
                  ${m}
                </span>`
              )
              .join('')}
          </div>
        </div>
      `;
    });

    html += `
      <div class="shift-group">
        <div class="shift-group-title">
          <span>Scheduled Off / Leave</span>
          <span>${offPeople.length} off</span>
        </div>
        <div class="person-chip-list">
          ${
            offPeople.length
              ? offPeople
                  .sort((a, b) => a.person.localeCompare(b.person))
                  .map((o) => `<span class="person-chip off-chip">${o.person}</span>`)
                  .join('')
              : `<span style="font-size:0.8rem;color:var(--text-muted);">No scheduled offs</span>`
          }
        </div>
      </div>
    `;

    bodyEl.innerHTML = html;
  }

  function clearLeaveAnalysis() {
    state.hasAnalyzedLeave = false;
    state.analysis = { stackWithOff: [], stackAwayOff: [], singleDays: [] };
    state.leaveHighlights.clear();
    state.suggestionViewFilter = 'single';
    document.getElementById('suggestionViewFilter').value = 'single';
    updateLeaveViewDropdownState();
  }

  document.getElementById('clearLeaveBtn').addEventListener('click', () => {
    state.savedLeaveInputs = {
      days: '',
      sameExpiryMode: false,
      commonExpiry: '',
      expiries: []
    };
    clearLeaveAnalysis();
    closeLeaveModal();
    renderCalendar();
    if (state.selectedDate) renderDayInspector(state.selectedDate);
  });

  document.getElementById('analyzeLeaveBtn').addEventListener('click', () => {
    const rawVal = balanceInput.value.trim();
    const parsedDays = parseInt(rawVal, 10);

    if (!rawVal || isNaN(parsedDays) || parsedDays < 1) {
      balanceInput.classList.add('input-error');
      balanceError.classList.remove('hidden');
      balanceInput.focus();
      return;
    }

    const daysVal = Math.min(30, parsedDays);
    const sameMode = sameExpiryToggle.checked;
    const commonExpVal = document.getElementById('singleExpiryInput').value;
    const expiriesVal = Array.from(document.querySelectorAll('.expiry-date-input'))
      .map((inp) => inp.value)
      .filter(Boolean);

    state.savedLeaveInputs = {
      days: daysVal,
      sameExpiryMode: sameMode,
      commonExpiry: commonExpVal,
      expiries: expiriesVal
    };

    runLeaveAnalysis(true);
    closeLeaveModal();
  });

  function runLeaveAnalysis(shouldJumpToFirst = true) {
    const person = state.personFilter;
    const totalBalance = Number(state.savedLeaveInputs.days);
    if (!person || person === 'ALL' || !state.records.length || !totalBalance || totalBalance < 1) return;

    const todayISO = getTodayISO();
    const sameMode = state.savedLeaveInputs.sameExpiryMode;
    const commonExp = state.savedLeaveInputs.commonExpiry || null;
    const rawExpiries = sameMode
      ? (commonExp ? [commonExp] : [])
      : [...state.savedLeaveInputs.expiries].sort();

    const leaveDeadlines = [];
    for (let i = 0; i < totalBalance; i++) {
      if (sameMode) {
        leaveDeadlines.push(commonExp);
      } else {
        leaveDeadlines.push(rawExpiries[i] || null);
      }
    }

    const allDates = Array.from(new Set(state.records.map((r) => r.date))).sort();

    // Past dates (< todayISO) are marked PAST so they are never suggested as leave dates
    const dayMeta = allDates.map((date) => {
      const dayRecs = state.records.filter((r) => r.date === date);
      const personRec = dayRecs.find((r) => r.person === person);
      if (!personRec) return { date, status: 'NONE' };
      if (personRec.isOff) return { date, status: 'OFF', shift: personRec.shift };
      if (date < todayISO) return { date, status: 'PAST', shift: personRec.shift };

      const totalTeam = dayRecs.length;
      const workingTeam = dayRecs.filter((r) => !r.isOff).length;
      const afterTeamPct = Math.round(((workingTeam - 1) / totalTeam) * 100);

      const shiftRecs = dayRecs.filter((r) => r.shift === personRec.shift);
      const workingShift = shiftRecs.filter((r) => !r.isOff).length;
      const afterShiftPct = shiftRecs.length
        ? Math.round(((workingShift - 1) / shiftRecs.length) * 100)
        : afterTeamPct;

      const eligible = afterTeamPct > 50 && afterShiftPct > 50;
      return {
        date,
        status: eligible ? 'ELIGIBLE' : 'BLOCKED',
        shift: personRec.shift,
        afterTeamPct,
        afterShiftPct
      };
    });

    function fitsLeaveDeadlines(datesArr) {
      if (datesArr.length > totalBalance) return false;
      const sortedSlice = [...datesArr].sort();
      for (let k = 0; k < sortedSlice.length; k++) {
        const deadline = leaveDeadlines[k];
        if (deadline && sortedSlice[k] > deadline) return false;
      }
      return true;
    }

    const stackWithOff = [];
    const stackAwayOff = [];

    for (let len = 1; len <= totalBalance; len++) {
      for (let i = 0; i <= dayMeta.length - len; i++) {
        const slice = dayMeta.slice(i, i + len);
        if (slice.some((d) => d.status !== 'ELIGIBLE')) continue;

        const sliceDates = slice.map((d) => d.date);
        if (!fitsLeaveDeadlines(sliceDates)) continue;

        let offBefore = 0;
        let leftIdx = i - 1;
        while (leftIdx >= 0 && dayMeta[leftIdx].status === 'OFF') {
          offBefore++;
          leftIdx--;
        }

        let offAfter = 0;
        let rightIdx = i + len;
        while (rightIdx < dayMeta.length && dayMeta[rightIdx].status === 'OFF') {
          offAfter++;
          rightIdx++;
        }

        const usesExpiringLeave = rawExpiries.some((exp) => sliceDates.some((dt) => dt <= exp));

        if (offBefore > 0 || offAfter > 0) {
          const fullStart = dayMeta[i - offBefore].date;
          const fullEnd = dayMeta[i + len - 1 + offAfter].date;
          stackWithOff.push({
            category: 'stack_with_off',
            leaveDays: slice,
            leaveCount: len,
            totalBreakDays: offBefore + len + offAfter,
            rangeLabel: `${fullStart.slice(5)} to ${fullEnd.slice(5)}`,
            usesExpiringLeave
          });
        } else if (len >= 2) {
          stackAwayOff.push({
            category: 'stack_away_off',
            leaveDays: slice,
            leaveCount: len,
            totalBreakDays: len,
            rangeLabel: `${slice[0].date.slice(5)} to ${slice[slice.length - 1].date.slice(5)}`,
            usesExpiringLeave
          });
        }
      }
    }

    const sortStacks = (a, b) => {
      if (a.usesExpiringLeave !== b.usesExpiringLeave) return a.usesExpiringLeave ? -1 : 1;
      if (b.totalBreakDays !== a.totalBreakDays) return b.totalBreakDays - a.totalBreakDays;
      return a.leaveDays[0].date.localeCompare(b.leaveDays[0].date);
    };
    stackWithOff.sort(sortStacks);
    stackAwayOff.sort(sortStacks);

    const latestAllowedForSingle = sameMode
      ? commonExp
      : (rawExpiries.length >= totalBalance ? rawExpiries[rawExpiries.length - 1] : null);

    const singleDays = dayMeta
      .filter((d) => d.status === 'ELIGIBLE' && (!latestAllowedForSingle || d.date <= latestAllowedForSingle))
      .map((d) => ({
        category: 'single',
        date: d.date,
        afterTeamPct: d.afterTeamPct,
        afterShiftPct: d.afterShiftPct,
        usesExpiringLeave: rawExpiries.some((exp) => d.date <= exp)
      }));

    state.hasAnalyzedLeave = true;
    state.analysis = { stackWithOff, stackAwayOff, singleDays };
    updateLeaveViewDropdownState();

    applyFilteredLeaveView(shouldJumpToFirst);
  }

  function applyFilteredLeaveView(shouldJumpToFirst = false) {
    const mode = state.suggestionViewFilter;
    const { stackWithOff, stackAwayOff, singleDays } = state.analysis;
    state.leaveHighlights.clear();

    const includeStackWithOff = mode === 'ALL' || mode === 'stack_with_off';
    const includeStackAwayOff = mode === 'ALL' || mode === 'stack_away_off';
    const includeSingle = mode === 'ALL' || mode === 'single';

    if (includeStackWithOff) {
      stackWithOff.forEach((win) => {
        const tagLabel = win.usesExpiringLeave ? `Exp • ${win.leaveCount}d` : `${win.leaveCount}d+Off`;
        win.leaveDays.forEach((d, idx) => {
          const existing = state.leaveHighlights.get(d.date);
          if (!existing || existing.category !== 'stack_with_off' || win.totalBreakDays > existing.totalBreakDays) {
            state.leaveHighlights.set(d.date, {
              category: 'stack_with_off',
              leaveCount: win.leaveCount,
              totalBreakDays: win.totalBreakDays,
              rangeLabel: win.rangeLabel,
              isStackStart: idx === 0,
              isStackEnd: idx === win.leaveDays.length - 1,
              tagLabel,
              afterTeamPct: d.afterTeamPct,
              afterShiftPct: d.afterShiftPct
            });
          }
        });
      });
    }

    if (includeStackAwayOff) {
      stackAwayOff.forEach((win) => {
        const tagLabel = win.usesExpiringLeave ? `Exp • ${win.leaveCount}d` : `${win.leaveCount}d Stack`;
        win.leaveDays.forEach((d, idx) => {
          const existing = state.leaveHighlights.get(d.date);
          if (
            !existing ||
            (existing.category === 'stack_away_off' && win.leaveCount > existing.leaveCount)
          ) {
            state.leaveHighlights.set(d.date, {
              category: 'stack_away_off',
              leaveCount: win.leaveCount,
              totalBreakDays: win.leaveCount,
              rangeLabel: win.rangeLabel,
              isStackStart: idx === 0,
              isStackEnd: idx === win.leaveDays.length - 1,
              tagLabel,
              afterTeamPct: d.afterTeamPct,
              afterShiftPct: d.afterShiftPct
            });
          }
        });
      });
    }

    if (includeSingle) {
      singleDays.forEach((d) => {
        if (!state.leaveHighlights.has(d.date)) {
          state.leaveHighlights.set(d.date, {
            category: 'single',
            tagLabel: d.usesExpiringLeave ? 'Before Exp' : 'Single',
            afterTeamPct: d.afterTeamPct,
            afterShiftPct: d.afterShiftPct
          });
        }
      });
    }

    const highlightedDates = Array.from(state.leaveHighlights.keys()).sort();
    if (shouldJumpToFirst && highlightedDates.length) {
      jumpToDate(highlightedDates[0]);
    } else {
      renderCalendar();
      if (state.selectedDate) renderDayInspector(state.selectedDate);
    }
  }

  function jumpToDate(dateISO) {
    const [y, m] = dateISO.split('-').map(Number);
    state.currentYear = y;
    state.currentMonth = m - 1;
    state.selectedDate = dateISO;
    renderCalendar();
    renderDayInspector(dateISO);
  }

  function generateMarvelSampleRoster() {
    const team = [
      { name: 'Tony Stark', shift: 'General Shift', offDays: [5, 6] },
      { name: 'Steve Rogers', shift: 'General Shift', offDays: [3, 4] },
      { name: 'Natasha Romanoff', shift: 'General Shift', offDays: [0, 6] },
      { name: 'Bruce Banner', shift: 'General Shift', offDays: [1, 2] },
      { name: 'Clint Barton', shift: 'General Shift', offDays: [2, 3] },
      { name: 'Peter Parker', shift: 'Second Shift', offDays: [1, 2] },
      { name: 'Wanda Maximoff', shift: 'Second Shift', offDays: [6, 0] },
      { name: 'Stephen Strange', shift: 'Second Shift', offDays: [1, 2] },
      { name: 'Sam Wilson', shift: 'Second Shift', offDays: [5, 6] },
      { name: 'Bucky Barnes', shift: 'Second Shift', offDays: [4, 5] },
      { name: 'Thor Odinson', shift: 'Night Shift', offDays: [1, 2] },
      { name: 'Carol Danvers', shift: 'Night Shift', offDays: [3, 4] },
      { name: "T'Challa", shift: 'Night Shift', offDays: [4, 5] },
      { name: 'Scott Lang', shift: 'Night Shift', offDays: [6, 0] },
      { name: 'Vision', shift: 'Night Shift', offDays: [5, 6] }
    ];

    const records = [];
    const start = new Date(2026, 10, 16);
    for (let d = 0; d < 79; d++) {
      const cur = new Date(start);
      cur.setDate(start.getDate() + d);
      const iso = toISO(cur.getFullYear(), cur.getMonth(), cur.getDate());
      const dow = cur.getDay();

      team.forEach((member) => {
        records.push({
          date: iso,
          person: member.name,
          shift: member.shift,
          isOff: member.offDays.includes(dow)
        });
      });
    }
    return records;
  }

  refreshSavedRosterButton();
  updateLeaveViewDropdownState();

  // Interactive Honeycomb Dot-Grid Background on Landing Page
  (function initHoneycombGrid() {
    const canvas = document.getElementById('honeycombCanvas');
    const landingEl = document.getElementById('landingScreen');
    if (!canvas || !landingEl) return;

    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let dots = [];

    const SPACING = 34;
    const ROW_HEIGHT = SPACING * 0.8660254; // sin(60 deg) for true honeycomb lattice
    const INFLUENCE_RADIUS = 175;
    const MAX_BULGE_PUSH = 15;
    const BASE_RADIUS = 1.55;
    const PEAK_RADIUS = 4.2;

    const pointer = {
      x: -9999,
      y: -9999,
      targetX: -9999,
      targetY: -9999,
      active: false
    };

    function buildDots() {
      dots = [];
      const cols = Math.ceil(width / SPACING) + 3;
      const rows = Math.ceil(height / ROW_HEIGHT) + 3;

      for (let r = -1; r < rows; r++) {
        const y = r * ROW_HEIGHT;
        const xOffset = (Math.abs(r) % 2 === 1) ? SPACING * 0.5 : 0;
        for (let c = -1; c < cols; c++) {
          const x = c * SPACING + xOffset;
          dots.push({
            baseX: x,
            baseY: y,
            curX: x,
            curY: y,
            curR: BASE_RADIUS,
            curBoost: 0
          });
        }
      }
    }

    function resizeCanvas() {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildDots();
    }

    window.addEventListener('resize', resizeCanvas);

    window.addEventListener('mousemove', (e) => {
      if (landingEl.classList.contains('hidden')) return;
      pointer.targetX = e.clientX;
      pointer.targetY = e.clientY;
      pointer.active = true;
    }, { passive: true });

    window.addEventListener('mouseleave', () => {
      pointer.active = false;
      pointer.targetX = -9999;
      pointer.targetY = -9999;
    });

    window.addEventListener('touchmove', (e) => {
      if (landingEl.classList.contains('hidden')) return;
      if (e.touches && e.touches[0]) {
        pointer.targetX = e.touches[0].clientX;
        pointer.targetY = e.touches[0].clientY;
        pointer.active = true;
      }
    }, { passive: true });

    window.addEventListener('touchend', () => {
      pointer.active = false;
      pointer.targetX = -9999;
      pointer.targetY = -9999;
    });

    function animate() {
      requestAnimationFrame(animate);
      if (landingEl.classList.contains('hidden')) return;

      if (pointer.active) {
        if (pointer.x < -5000) {
          pointer.x = pointer.targetX;
          pointer.y = pointer.targetY;
        } else {
          pointer.x += (pointer.targetX - pointer.x) * 0.22;
          pointer.y += (pointer.targetY - pointer.y) * 0.22;
        }
      } else {
        pointer.x = -9999;
        pointer.y = -9999;
      }

      ctx.clearRect(0, 0, width, height);

      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

      for (let i = 0; i < dots.length; i++) {
        const dot = dots[i];
        const dx = dot.baseX - pointer.x;
        const dy = dot.baseY - pointer.y;
        const dist = Math.hypot(dx, dy);

        let targetX = dot.baseX;
        let targetY = dot.baseY;
        let targetR = BASE_RADIUS;
        let targetBoost = 0;

        if (dist < INFLUENCE_RADIUS) {
          const norm = 1 - dist / INFLUENCE_RADIUS;
          // Smooth dome/lens curve so the cursor area pops out organically
          const dome = Math.sin(norm * Math.PI * 0.5);
          const pushFactor = Math.sin(norm * Math.PI) * MAX_BULGE_PUSH;

          if (dist > 0.001) {
            targetX = dot.baseX + (dx / dist) * pushFactor;
            targetY = dot.baseY + (dy / dist) * pushFactor;
          }
          targetR = BASE_RADIUS + (PEAK_RADIUS - BASE_RADIUS) * (dome * dome);
          targetBoost = dome;
        }

        // Smooth spring interpolation
        dot.curX += (targetX - dot.curX) * 0.16;
        dot.curY += (targetY - dot.curY) * 0.16;
        dot.curR += (targetR - dot.curR) * 0.16;
        dot.curBoost += (targetBoost - dot.curBoost) * 0.16;

        ctx.beginPath();
        ctx.arc(dot.curX, dot.curY, dot.curR, 0, Math.PI * 2);

        if (isDark) {
          // Subtle white base dots shifting toward glowing cyan/blue pop under cursor
          const alpha = 0.16 + dot.curBoost * 0.68;
          if (dot.curBoost > 0.05) {
            ctx.fillStyle = `rgba(168, 199, 250, ${alpha.toFixed(3)})`;
          } else {
            ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
          }
        } else {
          // Subtle slate ink dots shifting toward Material blue pop under cursor
          const alpha = 0.16 + dot.curBoost * 0.62;
          if (dot.curBoost > 0.05) {
            ctx.fillStyle = `rgba(26, 115, 232, ${alpha.toFixed(3)})`;
          } else {
            ctx.fillStyle = `rgba(15, 23, 42, ${alpha.toFixed(3)})`;
          }
        }

        ctx.fill();
      }
    }

    resizeCanvas();
    animate();
  })();
});
