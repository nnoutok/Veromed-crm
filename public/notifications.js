(() => {
  'use strict';
  window.createLeadAlerts = ({ readCount, onNew, onMessage }) => {
    const $ = selector => document.querySelector(selector);
    const originalTitle = document.title, favicon = $('link[rel="icon"]'), originalIcon = favicon.getAttribute('href');
    const button = $('#sound-toggle');
    let active = false, epoch = 0, inFlight = null, timer, baseline = null, unread = 0;
    let audio = null, soundEnabled = false;

    function renderSound() {
      button.setAttribute('aria-pressed', String(soundEnabled));
      $('#sound-label').textContent = soundEnabled ? 'Звук увімкнено' : 'Увімкнути звук';
      button.title = soundEnabled ? 'Вимкнути звук нових заявок' : 'Увімкнути звук для цієї вкладки та прослухати тестовий сигнал';
    }
    function render() {
      document.title = unread ? `(${unread}) Нові заявки · VeroMed` : originalTitle;
      $('#new-leads-banner').hidden = unread === 0;
      $('#new-leads-label').textContent = unread ? `Нові заявки: ${unread}` : '';
      const badge = unread > 9 ? '9+' : unread;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#fbf1f0"/><path d="m13 17 14 35 14-35" fill="none" stroke="#95252c" stroke-width="7" stroke-linejoin="round"/><circle cx="48" cy="16" r="16" fill="#b72035"/><text x="48" y="22" text-anchor="middle" font-family="Arial,sans-serif" font-size="19" font-weight="bold" fill="white">${badge}</text></svg>`;
      favicon.setAttribute('href', unread ? 'data:image/svg+xml,' + encodeURIComponent(svg) : originalIcon);
    }
    function chime() {
      if (!soundEnabled) return;
      if (audio?.state !== 'running') {
        soundEnabled = false; renderSound();
        onMessage('Браузер призупинив звук. Натисніть «Увімкнути звук» ще раз.');
        return;
      }
      try {
        [660, 880].forEach((frequency, index) => {
          const oscillator = audio.createOscillator(), gain = audio.createGain();
          const start = audio.currentTime + index * .16;
          oscillator.type = 'sine'; oscillator.frequency.value = frequency;
          gain.gain.setValueAtTime(0, start);
          gain.gain.linearRampToValueAtTime(.12, start + .015);
          gain.gain.exponentialRampToValueAtTime(.001, start + .22);
          oscillator.connect(gain); gain.connect(audio.destination);
          oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
          oscillator.start(start); oscillator.stop(start + .23);
        });
      } catch {
        soundEnabled = false; renderSound();
        onMessage('Звук недоступний. Позначка нових заявок залишається на вкладці.');
      }
    }
    button.addEventListener('click', async () => {
      if (!active || button.disabled) return;
      if (soundEnabled) { soundEnabled = false; renderSound(); return; }
      const current = epoch;
      button.disabled = true;
      try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) throw new Error('Audio unavailable');
        if (!audio || audio.state === 'closed') {
          audio = new Audio();
          audio.onstatechange = () => {
            if (soundEnabled && audio.state !== 'running') { soundEnabled = false; renderSound(); }
          };
        }
        // Resume directly in the click handler: browsers require a user gesture.
        await audio.resume();
        if (!active || current !== epoch) return;
        if (audio.state !== 'running') throw new Error('Audio suspended');
        soundEnabled = true; renderSound(); chime();
        onMessage('Звук увімкнено. Нові заявки супроводжуватимуться цим сигналом.');
      } catch {
        if (active && current === epoch) onMessage('Не вдалося ввімкнути звук. Перевірте дозволи звуку для сайту.');
      } finally { button.disabled = false; }
    });

    async function check() {
      if (!active || inFlight === epoch) return;
      clearTimeout(timer);
      const current = epoch; inFlight = current;
      try {
        const { total } = await readCount();
        if (!active || current !== epoch) return;
        if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid count');
        // CRM only adds/updates leads. A status change or another filter cannot increase this count.
        const added = baseline === null ? 0 : Math.max(0, total - baseline);
        baseline = total;
        $('#notification-status').textContent = 'Автоперевірка заявок · кожні 15 с';
        $('#notification-status').classList.remove('offline');
        if (added) { unread += added; render(); chime(); onNew(added); }
      } catch {
        if (active && current === epoch) {
          $('#notification-status').textContent = 'Немає зв’язку із заявками · повторюємо перевірку…';
          $('#notification-status').classList.add('offline');
        }
      } finally {
        if (inFlight === current) inFlight = null;
        if (active && current === epoch) timer = setTimeout(check, 15000);
      }
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    window.addEventListener('online', check);
    return {
      start() {
        if (active) return;
        active = true; epoch++; baseline = null; unread = 0; render(); renderSound();
        $('#notification-status').textContent = 'Перевірка нових заявок…';
        check();
      },
      stop() {
        active = false; epoch++; clearTimeout(timer); baseline = null; unread = 0;
        soundEnabled = false; render(); renderSound();
        if (audio?.state === 'running') audio.suspend().catch(() => {});
      },
      check,
      get unread() { return unread; },
      acknowledge(count = unread) { unread = Math.max(0, unread - count); render(); },
    };
  };
})();
