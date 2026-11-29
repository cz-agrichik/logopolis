'use strict';
// ============================================================
//  Платформа «браузер»: хранилище, перезапуск страницы, озвучка
// ============================================================

const Speech = {
  voice: null, warned: false,
  init() {
    if (!('speechSynthesis' in window)) return;
    const pick = () => {
      const vs = speechSynthesis.getVoices();
      this.voice = vs.find(v => /^el(-|_|$)/i.test(v.lang)) || null;
    };
    pick();
    speechSynthesis.onvoiceschanged = pick;
  },
  say(text, auto = false) {
    if (!('speechSynthesis' in window)) return;
    if (!this.voice) {
      if (!auto && !this.warned) {
        this.warned = true;
        UI.toast('В системе нет греческого голоса. Windows: Параметры → Время и язык → Речь → Добавить голоса → Ελληνικά');
      }
      return;
    }
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = this.voice.lang; u.voice = this.voice; u.rate = 0.9;
      speechSynthesis.speak(u);
    } catch (e) { /* без звука */ }
  },
};

/** Хранилище и перезапуск для ядра (Game.io). */
const BrowserIO = {
  load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
  save(key, text) { try { localStorage.setItem(key, text); } catch (e) { /* хранилище недоступно — играем без сохранения */ } },
  remove(key) { try { localStorage.removeItem(key); } catch (e) {} },
  /** Хранилище как есть (getItem / setItem / removeItem; запись может бросить) — для ReaderStore; null — недоступно. */
  storage() { try { return localStorage; } catch (e) { return null; } },
  /** Перезагрузка без ?параметров — для новой игры и сброса. */
  restart() { location.replace(location.pathname + '?fresh=' + Date.now()); },
};
