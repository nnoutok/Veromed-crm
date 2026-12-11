(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const labels = { new: 'Нова', processing: 'У роботі', booked: 'Записано', declined: 'Не записано' };
  const deliveryLabels = { pending: 'Очікує надсилання', sending: 'Перевірте доставку', sent: 'Надіслано', failed: 'Не надіслано', unknown: 'Не підтверджено', not_required: 'Вручну' };
  const colors = { new: '#ccaa6a', processing: '#8ea9c0', booked: '#95252c', declined: '#cdc5c5' };
  const paths = {
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
    chart: '<path d="M3 3v18h18M8 16v-4m5 4V7m5 9v-7"/>',
    pin: '<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5M21 12H9"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18m-12 4h2m4 0h2"/>',
    trend: '<path d="m3 17 6-6 4 4 8-10m-6 0h6v6"/>',
    search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
    download: '<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
    refresh: '<path d="M20 7a8 8 0 0 0-14-2L3 8m0-5v5h5m-4 9a8 8 0 0 0 14 2l3-3m0 5v-5h-5"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
    inbox: '<path d="m3 3-2 12v6h22v-6L21 3ZM1 15h6l2 3h6l2-3h6"/>',
    edit: '<path d="m16 3 5 5L9 20l-6 1 1-6ZM14 5l5 5"/>',
  };
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.info}</svg>`;
  document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { demo: false, authenticated: false, page: 1, status: '', q: '', total: 0, days: [], lead: null, generation: 0, view: 'overview' };
  const alerts = window.createLeadAlerts({
    readCount: () => api('/api/lead-count'),
    onNew: () => { if (!document.hidden && !$('#lead-dialog').open) loadData(); },
    onMessage: text => toast(text),
  });
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const addDays = (day, count) => new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10);
  const dayLabel = (day, short = false) => new Date(day + 'T12:00:00Z').toLocaleDateString('uk-UA', short ? { day: '2-digit', month: '2-digit' } : { day: 'numeric', month: 'long' });
  const dateLabel = value => new Date(value).toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: 'short' });
  const timeLabel = value => new Date(value).toLocaleTimeString('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' });
  const periodQuery = () => new URLSearchParams({ from: $('#from').value, to: $('#to').value });
  let toastTimer;
  function toast(text) { $('#toast').textContent = text; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4200); }
  async function api(path, options = {}) {
    let response;
    try { response = await fetch(path, { ...options, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...options.headers }, signal: AbortSignal.timeout(25000) }); }
    catch { throw new Error('Не вдалося з’єднатися. Перевірте інтернет і повторіть дію.'); }
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 401 && path !== '/api/login') showLogin();
      throw new Error(data.message || 'Не вдалося виконати дію.');
    }
    return data;
  }
  function showLogin() {
    state.authenticated = false; state.generation++;
    alerts.stop();
    $('#workspace').hidden = true; $('#login').hidden = false; $('#boot').hidden = true;
    $('#lead-dialog').close(); $('#leads-body').replaceChildren(); $('#daily-body').replaceChildren();
    state.lead = null; $('#password').value = '';
  }
  function showWorkspace(session) {
    state.authenticated = true; state.demo = session.demo;
    $('#login').hidden = true; $('#boot').hidden = true; $('#workspace').hidden = false; $('#demo-banner').hidden = !session.demo;
    $('.admin-name').textContent = session.username || 'Адміністратор';
    $('#today-label').textContent = new Date().toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'long', year: 'numeric' });
    setView(); alerts.start(); loadData();
  }
  function setView() {
    const previousView = state.view;
    state.view = ['overview','leads','stats'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
    const titles = { overview: ['Огляд заявок', 'Від першого звернення до запису на прийом.'], leads: ['Усі заявки', 'Контакти, домовленості та наступний крок.'], stats: ['Статистика за днями', 'Бачте результати роботи за обраний період.'] };
    $('#page-title').textContent = titles[state.view][0]; $('#page-subtitle').textContent = titles[state.view][1];
    const overview = state.view === 'overview';
    $('#workspace').dataset.view = state.view;
    $('#main').setAttribute('aria-label', titles[state.view][0]);
    $('.page-heading').hidden = true;
    $('.period-toolbar').hidden = true;
    $('#notification-status').hidden = true;
    $('#sound-hint').hidden = true;
    $('.notification-toolbar').hidden = !overview;
    $('.metrics').hidden = !overview;
    $('#metric-period').textContent = overview ? 'за останні 30 днів' : 'за вибраний період';
    $('#insights').hidden = !overview; $('#leads-panel').hidden = state.view !== 'leads'; $('#daily-panel').hidden = state.view !== 'stats';
    if (overview && previousView !== 'overview' && state.authenticated) loadData();
    $('#list-title').textContent = 'Заявки за останні 30 днів';
    document.querySelectorAll('[data-nav]').forEach(el => { el.classList.toggle('active', el.dataset.nav === state.view); if (el.dataset.nav === state.view) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current'); });
  }
  window.addEventListener('hashchange', setView);
  function selectPeriod(number) {
    $('#to').value = today(); $('#from').value = addDays(today(), 1 - number); state.page = 1;
    document.querySelectorAll('[data-period]').forEach(el => { const selected = Number(el.dataset.period) === number; el.classList.toggle('selected', selected); el.setAttribute('aria-pressed', String(selected)); });
  }
  selectPeriod(30);
  document.querySelectorAll('[data-period]').forEach(el => el.addEventListener('click', () => { selectPeriod(Number(el.dataset.period)); loadData(); }));
  $('#period-form').addEventListener('submit', event => { event.preventDefault(); state.page = 1; document.querySelectorAll('[data-period]').forEach(el => { el.classList.remove('selected'); el.setAttribute('aria-pressed', 'false'); }); loadData(); });
  $('#refresh').addEventListener('click', () => { loadData(); alerts.check(); });
  $('#view-new-leads').addEventListener('click', async () => {
    const button = $('#view-new-leads'), unread = alerts.unread;
    button.disabled = true; clearTimeout(searchTimer);
    selectPeriod(30); state.q = ''; state.status = ''; $('#search').value = '';
    document.querySelectorAll('[data-status]').forEach(el => { const selected = el.dataset.status === ''; el.classList.toggle('selected', selected); el.setAttribute('aria-pressed', String(selected)); });
    location.hash = 'leads'; setView();
    try {
      if (await loadData()) { alerts.acknowledge(unread); $('#leads-panel').scrollIntoView({ block: 'start' }); }
    } finally { button.disabled = false; }
  });
  document.querySelectorAll('[data-status]').forEach(el => el.addEventListener('click', () => {
    state.status = el.dataset.status; state.page = 1;
    document.querySelectorAll('[data-status]').forEach(button => { button.classList.toggle('selected', button === el); button.setAttribute('aria-pressed', String(button === el)); }); loadData();
  }));
  let searchTimer;
  $('#search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.q = $('#search').value.trim(); state.page = 1; loadData(); }, 250); });
  $('#previous').addEventListener('click', () => { if (state.page > 1) { state.page--; loadData(); } });
  $('#next').addEventListener('click', () => { if (state.page * 25 < state.total) { state.page++; loadData(); } });
  function expandedDays(rows) {
    const index = new Map(rows.map(row => [row.day, row])); const days = [];
    for (let day = $('#from').value; day <= $('#to').value; day = addDays(day, 1)) {
      const row = index.get(day) || {}; days.push({ day, ...Object.fromEntries(['total','new_count','processing','booked','declined'].map(key => [key, Number(row[key] || 0)])) });
    }
    return days;
  }
  function renderStats(rows) {
    state.days = expandedDays(rows);
    const totals = state.days.reduce((sum, day) => { for (const key of Object.keys(sum)) sum[key] += day[key]; return sum; }, { total: 0, new_count: 0, processing: 0, booked: 0, declined: 0 });
    $('#metric-total').textContent = totals.total; $('#metric-open').textContent = totals.new_count + totals.processing; $('#metric-booked').textContent = totals.booked;
    $('#metric-rate').textContent = totals.total ? Math.round(totals.booked / totals.total * 100) + '%' : '—'; $('#nav-count').textContent = totals.total || '';
    $('#status-breakdown').innerHTML = Object.entries(labels).map(([key, label]) => { const count = totals[key === 'new' ? 'new_count' : key]; return `<div class="status-row"><div><span>${label}</span><strong>${count}</strong></div><div class="status-track"><i style="width:${totals.total ? count / totals.total * 100 : 0}%;background:${colors[key]}"></i></div></div>`; }).join('');
    $('#daily-body').innerHTML = [...state.days].reverse().map(day => `<tr><td>${dayLabel(day.day)}</td><td><strong>${day.total}</strong></td><td>${day.new_count}</td><td>${day.processing}</td><td>${day.booked}</td><td>${day.declined}</td><td>${day.total ? Math.round(day.booked / day.total * 100) + '%' : '—'}</td></tr>`).join('');
    renderChart();
  }
  function renderChart() {
    const size = Math.max(1, Math.ceil(state.days.length / 28)), buckets = [];
    for (let i = 0; i < state.days.length; i += size) { const group = state.days.slice(i, i + size); buckets.push({ day: group[0].day, last: group.at(-1).day, total: group.reduce((n,d) => n + d.total, 0), booked: group.reduce((n,d) => n + d.booked, 0) }); }
    $('#chart-caption').textContent = size === 1 ? 'За датою надходження заявки' : `За датою надходження · стовпчик об’єднує до ${size} днів`;
    const width = 640, height = 180, left = 29, bottom = 151, max = Math.max(4, ...buckets.map(b => b.total));
    const top = Math.ceil(max / 4) * 4, step = (width - left - 8) / Math.max(1, buckets.length), bar = Math.min(34, step * .63);
    let content = Array.from({ length: 5 }, (_, i) => { const y = bottom - i * 33; return `<line x1="${left}" x2="${width}" y1="${y}" y2="${y}"/><text x="19" y="${y+4}" text-anchor="end">${top * i / 4}</text>`; }).join('');
    content += buckets.map((b,i) => { const x = left + step * i + (step - bar) / 2, allH = b.total / top * 132, bookedH = b.booked / top * 132;
      const label = i % Math.max(1, Math.ceil(buckets.length / 7)) === 0 || i === buckets.length - 1;
      return `<g><title>${dayLabel(b.day)}${b.last !== b.day ? ' – ' + dayLabel(b.last) : ''}: ${b.total} заявок, записано ${b.booked}</title><rect class="bar-all" x="${x}" y="${bottom-allH}" width="${bar}" height="${allH}" rx="3"/><rect class="bar-booked" x="${x}" y="${bottom-bookedH}" width="${bar}" height="${bookedH}" rx="3"/>${label ? `<text x="${x+bar/2}" y="173" text-anchor="middle">${dayLabel(b.day,true)}</text>` : ''}</g>`; }).join('');
    $('#chart').innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Заявки та записи за вибраний період. Точні значення доступні в розділі Статистика.">${content}</svg>`;
  }
  function renderLeads(result) {
    state.total = result.total;
    $('#list-count').textContent = `${result.total} у вибірці · спочатку найновіші`;
    $('#leads-body').innerHTML = result.leads.map(lead => {
      const initials = lead.name.trim().split(/\s+/).slice(0,2).map(s => s[0]).join('').toUpperCase();
      const appointment = lead.appointment_local ? dayLabel(lead.appointment_local.slice(0,10), true) + ' · ' + lead.appointment_local.slice(11,16) : '—';
      return `<tr><td><div class="contact-cell"><span class="contact-initial">${escape(initials)}</span><div><strong>${escape(lead.name)}</strong>${state.demo ? `<small>${escape(lead.phone)}</small>` : `<a href="tel:${escape(lead.phone)}">${escape(lead.phone)}</a>`}</div></div></td><td class="date-cell">${dateLabel(lead.created_at)}<small>${timeLabel(lead.created_at)} · ${lead.source === 'website' ? 'Сайт' : 'Вручну'}</small></td><td><span class="badge badge-${escape(lead.status)}">${escape(labels[lead.status] || lead.status)}</span></td><td class="date-cell">${appointment}</td><td><span class="telegram-state ${['failed','unknown','sending'].includes(lead.telegram_state) ? 'problem' : ''}">${deliveryLabels[lead.telegram_state] || '—'}</span></td><td><button class="row-open" data-open="${escape(lead.id)}" aria-label="Відкрити заявку: ${escape(lead.name)}">${icon('edit')}</button></td></tr>`;
    }).join('');
    $('#empty').hidden = result.leads.length > 0;
    $('#pagination-label').textContent = result.total ? `${(state.page - 1)*25 + 1}–${Math.min(state.page*25,result.total)} із ${result.total}` : 'Заявок не знайдено';
    $('#previous').disabled = state.page <= 1; $('#next').disabled = state.page*25 >= result.total;
  }
  async function loadData() {
    if (!state.authenticated) return;
    if ($('#to').value !== today()) selectPeriod(30);
    const generation = ++state.generation, params = periodQuery();
    if (!params.get('from') || !params.get('to') || params.get('from') > params.get('to') || Date.parse(params.get('to')) - Date.parse(params.get('from')) > 365 * 86400000) { $('#page-error').textContent = 'Оберіть коректний період, не довший за рік.'; $('#page-error').hidden = false; return; }
    $('#refresh').disabled = true;
    const listParams = new URLSearchParams(params); listParams.set('status', state.status); listParams.set('q', state.q); listParams.set('page', state.page);
    try {
      const [result, stats] = await Promise.all([api('/api/leads?' + listParams), api('/api/stats?' + params)]);
      if (generation !== state.generation || !state.authenticated) return;
      if (state.page > 1 && !result.leads.length && result.total > 0) { state.page = Math.ceil(result.total / 25); return loadData(); }
      renderLeads(result); renderStats(stats.days); $('#page-error').hidden = true;
      $('#sync-time').textContent = 'Оновлено о ' + timeLabel(new Date());
      return true;
    } catch (error) { if (generation === state.generation) { $('#page-error').textContent = error.message; $('#page-error').hidden = false; } }
    finally { if (generation === state.generation) $('#refresh').disabled = false; }
  }
  $('#login-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = event.submitter; button.disabled = true; $('#login-error').hidden = true;
    try { await api('/api/login', { method: 'POST', body: JSON.stringify({ username: $('#username').value, password: $('#password').value }) }); $('#password').value = ''; showWorkspace(await api('/api/session')); }
    catch (error) { $('#login-error').textContent = error.message; $('#login-error').hidden = false; }
    finally { button.disabled = false; }
  });
  $('#logout').addEventListener('click', async () => { try { await api('/api/logout', { method: 'POST', body: '{}' }); showLogin(); } catch (error) { toast(error.message); } });
  $('#export').addEventListener('click', async () => {
    const button = $('#export'); button.disabled = true;
    try {
      const response = await fetch('/api/export?' + periodQuery(), { credentials: 'same-origin', signal: AbortSignal.timeout(30000) });
      if (!response.ok) { if (response.status === 401) showLogin(); throw new Error((await response.json()).message || 'Експорт не вдався.'); }
      const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
      link.href = url; link.download = `VeroMed-${$('#from').value}-${$('#to').value}.csv`; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) { toast(error.message); } finally { button.disabled = false; }
  });
  function fillDrawer(lead) {
    state.lead = lead;
    $('#drawer-title').textContent = lead ? 'Заявка · ' + lead.name : 'Нова заявка';
    $('#lead-name').value = lead?.name || ''; $('#lead-phone').value = lead?.phone || ''; $('#lead-status').value = lead?.status || 'new';
    $('#lead-appointment').value = lead?.appointment_local?.slice(0,16) || ''; $('#lead-notes').value = lead?.notes || '';
    $('#appointment-field').hidden = $('#lead-status').value !== 'booked'; $('#drawer-error').hidden = true;
    $('#lead-meta').textContent = lead ? `Надійшла ${dateLabel(lead.created_at)} о ${timeLabel(lead.created_at)} · ${lead.source === 'website' ? 'Із сайту' : 'Додано вручну'}` : '';
    const problem = lead && ['pending','failed','unknown','sending'].includes(lead.telegram_state);
    $('#delivery').hidden = !problem;
    $('#delivery').innerHTML = problem ? `<span>Telegram: ${deliveryLabels[lead.telegram_state]}</span><button type="button" id="retry-telegram" class="button subtle">Повторити</button>` : '';
    if (problem) $('#retry-telegram').addEventListener('click', retryTelegram);
    $('#save-lead').disabled = false;
  }
  async function openLead(id) {
    try { const result = await api('/api/leads/' + encodeURIComponent(id)); fillDrawer(result.lead); $('#lead-dialog').showModal(); }
    catch (error) { toast(error.message); }
  }
  $('#leads-body').addEventListener('click', event => { const button = event.target.closest('[data-open]'); if (button) openLead(button.dataset.open); });
  $('#new-lead').addEventListener('click', () => { fillDrawer(null); $('#lead-dialog').showModal(); });
  $('#close-dialog').addEventListener('click', () => $('#lead-dialog').close()); $('#cancel-dialog').addEventListener('click', () => $('#lead-dialog').close());
  $('#lead-status').addEventListener('change', () => { $('#appointment-field').hidden = $('#lead-status').value !== 'booked'; });
  $('#lead-form').addEventListener('submit', async event => {
    event.preventDefault(); if ($('#save-lead').disabled) return;
    const button = $('#save-lead'); button.disabled = true; $('#drawer-error').hidden = true;
    const input = Object.fromEntries(new FormData(event.currentTarget));
    if (state.lead) input.version = state.lead.version;
    try {
      await api(state.lead ? '/api/leads/' + state.lead.id : '/api/leads', { method: state.lead ? 'PATCH' : 'POST', body: JSON.stringify(input) });
      $('#lead-dialog').close(); toast('Заявку збережено'); await loadData();
    } catch (error) { $('#drawer-error').textContent = error.message; $('#drawer-error').hidden = false; }
    finally { button.disabled = false; }
  });
  async function retryTelegram(event) {
    if (['unknown','sending'].includes(state.lead.telegram_state) && !confirm('Telegram міг отримати попереднє повідомлення. Повторне надсилання може створити копію. Продовжити?')) return;
    const button = event.currentTarget; button.disabled = true;
    try {
      const result = await api('/api/leads/' + state.lead.id + '/notify', { method: 'POST', body: '{}' });
      // Keep unsaved fields intact; refresh delivery state without discarding edits.
      state.lead.telegram_state = result.lead.telegram_state;
      if (result.state === 'sent') { $('#delivery').hidden = true; toast(state.demo ? 'Демо: надсилання змодельовано' : 'Повідомлення надіслано'); }
      else { $('#drawer-error').textContent = result.state === 'skipped' ? 'Надсилання вже виконується або завершене. Оновіть картку за хвилину.' : 'Доставку не підтверджено. Заявка залишається в CRM.'; $('#drawer-error').hidden = false; }
      loadData();
    } catch (error) { $('#drawer-error').textContent = error.message; $('#drawer-error').hidden = false; }
    finally { button.disabled = false; }
  }
  setInterval(() => { if (state.authenticated && !document.hidden && !$('#lead-dialog').open) loadData(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (state.authenticated && !document.hidden && !$('#lead-dialog').open) loadData(); });
  $('#lead-dialog').addEventListener('close', () => { if (state.authenticated && alerts.unread && !document.hidden) loadData(); });
  api('/api/session').then(session => session.authenticated ? showWorkspace(session) : showLogin()).catch(error => { showLogin(); $('#login-error').textContent = error.message; $('#login-error').hidden = false; });
})();
