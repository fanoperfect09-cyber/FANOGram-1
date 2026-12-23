'use strict';
/* FANOGram : langues. Les textes de l'application sont écrits en anglais ; chaque langue est un dictionnaire
   anglais -> traduction (fr.js, fr2.js pour le français ; langs.js pour les autres). Texte absent = anglais. */
(() => {
  const n = window.SOC = window.SOC || {};
  const LANGS = { en: 'English', fr: 'Français', es: 'Español', pt: 'Português', de: 'Deutsch', zh: '中文', ar: 'العربية', hi: 'हिन्दी', ru: 'Русский', ja: '日本語' };
  const LOCALE = { en: 'en-GB', fr: 'fr-FR', es: 'es-ES', pt: 'pt-PT', de: 'de-DE', zh: 'zh-CN', ar: 'ar-SA', hi: 'hi-IN', ru: 'ru-RU', ja: 'ja-JP' };
  let cur = localStorage.getItem('fano.lang');
  if (!LANGS[cur]) { const nav = (navigator.language || 'en').slice(0, 2).toLowerCase(); cur = LANGS[nav] ? nav : 'en'; }
  const FR = {}, DICT = { fr: FR };
  function t(k, ...a) {
    let s = (cur !== 'en' && DICT[cur] && DICT[cur][k]) || k;
    a.forEach((v, i) => { s = s.split('{' + i + '}').join(String(v)); });
    return s;
  }
  document.documentElement.lang = cur;
  document.documentElement.dir = cur === 'ar' ? 'rtl' : 'ltr';
  Object.assign(n, {
    t, n: (c, one, many) => c + ' ' + t(c === 1 ? one : many), LANGS, FR, DICT,
    setLang(l) { if (LANGS[l]) { localStorage.setItem('fano.lang', l); location.reload(); } },
    get lang() { return cur; }, locale: () => LOCALE[cur] || 'en-GB'
  });
})();
