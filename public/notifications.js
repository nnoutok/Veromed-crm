(() => {
  'use strict';
  window.createLeadAlerts = ({ readCount, onNew, onMessage }) => {
    const $ = selector => document.querySelector(selector);
    const originalTitle = document.title, favicon = $('link[rel="icon"]'), originalIcon = favicon.getAttribute('href');
    const button = $('#sound-toggle'), testButton = $('#sound-test'), volumeInput = $('#sound-volume');
    let active = false, epoch = 0, inFlight = null, timer, baseline = null, unread = 0;
    let audio = null, soundEnabled = false, soundBusy = false, audioGeneration = 0;
    let volume = 80;
    const tones = new Set();
    try {
      soundEnabled = localStorage.getItem('veromed-sound-enabled') === 'true';
      const saved = Number(localStorage.getItem('veromed-sound-volume'));
      if (saved >= 20 && saved <= 100) volume = saved;
    } catch { /* Storage may be disabled; sound still works for this page. */ }
    volumeInput.value = volume;
    function saveSound() {
      try { localStorage.setItem('veromed-sound-enabled', String(soundEnabled)); localStorage.setItem('veromed-sound-volume', String(volume)); } catch {}
    }

    function renderSound() {
      button.setAttribute('aria-pressed', String(soundEnabled));
      const ready = soundEnabled && audio?.state === 'running';
      $('#sound-label').textContent = ready ? 'Звук увімкнено' : soundEnabled ? 'Активувати звук' : 'Увімкнути звук';
      button.title = ready ? 'Вимкнути звук нових заявок' : 'Увімкнути звук та прослухати тестовий сигнал';
      $('#sound-hint').textContent = ready
        ? 'Не чути? Перевірте, чи дозволено звук для цієї вкладки та чи ввімкнена гучність браузера у Windows.'
        : soundEnabled ? 'Натисніть «Активувати звук», щоб браузер дозволив сигнал у цій вкладці.'
        : 'Щоб чути нові заявки, натисніть «Увімкнути звук» або «Перевірити звук».';
      $('#sound-volume-value').textContent = volume + '%';
    }
    function render() {
      document.title = unread ? `(${unread}) Нові заявки · VeroMed` : originalTitle;
      $('#new-leads-banner').hidden = unread === 0;
      $('#new-leads-label').textContent = unread ? `Нові заявки: ${unread}` : '';
      const badge = unread > 9 ? '9+' : unread;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#fbf1f0"/><path d="m13 17 14 35 14-35" fill="none" stroke="#95252c" stroke-width="7" stroke-linejoin="round"/><circle cx="48" cy="16" r="16" fill="#b72035"/><text x="48" y="22" text-anchor="middle" font-family="Arial,sans-serif" font-size="19" font-weight="bold" fill="white">${badge}</text></svg>`;
      favicon.setAttribute('href', unread ? 'data:image/svg+xml,' + encodeURIComponent(svg) : originalIcon);
    }
    function stopTones() {
      for (const tone of tones) { try { tone.stop(); } catch {} }
      tones.clear();
    }
    async function resumeSound() {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error('Audio unavailable');
      if (!audio || audio.state === 'closed') {
        audio = new Audio();
        audio.onstatechange = renderSound;
      }
      if (audio.state !== 'running') {
        // Start resume synchronously in the button handler, before any await.
        const resumed = audio.resume();
        let timeout;
        try {
          await Promise.race([resumed, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Audio blocked')), 3000); })]);
        } finally { clearTimeout(timeout); }
      }
      if (audio.state !== 'running') throw new Error('Audio suspended');
    }
    function chime() {
      stopTones();
      // Two clear three-note phrases, with a sustained envelope audible on laptop speakers.
      [660, 880, 1046, 660, 880, 1046].forEach((frequency, index) => {
        const oscillator = audio.createOscillator(), gain = audio.createGain();
        const start = audio.currentTime + .04 + (index % 3) * .26 + Math.floor(index / 3) * 1.05;
        const level = .45 * volume / 100;
        oscillator.type = 'triangle'; oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(level, start + .02);
        gain.gain.setValueAtTime(level, start + .18);
        gain.gain.exponentialRampToValueAtTime(.001, start + .30);
        oscillator.connect(gain); gain.connect(audio.destination); tones.add(oscillator);
        oscillator.onended = () => { tones.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(start); oscillator.stop(start + .31);
      });
    }
    async function playSound(test = false) {
      if (!active || soundBusy || (!test && !soundEnabled)) return;
      if (test) { soundEnabled = true; saveSound(); }
      const current = epoch, soundVersion = audioGeneration;
      soundBusy = true; testButton.disabled = true;
      try {
        await resumeSound();
        if (!active || current !== epoch || soundVersion !== audioGeneration || !soundEnabled) return;
        chime(); renderSound();
        if (test) onMessage('Відтворюється тестовий сигнал. Якщо тиша — перевірте звук вкладки та мікшер гучності Windows.');
      } catch {
        if (active && current === epoch && soundVersion === audioGeneration && soundEnabled) {
          renderSound();
          $('#sound-hint').textContent = 'Браузер не дозволив сигнал. Натисніть «Перевірити звук» та перевірте дозволи звуку для сайту.';
          onMessage('Звук не відтворився. Нові заявки залишаються позначеними на вкладці.');
        }
      } finally { soundBusy = false; testButton.disabled = false; }
    }
    button.addEventListener('click', () => {
      if (!active) return;
      if (soundEnabled && (audio?.state === 'running' || soundBusy)) {
        soundEnabled = false; audioGeneration++; saveSound(); stopTones(); renderSound();
      } else return playSound(true);
    });
    testButton.addEventListener('click', () => playSound(true));
    volumeInput.addEventListener('input', () => { volume = Math.max(20, Math.min(100, Number(volumeInput.value) || 80)); saveSound(); renderSound(); });
    // Restore a previously requested sound after refresh on a real user gesture.
    const restoreSound = event => {
      if (event.target?.closest('#sound-toggle, #sound-test')) return;
      if (active && soundEnabled && audio?.state !== 'running' && !soundBusy) {
        const current = epoch;
        resumeSound().then(() => { if (active && current === epoch) renderSound(); }).catch(() => {});
      }
    };
    document.addEventListener('pointerdown', restoreSound);
    document.addEventListener('keydown', restoreSound);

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
        if (added) { unread += added; render(); void playSound(); onNew(added); }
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
        audioGeneration++; stopTones(); render(); renderSound();
        if (audio?.state === 'running') audio.suspend().catch(() => {});
      },
      check,
      get unread() { return unread; },
      acknowledge(count = unread) { unread = Math.max(0, unread - count); render(); },
    };
  };
})();
