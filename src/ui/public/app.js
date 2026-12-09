(() => {
  const elState = document.getElementById('run-state');
  const elHint = document.getElementById('control-hint');
  const elFeed = document.getElementById('log-feed');
  const btnStart = document.getElementById('btn-start');
  const btnPause = document.getElementById('btn-pause');
  const btnContinue = document.getElementById('btn-continue');
  const btnClear = document.getElementById('btn-clear');
  const btnRefreshNicks = document.getElementById('btn-refresh-nicks');
  const elNickList = document.getElementById('nick-list');
  const elNicksMeta = document.getElementById('nicks-meta');

  const statEls = {
    jobsStarted: document.getElementById('stat-started'),
    jobsSucceeded: document.getElementById('stat-ok'),
    jobsFailed: document.getElementById('stat-fail'),
    jobsSkipped: document.getElementById('stat-skip'),
    warnings: document.getElementById('stat-warn'),
    xuEarned: document.getElementById('stat-xu'),
  };

  let runState = 'idle';
  let filter = 'all';
  let stickToBottom = true;
  let nickSwitching = false;
  let lastNicksPayload = null;
  const MAX_ROWS = 800;

  const HINTS = {
    idle: 'Bấm Start để mở Chrome. Đăng nhập TTC + Facebook trên cửa sổ bot nếu được hỏi.',
    starting: 'Đang khởi động / chờ phiên đăng nhập…',
    running: 'Bot đang chạy. Pause sẽ hoàn thành job hiện tại rồi dừng.',
    pausing: 'Đang hoàn thành job hiện tại rồi tạm dừng…',
    paused:
      'Đã tạm dừng. Chọn nick trên panel trái (TTC + Trang FB) rồi Continue để chạy tiếp.',
    stopping: 'Đang dừng…',
    error: 'Phiên lỗi — kiểm tra log, rồi Start lại.',
  };

  function setStats(stats) {
    if (!stats) return;
    for (const [key, node] of Object.entries(statEls)) {
      if (node && stats[key] != null) node.textContent = String(stats[key]);
    }
  }

  function setRunState(state) {
    runState = state || 'idle';
    elState.textContent = runState;
    elState.dataset.state = runState;
    if (nickSwitching) {
      elHint.textContent = 'Đang đổi nick (TTC + Trang FB)…';
    } else {
      elHint.textContent = HINTS[runState] || '';
    }

    btnStart.disabled = !(runState === 'idle' || runState === 'error');
    btnPause.disabled = runState !== 'running';
    btnContinue.disabled = runState !== 'paused' || nickSwitching;
    const canRefreshNicks =
      !nickSwitching &&
      (runState === 'running' ||
        runState === 'paused' ||
        runState === 'pausing' ||
        runState === 'starting');
    btnRefreshNicks.disabled = !canRefreshNicks;
    if (lastNicksPayload) {
      setNicks({ ...lastNicksPayload, switching: nickSwitching });
    }
  }

  function canSelectNicks() {
    return runState === 'paused' && !nickSwitching;
  }

  async function selectNick(id) {
    if (!canSelectNicks()) return;
    nickSwitching = true;
    setRunState(runState);
    try {
      const data = await post('/api/nicks/select', { id });
      if (data && data.nicks) setNicks(data);
      else if (data && data.ok === false && data.nicks) setNicks(data.nicks);
      if (data && data.ok) {
        appendLog({
          ts: Date.now(),
          level: 'ok',
          message: `Đã chọn nick ${id}`,
        });
      }
    } finally {
      nickSwitching = false;
      setRunState(runState);
    }
  }

  function setNicks(payload) {
    if (!payload) return;
    lastNicksPayload = payload;
    if (typeof payload.switching === 'boolean') {
      nickSwitching = payload.switching;
    }
    const nicks = Array.isArray(payload.nicks) ? payload.nicks : [];
    const activeId = payload.activeId ? String(payload.activeId) : null;
    const active = activeId
      ? nicks.find((n) => String(n.id) === activeId)
      : null;
    const selectable = canSelectNicks();

    if (nickSwitching) {
      elNicksMeta.textContent = 'Đang đổi nick…';
    } else if (nicks.length && active) {
      elNicksMeta.textContent = selectable
        ? `${nicks.length} nick · bấm để đổi`
        : `${nicks.length} nick · 1 đang chạy`;
    } else if (nicks.length && activeId) {
      elNicksMeta.textContent = `${nicks.length} nick · session chưa khớp list`;
    } else if (nicks.length) {
      elNicksMeta.textContent = selectable
        ? `${nicks.length} nick · bấm để chọn`
        : `${nicks.length} nick`;
    } else {
      elNicksMeta.textContent = 'Chưa tải list';
    }

    elNickList.replaceChildren();
    const ordered = [...nicks].sort((a, b) => {
      const aActive = String(a.id) === activeId ? 0 : 1;
      const bActive = String(b.id) === activeId ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return String(a.name || a.id).localeCompare(String(b.name || b.id), 'vi');
    });

    for (const nick of ordered) {
      const isActive = Boolean(activeId && String(nick.id) === activeId);
      const li = document.createElement('li');
      li.className =
        'nick-item' +
        (isActive ? ' is-active' : '') +
        (selectable && !isActive ? ' is-selectable' : '') +
        (nickSwitching ? ' is-busy' : '');
      li.setAttribute('role', 'listitem');

      const labelName =
        nick.name && nick.name !== nick.id ? nick.name : nick.id;

      const row = document.createElement('div');
      row.className = 'nick-row';

      const dot = document.createElement('span');
      dot.className = 'nick-live-dot';
      dot.setAttribute('aria-hidden', 'true');

      const name = document.createElement('span');
      name.className = 'nick-name';
      name.textContent = labelName;

      row.append(dot, name);

      if (isActive) {
        const live = document.createElement('span');
        live.className = 'nick-live-label';
        live.textContent = 'Live';
        row.append(live);
        li.setAttribute('aria-current', 'true');
        li.setAttribute('aria-label', `Đang chạy: ${labelName}`);
      }

      const id = document.createElement('div');
      id.className = 'nick-id';
      id.textContent = nick.id;

      if (selectable && !isActive) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nick-select-btn';
        btn.setAttribute('aria-label', `Chọn nick ${labelName}`);
        btn.append(row, id);
        btn.addEventListener('click', () => {
          void selectNick(nick.id);
        });
        li.append(btn);
      } else {
        li.append(row, id);
      }

      elNickList.appendChild(li);
    }

    btnContinue.disabled = runState !== 'paused' || nickSwitching;
  }

  function formatTime(ts) {
    try {
      return new Date(ts).toLocaleTimeString('vi-VN', { hour12: false });
    } catch {
      return '--:--:--';
    }
  }

  function appendLog(payload) {
    if (!payload) return;
    const row = document.createElement('div');
    row.className = 'log-row';
    row.dataset.level = payload.level || 'info';

    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = formatTime(payload.ts);

    const level = document.createElement('span');
    level.className = 'log-level';
    level.dataset.level = payload.level || 'info';
    level.textContent = payload.level || 'info';

    const msg = document.createElement('span');
    msg.className = 'log-msg';
    msg.textContent = payload.message || '';

    row.append(time, level, msg);
    applyFilterToRow(row);
    elFeed.appendChild(row);

    while (elFeed.children.length > MAX_ROWS) {
      elFeed.removeChild(elFeed.firstChild);
    }

    if (stickToBottom) {
      elFeed.scrollTop = elFeed.scrollHeight;
    }
  }

  function applyFilterToRow(row) {
    const level = row.dataset.level;
    const show = filter === 'all' || level === filter;
    row.classList.toggle('is-hidden', !show);
  }

  function refreshFilter() {
    for (const row of elFeed.querySelectorAll('.log-row')) {
      applyFilterToRow(row);
    }
  }

  async function post(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      appendLog({
        ts: Date.now(),
        level: 'err',
        message: data.error || `Request failed: ${path}`,
      });
    }
    if (data.state) setRunState(data.state);
    return data;
  }

  btnStart.addEventListener('click', () => {
    void post('/api/run/start');
  });
  btnPause.addEventListener('click', () => {
    void post('/api/run/pause');
  });
  btnContinue.addEventListener('click', () => {
    void post('/api/run/continue');
  });
  btnClear.addEventListener('click', () => {
    elFeed.replaceChildren();
  });
  btnRefreshNicks.addEventListener('click', async () => {
    btnRefreshNicks.disabled = true;
    const data = await post('/api/nicks/refresh');
    if (data && data.nicks) setNicks(data);
    setRunState(runState);
  });

  document.querySelectorAll('.chip[data-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.chip[data-filter]').forEach((c) => {
        c.classList.toggle('is-active', c === chip);
      });
      filter = chip.dataset.filter || 'all';
      refreshFilter();
    });
  });

  elFeed.addEventListener('scroll', () => {
    const gap = elFeed.scrollHeight - elFeed.scrollTop - elFeed.clientHeight;
    stickToBottom = gap < 48;
  });

  function connectEvents() {
    const es = new EventSource('/api/events');

    es.addEventListener('log', (ev) => {
      try {
        appendLog(JSON.parse(ev.data));
      } catch {
        // ignore bad frame
      }
    });

    es.addEventListener('stats', (ev) => {
      try {
        setStats(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('run', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        setRunState(data.state);
      } catch {
        // ignore
      }
    });

    es.addEventListener('nicks', (ev) => {
      try {
        setNicks(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      // Browser will retry EventSource automatically.
    };
  }

  setRunState('idle');
  connectEvents();

  fetch('/api/run/state')
    .then((r) => r.json())
    .then((data) => {
      if (data.state) setRunState(data.state);
      if (data.stats) setStats(data.stats);
      if (data.nicks) setNicks(data.nicks);
    })
    .catch(() => {});
})();
