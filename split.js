// 右の欄（合計・料金・保存した選択）と地図のあいだの「つまみ」（2026-11-29）
// ドラッグ／矢印キーで右の欄の幅を変える。ダブルクリック（Enter）で元の幅（360px）に戻す。幅はこのブラウザに覚える。パソコン幅（961px〜）だけ
(function () {
  var layout = document.querySelector('.layout.has-split'), bar = document.getElementById('splitBar');
  if (!layout || !bar) return;
  var KEY = 'haifu-side-w', DEF = 360, MIN = 300;
  function max() { return Math.max(MIN, Math.round(layout.clientWidth * 0.6)); }
  function clamp(w) { return Math.min(max(), Math.max(MIN, Math.round(w))); }
  function get() { var v = getComputedStyle(layout).getPropertyValue('--side-w'); return parseFloat(v) || DEF; }
  var t;
  function set(w, save) {
    w = clamp(w);
    layout.style.setProperty('--side-w', w + 'px');
    bar.setAttribute('aria-valuenow', w); bar.setAttribute('aria-valuemax', max());
    clearTimeout(t); t = setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 60); // 地図と一覧を新しい幅に合わせる
    if (save) { try { localStorage.setItem(KEY, String(w)); } catch (e) {} }
  }
  try { var saved = parseFloat(localStorage.getItem(KEY)); if (saved) set(saved, false); } catch (e) {}
  bar.setAttribute('aria-valuemin', MIN);
  bar.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    e.preventDefault(); bar.setPointerCapture(e.pointerId); document.body.classList.add('splitting');
    var startX = e.clientX, startW = get(); // つかんだ位置からの動きの分だけ変える（つかんだ瞬間に跳ねない）
    function move(ev) { set(startW + (startX - ev.clientX), false); }
    function up(ev) { bar.releasePointerCapture(ev.pointerId); document.body.classList.remove('splitting'); bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); set(get(), true); }
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  });
  bar.addEventListener('dblclick', function () { set(DEF, true); });
  bar.addEventListener('keydown', function (e) {
    var w = get(), step = e.shiftKey ? 60 : 20;
    if (e.key === 'ArrowLeft') { e.preventDefault(); set(w + step, true); }        // 左へ＝右の欄が広くなる
    else if (e.key === 'ArrowRight') { e.preventDefault(); set(w - step, true); }
    else if (e.key === 'Home') { e.preventDefault(); set(max(), true); }
    else if (e.key === 'End') { e.preventDefault(); set(MIN, true); }
    else if (e.key === 'Enter') { e.preventDefault(); set(DEF, true); }
  });
  window.addEventListener('resize', function () { var w = get(); if (w > max()) layout.style.setProperty('--side-w', max() + 'px'); });
})();
