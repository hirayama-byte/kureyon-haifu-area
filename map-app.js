// 同時配布エリア選択（地図版）：実際の地図の上で区画を選び、部数と配布料金を計算する
(function () {
  'use strict';

  const Other = window.HaifuOtherPrice;
  // 名古屋市だけは誌をさらにコース（区画）に分けて選ぶ: groups = 誌、areas = コース（data/other-nagoya.js を開いたときに読み込む）
  const sheets = window.HAIFU_OTHER.map(({ id, title, source, fold, mags }) => (id === 'other-nagoya' ? {
    id, title, source, fold, other: true, courses: true, areas: [],
    groups: mags.map((m, i) => ({ id: m.url, url: m.url, title: m.name, name: m.name, copies: m.copies, count: 0, tone: window.HaifuMap.tones[i], up: null }))
  } : {
    id, title, source, fold, other: true,
    groups: [{ id, title, tone: 'kita' }],
    areas: mags.map((m, i) => ({
      ...m, key: m.url, code: String(i + 1), group: id, polys: [], label: null,
      tone: window.HaifuMap.tones[i % window.HaifuMap.tones.length]
    }))
  }));
  const AREAS = window.HAIFU_GEO.concat(sheets);
  let lastSheet = sheets[0].id;
  const isMags = () => !!AREA.other && !AREA.courses;                       // 1誌＝1区画のシート
  const word = () => (isMags() ? '誌' : AREA.courses ? 'コース' : '区画');   // 数えるときの言葉
  const geoState = { geo: 'idle', nagoya: 'idle' };
  let pendingHash = '';   // コースのデータを読み込む前に開かれた共有URL（読み込んだあとで選択を戻す）
  const { SIZE_PRICE, calcFee, fmt, fmtUnit } = window.HaifuPrice;
  const $ = id => document.getElementById(id);
  // 部数の調整（extras.js）
  let X = null;

  let AREA = null;
  let map = null;
  const selectedBy = {};
  let selected = new Set();
  let zones = {};   // key -> 地図上の区画
  let rows = {};    // key -> 一覧の行

  const groupOf = a => AREA.groups.find(g => g.id === a.group);
  const displayCode = a => a.extra ? window.HaifuLabel.tableLabel(a).trim()+'（地図なし）' : a.code;
  const labelOf = a => `${groupOf(a).title} ${displayCode(a)}`;
  // 地名が「祖父江7」のように番号と同じなら、地名は重ねて出さない
  const nameOf = a => (a.name === a.group + a.code ? '' : a.name);
  // 地図に出す呼び名: 一覧の地名に番号が入っていれば地名（北方1 など）、なければ番号（label.js）
  const shortOf = window.HaifuLabel.mapLabel;
  const tableLabel = a => a.extra ? displayCode(a) : (a.course ? a.code : window.HaifuLabel.tableLabel(a)); // コースは町名が長いので番号だけ

  // ---- エリア ----
  const tabDates=new Map();
  function refreshDates() {
    for(const [area,node] of tabDates) {
      const labels=Copies.labels(area);
      node.textContent=labels?.tab||'';
      node.parentElement.setAttribute('aria-label',labels?.aria||area.title);
    }
  }
  function buildAreaTabs() {
    const nav = $('areaTabs');
    nav.innerHTML = '';
    for (const ar of [...AREAS, { id: 'other', title: 'その他' }]) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.area = ar.id;
      const title=document.createElement('span');
      title.textContent=ar.title;
      b.append(title);
      if(ar.id!=='other') {
        const date=document.createElement('small');
        tabDates.set(ar,date);
        b.append(date);
      }
      b.addEventListener('click', () => {
        const id = ar.id === 'other' ? lastSheet : ar.id;
        if (id !== AREA.id) { setArea(id); update(); }
      });
      (ar.other ? $('otherTabs') : nav).appendChild(b);
    }
    refreshDates();
  }
  // 大きいデータは、使うエリアを最初に開いたときだけ読み込む
  function loadOnce(name, file, done) {
    if (geoState[name] !== 'idle') return;
    geoState[name] = 'loading';
    const script = document.createElement('script');
    script.src = file;
    script.onload = script.onerror = () => { geoState[name] = done() ? 'ready' : 'failed'; showLoaded(name); };
    document.head.appendChild(script);
  }
  function showLoaded(name) {
    if (!AREA.other || (name === 'nagoya') !== !!AREA.courses) return;
    if (AREA.courses) { setArea(AREA.id); update(); } else { buildMap(); repaintAll(); }
  }
  function loadGeo() {
    loadOnce('geo', 'data/other-geo.js?v=2026122602', () => {
      const geo = window.HAIFU_OTHER_GEO;
      if (geo) for (const sheet of sheets) for (const a of sheet.areas) Object.assign(a, geo[a.url]);
      return !!geo;
    });
  }
  function loadCourses(sheet) {
    loadOnce('nagoya', 'data/other-nagoya.js?v=2026122602', () => {
      const data = window.HAIFU_OTHER_NAGOYA;
      if (!data) return false;
      for (const g of sheet.groups) {
        const list = data.find(x => x.url === g.id).courses;
        g.copies = list.reduce((s, c) => s + c.copies, 0); g.count = list.length;
        sheet.areas.push(...list.map(c => ({ ...c, key: c.url, group: g.id, course: true })));
      }
      Copies.apply(sheet);
      if (pendingHash) {
        const size = $('size').value, unit = unitOverride;
        readHash(pendingHash); pendingHash = '';
        if (AREA !== sheet) { $('size').value = size; unitOverride = unit; }
      }
      return true;
    });
  }

  const lead = document.querySelector('.lead');
  const priceNote = document.querySelector('.fee + .note');
  const defaults = { lead: lead.textContent, note: priceNote.textContent, shape: $('shape').textContent, reset: $('resetAll').title };
  function configureSheet() {
    const other = !!AREA.other, courses = !!AREA.courses;
    if (other) { lastSheet = AREA.id; if (courses) loadCourses(AREA); else loadGeo(); }
    $('otherTabs').hidden = !other;
    document.querySelectorAll('#areaTabs button, #otherTabs button').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.area === AREA.id || (other && b.dataset.area === 'other')));
    });
    $('circleBar').hidden = $('omForm').hidden = document.querySelector('.adjust').hidden = isMags();
    document.querySelector('.price-lines').hidden = other;
    $('magPrice').hidden = !other;
    $('foldNote').textContent = other ? AREA.fold : '';
    $('insert').disabled = other;
    if (other) $('insert').value = $('fold').value = '0';
    for (const opt of $('size').options) {
      opt.hidden = !other && opt.value === 'B5';
      opt.disabled = other ? !Other.supports(AREA, opt.value) : opt.hidden;
    }
    if ($('size').selectedOptions[0]?.disabled) $('size').value = 'A4';
    $('labelText').textContent = isMags() ? '誌名を表示' : '番号を表示';
    $('countText').textContent = (isMags() ? '' : ' ') + word() + 'を選択中';
    $('resetAll').title = other ? 'この地域の選択・部数・単価を消し、A4に戻します' : defaults.reset;
    lead.textContent = courses ? '地図のコースをタップすると、配布部数と料金を自動で計算します。住所・円・下の一覧からも選べます。' : other ? '地図や一覧から情報誌を選び、配布部数と単価を確認できます。' : defaults.lead;
    document.querySelector('.list-card').setAttribute('aria-label', isMags() ? '情報誌の一覧' : word() + 'の一覧');
    document.querySelector('.list-head h2').textContent = isMags() ? '情報誌一覧' : word() + '一覧';
    $('shape').textContent = courses ? '区画の形：配布会社提供の区画データ（Google マップで作成）を使用。境目は実際と少しずれることがあります。' : other ? '市町の全域を表示（国土交通省 国土数値情報（行政区域データ）を加工して作成）' : defaults.shape;
    priceNote.textContent = courses ? '単価は1部あたり（税別）です。セグメント配布・1誌の全数配布・4誌すべての全数配布で変わります' : other ? '単価は併配料金表の1部あたり（税別）です。情報誌ごとに異なります' : defaults.note;
  }

  function setArea(id) {
    AREA = AREAS.find(a => a.id === id) || AREAS[0];
    selected = selectedBy[AREA.id] = selectedBy[AREA.id] || new Set();
    X.setArea(AREA.id);
    configureSheet();
    showSource();
    $('legend').innerHTML = (isMags() ? [] : AREA.groups).map(g => `<span><i class="sw sw-${g.tone}"></i>${g.title}</span>`).join('') + '<span><i class="sw sw-sel"></i>選択中</span>';
    buildMap();
    buildBulk();
    buildTables();
    AREA.areas.forEach(a => paint(a.key));
  }

  // ---- 地図 ----
  function buildMap() {
    const el = $('geoMap');
    hideCircle();
    if (map) map.hideHome();
    if (map) map.destroy();
    hideTip();
    const notice = $('mapNotice');
    notice.hidden = !AREA.other || AREA.areas.some(a => a.polys.length);
    notice.textContent = geoState[AREA.courses ? 'nagoya' : 'geo'] !== 'failed' ? '地図を読み込んでいます…'
      : AREA.courses ? 'コースのデータを読み込めませんでした。ページを再読み込みしてください。'
      : '地図を読み込めませんでした。一覧から情報誌を選択できます。';
    map = window.HaifuMap.create(el, { wide: AREA.other, alwaysLabels: isMags() });
    zones = {};
    for (const a of AREA.areas) {
      if (!a.polys.length) continue; // 地図に場所がない区画（一覧だけ）
      const tone = isMags() ? a.tone : groupOf(a).tone;
      zones[a.key] = map.addZone(
        { polys: a.polys, label: a.label, tone, partial: a.partial, text: isMags() ? a.name : shortOf(a) },
        { onClick: () => { toggle(a.key); showTip(a, true); }, onHover: on => (on ? showTip(a, false) : hideTip()) }
      );
    }
    map.setLabels($('showLabels').checked);
    map.fitAll();
  }

  let tipTimer = null;
  function showTip(a, fromTap) {
    const tip = $('mapTip');
    const on = selected.has(a.key);
    tip.innerHTML = `<b>${labelOf(a)}</b> ${nameOf(a)}<br>${fmt(a.copies)}部` +
      (a.partial ? `<br>${a.partial}` : '') +
      (fromTap ? `<span class="tip-state ${on ? 'on' : 'off'}">${on ? '選択しました' : '解除しました'}</span>` : '');
    tip.hidden = false;
    clearTimeout(tipTimer);
    if (fromTap) tipTimer = setTimeout(hideTip, 1800);
  }
  function hideTip() { $('mapTip').hidden = true; }

  // ---- 円で選ぶ（ピンから半径○km） ----
  // 区画の面積の半分以上が円の中に入っていれば、その区画を選ぶ
  const CIRCLE_SHARE = 0.5;
  let circle = null;        // { lat, lng }（円を出していないときは null）
  let circleHits = [];      // 円に入る区画
  const inRing = (lng, lat, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c; } return c; };
  const inArea = (a, lng, lat) => a.polys.some(poly => inRing(lng, lat, poly[0]) && !poly.slice(1).some(h => inRing(lng, lat, h)));
  // 区画の中に格子状の点を打っておく（円に入る割合を数えるため。最初に使うときに1回だけ作る）
  function samplesOf(a) {
    if (a._samples) return a._samples;
    let w = 180, s = 90, e = -180, n = -90;
    for (const poly of a.polys) for (const [lng, lat] of poly[0]) { if (lng < w) w = lng; if (lng > e) e = lng; if (lat < s) s = lat; if (lat > n) n = lat; }
    let pts = [];
    for (const k of [14, 30]) {
      pts = [];
      for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const lng = w + (e - w) * (i + 0.5) / k, lat = s + (n - s) * (j + 0.5) / k; if (inArea(a, lng, lat)) pts.push([lng, lat]); }
      if (pts.length >= 12) break;
    }
    if (!pts.length) pts = [a.label];
    return (a._samples = pts);
  }
  const distM = (lat1, lng1, lat2, lng2) => { const kx = 111320 * Math.cos((lat1 + lat2) / 2 * Math.PI / 180); return Math.hypot((lng2 - lng1) * kx, (lat2 - lat1) * 110574); };
  function updateCircle() {
    if (!circle) return;
    const r = +$('radius').value;
    circleHits = AREA.areas.filter(a => {
      if (!a.polys.length) return false;
      const pts = samplesOf(a);
      return pts.filter(([lng, lat]) => distM(circle.lat, circle.lng, lat, lng) <= r).length / pts.length >= CIRCLE_SHARE;
    });
    const hitKeys = new Set(circleHits.map(a => a.key));
    AREA.areas.forEach(a => zones[a.key] && zones[a.key].setPreview(hitKeys.has(a.key)));
    const total = circleHits.reduce((s, a) => s + a.copies, 0);
    const fresh = circleHits.filter(a => !selected.has(a.key));
    const freshCopies = fresh.reduce((s, a) => s + a.copies, 0);
    const info = $('circleInfo');
    info.hidden = false;
    info.textContent = circleHits.length
      ? `円の中：${circleHits.length}区画・約${fmt(total)}部` + (fresh.length < circleHits.length ? `（うち未選択 ${fresh.length}区画・${fmt(freshCopies)}部）` : '')
      : '円の中に入る区画がありません。ピンを動かすか、半径を大きくしてください。';
    $('circleAdd').disabled = !fresh.length;
    $('circleAdd').textContent = fresh.length ? `この円の${fresh.length}区画を追加` : '追加する区画はありません';
  }
  function showCircle(lat, lng) {
    if (isMags()) return;
    circle = { lat, lng };
    map.showCircle(lat, lng, +$('radius').value, ([la, ln]) => { circle = { lat: la, lng: ln }; updateCircle(); });
    ['circleAdd', 'circleClear', 'circleCopies', 'circleOmakase'].forEach(id => { $(id).hidden = false; });
    $('circleShow').textContent = 'ピンを地図の中心に移動';
    updateCircle();
  }
  function hideCircle() {
    circle = null; circleHits = [];
    if (map) map.hideCircle();
    if (AREA) AREA.areas.forEach(a => zones[a.key] && zones[a.key].setPreview(false));
    ['circleAdd', 'circleClear', 'circleInfo', 'circleCopies', 'circleOmakase', 'circleMsg'].forEach(id => { $(id).hidden = true; });
    $('circleShow').textContent = '地図の中心にピンを置く';
  }
  function addCircle() {
    circleHits.forEach(a => selected.add(a.key));
    repaintAll();
    update();
  }

  // ---- 住所 → 緯度経度（国土地理院の住所検索）。配布エリアの近くの結果を優先 ----
  async function geocode(q) {
    // つながらないときは少し待って、もう1回だけ
    let all;
    for (let t = 0; ; t++) {
      try { const res = await fetch('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + encodeURIComponent(q)); all = await res.json(); break; }
      catch (err) { if (t >= 1) throw err; await new Promise(r => setTimeout(r, 800)); }
    }
    const [w, s, e, n] = areaBounds();
    const near = x => { const [lng, lat] = x.geometry.coordinates; return lng > w - 0.01 && lng < e + 0.01 && lat > s - 0.01 && lat < n + 0.01; };
    const titles = AREA.title.split('・');
    const hit = AREA.other
      ? all.find(x => titles.some(t => x.properties.title.includes(t))) || all.find(near) || all[0]
      : all.find(near) || all.find(x => /愛知県/.test(x.properties.title));
    if (!hit) return null;
    const [lng, lat] = hit.geometry.coordinates;
    return { lat, lng, title: hit.properties.title };
  }

  // ---- おまかせ選択: 住所から近い区画を順に足し、指定の部数に届いたら、いちばん遠い区画で超えた分を減らす ----
  // 近さ = 住所から区画のふちまでの距離（住所が区画の中なら 0）。同じなら区画の番号の位置に近いほう
  function distToArea(a, lat, lng) {
    if (inArea(a, lng, lat)) return 0;
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110574;
    let best = Infinity;
    for (const poly of a.polys) for (const ring of poly) for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1][0] - lng) * kx, ay = (ring[i - 1][1] - lat) * ky, bx = (ring[i][0] - lng) * kx, by = (ring[i][1] - lat) * ky;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }
  async function omakase() {
    if (isMags() || !AREA.areas.length) return;
    const startArea = AREA;
    const msg = $('omMsg'); msg.hidden = false;
    const q = $('omAddr').value.trim();
    const target = +$('omCopies').value.replace(/[^0-9]/g, '');
    if (!q) { msg.textContent = '住所を入れてください。'; return; }
    if (!target) { msg.textContent = '部数を入れてください。'; return; }
    msg.textContent = '住所を探しています…';
    let pt;
    try { pt = await geocode(q); } catch (e) { msg.textContent = '住所の検索ができませんでした。時間をおいて試してください。'; return; }
    if (AREA !== startArea) return;
    if (!pt) { msg.textContent = `「${q}」が見つかりませんでした。町名や番地を見直してください。`; return; }
    hideCircle();
    const r = pickNearest(pt.lat, pt.lng, target);
    map.showHome(pt.lat, pt.lng, pt.title);
    map.fitZones(r.picked.map(x => zones[x.a.key]).filter(Boolean), [pt.lat, pt.lng]);
    let t = `「${pt.title}」から近い順に` + r.text;
    if (r.nearest > 1500) t += `※この住所は${AREA.title}の区画から約${km(r.nearest)}離れています。エリアの選び間違いがないか確認してください。`;
    msg.textContent = t;
  }
  const km = d => (d / 1000).toFixed(1) + 'km';
  // 基準点から近い区画を順に足し、target 部を超えたら、いちばん遠い区画で超えた分を減らす（前の選択と調整は消す）
  function pickNearest(lat, lng, target) {
    const cand = AREA.areas.filter(a => a.polys.length)
      .map(a => ({ a, d: distToArea(a, lat, lng), c: distM(lat, lng, a.label[1], a.label[0]) }))
      .sort((p, r) => p.d - r.d || p.c - r.c);
    selected.clear(); X.clear();
    const picked = []; let sum = 0;
    for (const x of cand) { if (sum >= target) break; picked.push(x); sum += x.a.copies; }
    picked.forEach(x => selected.add(x.a.key));
    const far = picked[picked.length - 1];
    const over = sum - target;
    if (sum >= target && over > 0) X.set(far.a.key, over);
    repaintAll(); update();
    const farName = tableLabel(far.a);
    let text = ` ${picked.length}区画を選びました${far.d > 0 ? `（いちばん遠い区画まで約${km(far.d)}）` : `（基準の位置がある区画だけ）`}。`;
    if (sum < target) text += `${AREA.title}をぜんぶ選んでも ${fmt(sum)}部で、${fmt(target)}部に届きません。`;
    else if (over > 0) text += `いちばん遠い ${farName} で ${fmt(over)}部減らして、合計 ${fmt(target)}部にしました。`;
    else text += `ちょうど ${fmt(target)}部です。`;
    return { picked, text, nearest: cand[0] ? cand[0].d : 0 };
  }
  // 円で選ぶ: ピンの位置から、指定の部数でおまかせ（円の半径は目安。部数に合わせて円の外の区画も足し、多ければ減らす）
  function circleOmakase() {
    const msg = $('circleMsg'); msg.hidden = false;
    const target = +$('circleCopies').value.replace(/[^0-9]/g, '');
    if (!circle) { msg.textContent = '先に「地図の中心にピンを置く」でピンを置いてください。'; return; }
    if (!target) { msg.textContent = '部数を入れてください。'; return; }
    const r = pickNearest(circle.lat, circle.lng, target);
    updateCircle();
    msg.textContent = 'ピンから近い順に' + r.text;
  }

  // ---- 住所で地図を移動（国土地理院の住所検索） ----
  async function searchAddress(q) {
    const startArea = AREA;
    const msg = $('addrMsg');
    q = q.trim();
    if (!q) return;
    msg.hidden = false; msg.textContent = '検索しています…';
    try {
      const pt = await geocode(q); // 配布エリアの近くの結果を優先・つながらなければ1回やり直す
      if (AREA !== startArea) { msg.hidden = true; return; }
      if (!pt) { msg.textContent = `「${q}」が配布エリアの近くに見つかりませんでした。`; return; }
      map.panTo(pt.lat, pt.lng, 16);
      if (circle) showCircle(pt.lat, pt.lng);
      msg.textContent = `「${pt.title}」に移動しました。`;
      setTimeout(() => { msg.hidden = true; }, 3000);
    } catch (e) {
      msg.textContent = '住所の検索ができませんでした。時間をおいて試してください。';
    }
  }

  function areaBounds() {
    let w = 180, s = 90, e = -180, n = -90;
    for (const a of AREA.areas) for (const poly of a.polys) for (const [lng, lat] of poly[0]) { if (lng < w) w = lng; if (lng > e) e = lng; if (lat < s) s = lat; if (lat > n) n = lat; }
    if (w > e && AREA.id === 'other-nagoya') return [136.78, 35.02, 137.06, 35.27];
    return [w, s, e, n];
  }

  // ---- 一覧 ----
  function buildBulk() {
    const box = $('bulk');
    box.innerHTML = '';
    for (const g of AREA.groups) {
      const b = document.createElement('button');
      // 押すたびに「すべて選択」⇔「すべて解除」（その地域の区画がぜんぶ選ばれていたら解除）
      b.type = 'button'; b.dataset.group = g.id; b.textContent = `${g.title}をすべて選択`;
      b.addEventListener('click', () => {
        const list = AREA.areas.filter(a => a.group === g.id);
        const allOn = list.every(a => selected.has(a.key));
        list.forEach(a => { if (allOn) selected.delete(a.key); else selected.add(a.key); });
        repaintAll(); update();
      });
      box.appendChild(b);
    }
    const c = document.createElement('button');
    c.type = 'button'; c.className = 'danger'; c.textContent = 'すべて解除';
    c.addEventListener('click', () => { selected.clear(); X.clear(); repaintAll(); update(); });
    box.appendChild(c);
  }
  // 区画一覧: 画面の横幅に合わせて列の数を決め、区ごとの表を列に分けて並べる（下までスクロールしなくて済むように）
  const COL_MIN = 240; // 1列の最小の幅(px)。地名が長いエリアは、いちばん長い地名が1行に収まる幅まで広げる
  const measure = document.createElement('canvas').getContext('2d');
  function colMin() {
    const td = document.querySelector('#tables td:nth-child(3)');
    measure.font = td ? getComputedStyle(td).font : '14px sans-serif';
    const longest = Math.max(0, ...AREA.areas.map(a => measure.measureText(a.name + (a.noMap ? '　地図なし' : '')).width));
    if (AREA.courses) return 380; // 町名が長いので折り返す
    return Math.max(COL_MIN, Math.ceil(longest) + 28 + 44 + 72 + 30); // チェック・番号・部数の列と余白
  }
  function buildTables() {
    const box = $('tables');
    box.innerHTML = '';
    rows = {};
    box.classList.remove('three');
    const width = box.clientWidth || box.parentElement.clientWidth || 800;
    const nCol = isMags() ? 1 : Math.max(1, Math.floor((width + 16) / (colMin() + 16)));
    // 1列あたりの行数（見出しの分も1行と数える）。小さい区はまとめず、そのまま1列に入れる
    const nRows = AREA.areas.length + AREA.groups.length;
    const perCol = nCol === 1 ? Infinity : Math.max(8, Math.ceil(nRows / nCol));
    box.style.gridTemplateColumns = isMags() ? 'minmax(0, 1fr)' : nCol === 1 ? '' : `repeat(${nCol}, minmax(0, 1fr))`;
    for (const grp of AREA.groups) {
      const list = AREA.areas.filter(a => a.group === grp.id);
      const total = list.reduce((s2, a) => s2 + a.copies, 0);
      for (let i = 0; i < list.length; i += perCol) {
        const part = list.slice(i, i + perCol);
        const wrap = document.createElement('div');
        wrap.className = isMags() ? 'ward ward-kita mag-list' : 'ward ward-' + grp.tone + (AREA.courses ? ' course-list' : '');
        wrap.innerHTML = i === 0
          ? `<h3>${grp.title}<span>${list.length}${word()}・計${fmt(total)}部</span><em class="ward-sel" data-ward-sel="${grp.id}"></em></h3>`
          : `<h3>${grp.title}<span>（続き）</span></h3>`;
        const table = document.createElement('table');
        table.innerHTML = '<thead><tr><th class="c-chk"></th><th class="c-no">番号</th><th>配布エリア</th><th class="c-num">可能部数</th></tr></thead>';
        if (isMags()) table.innerHTML = '<thead><tr><th class="c-chk"></th><th class="c-no">番号</th><th>情報誌名</th><th>配布エリア</th><th class="c-num">部数</th></tr></thead>';
        const tb = document.createElement('tbody');
        for (const a of part) {
          const tr = document.createElement('tr');
          const details = isMags()
            ? `<small>${[a.note, a.partial].filter(Boolean).join('／')}</small></td><td>${a.cities.join('・')}`
            : a.noMap ? '<span class="no-map">地図なし</span>' : '';
          tr.innerHTML = `<td class="c-chk"><input type="checkbox"></td>` +
            `<td class="c-no"></td><td>${details}</td><td class="c-num">${fmt(a.copies)}</td>`;
          tr.cells[1].textContent=a.code;
          tr.cells[2].prepend(a.name);
          tr.querySelector('input').setAttribute('aria-label',labelOf(a)+' '+a.name);
          tr.addEventListener('click', e => { if (e.target.tagName !== 'INPUT') toggle(a.key); });
          tr.querySelector('input').addEventListener('change', () => toggle(a.key));
          tb.appendChild(tr);
          rows[a.key] = tr;
        }
        table.appendChild(tb);
        wrap.appendChild(table);
        box.appendChild(wrap);
      }
    }
  }
  // 画面の幅が変わったら列を組み直す
  let colTimer = null, lastCols = 0;
  function relayoutTables() {
    clearTimeout(colTimer);
    colTimer = setTimeout(() => {
      const w = $('tables').clientWidth;
      const n = Math.max(1, Math.floor((w + 16) / (COL_MIN + 16)));
      if (n === lastCols) return;
      lastCols = n;
      buildTables(); repaintAll(); update();
    }, 150);
  }


  // ---- 選択と計算 ----
  function toggle(key) {
    if (selected.has(key)) selected.delete(key); else selected.add(key);
    paint(key);
    update();
  }
  function paint(key) {
    const on = selected.has(key);
    if (zones[key]) zones[key].setSelected(on);
    if (rows[key]) { rows[key].classList.toggle('selected', on); rows[key].querySelector('input').checked = on; }
  }
  function repaintAll() { AREA.areas.forEach(a => paint(a.key)); }

  let unitOverride = null; // 手動のサイズ単価（null なら自動）
  function calc() {
    const list = AREA.areas.filter(a => selected.has(a.key));
    const rawTotal = list.reduce((s, a) => s + a.copies, 0);
    if (isMags()) return { rawTotal, ...Other.calc(AREA, list, $('size').value) };
    const adj = X.resolve(list);          // 部数の調整（1区画から減らす）
    if (AREA.courses) return { rawTotal, ...Other.calcCourses(AREA, list, $('size').value, adj) };
    const total = rawTotal - adj.amount;  // 単価の段階も調整後の部数で決まる
    const size = $('size').value, fold = $('fold').value === '1', ins = $('insert').value === '1';
    return { list, rawTotal, adj, total, size, fold, ins, ...calcFee(total, size, fold, ins, unitOverride) };
  }
  // サイズ単価の欄: 自動の値を出しておき、書き換えたら手動の単価にする（自動と同じ値・空なら自動に戻る）
  function readUnitInput() {
    const v = parseFloat(String($('unitSize').value).replace(/[^0-9.]/g, ''));
    unitOverride = Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
    update();
  }
  function showUnit(r) {
    const inp = $('unitSize');
    if (document.activeElement !== inp) inp.value = fmtUnit(r.unitSize);
    inp.classList.toggle('manual', !!r.manual);
    $('unitBadge').hidden = !r.manual; $('unitAuto').hidden = !r.manual;
    $('unitNote').hidden = !r.manual;
    if (r.manual) $('unitNote').textContent = `サイズ単価は手動の ${fmtUnit(r.unitSize)}円で計算しています（合計部数からの自動は ${fmtUnit(r.autoSize)}円）。`;
    if (!r.manual) unitOverride = null;
  }

  // 地域ごとのボタンの文字: ぜんぶ選ばれていれば「すべて解除」
  function refreshBulk() {
    document.querySelectorAll('#bulk button[data-group]').forEach(b => {
      const g = AREA.groups.find(x => x.id === b.dataset.group); if (!g) return;
      const allOn = AREA.areas.filter(a => a.group === g.id).every(a => selected.has(a.key));
      b.textContent = `${g.title}をすべて${allOn ? '解除' : '選択'}`; b.classList.toggle('bulk-on', allOn);
    });
  }
  // A4は折加工の料金が0円なので、折加工は「不要」に固定して選べないようにする（欄は表示したまま）
  function syncFold() {
    if (AREA.other) { $('fold').disabled = true; $('fold').title = AREA.fold; return; }
    const a4 = $('size').value === 'A4', f = $('fold');
    if (a4) f.value = '0';
    f.disabled = a4;
    f.title = a4 ? 'A4は折加工なし（B4・A3・B3・A2で選べます）' : '';
  }
  const yen = fee => fee == null ? '要確認' : fmt(fee) + '円';
  function renderMags(items) {
    const box = $('magRows');
    // 入力中に他の欄へ移れるよう、選択が変わったときだけ行を作り直す。
    const keys = items.map(x => x.a.url).join(',');
    if (box.dataset.keys !== keys) {
      box.dataset.keys = keys;
      box.innerHTML = items.map(({ a }) => `<tr>
        <td>${a.name}<small class="mag-state"></small><small class="warning"></small></td>
        <td>${AREA.courses ? '' : a.adjustable ? `<input type="text" inputmode="numeric" data-field="qty" aria-label="${a.name} 配布部数" title="1〜${fmt(a.copies)}部">` : fmt(a.copies) + '<small>全数配布のみ</small>'}</td>
        <td><input type="text" inputmode="decimal" data-field="up" aria-label="${a.name} 単価" placeholder="未設定">
          <small hidden>手動<button type="button" class="unit-auto">自動に戻す</button></small></td>
        <td></td></tr>`).join('');
      items.forEach(({ a }, i) => {
        const row = box.rows[i];
        row.querySelectorAll('input').forEach(input => {
          input.oninput = () => { Other.setValue(a, input.dataset.field, input.value.trim()); update(); };
          input.onblur = () => { input.value = input.defaultValue; };
          input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
        });
        row.querySelector('button').onclick = () => { a.up = null; update(); };
      });
    }
    items.forEach(({ a, qty, unit, subtotal, warning, state }, i) => {
      const row = box.rows[i];
      if (state) { row.cells[1].textContent = fmt(qty); row.querySelector('.mag-state').textContent = state; }
      row.querySelectorAll('input').forEach(input => {
        input.defaultValue = input.dataset.field === 'qty' ? qty : unit ?? '';
        if (document.activeElement !== input) input.value = input.defaultValue;
      });
      row.cells[2].querySelector('small').hidden = a.up == null;
      row.cells[3].textContent = yen(subtotal);
      row.querySelector('.warning').textContent = [warning, unit == null && (Other.hasRates ? 'このサイズは対象外（要確認）' : '単価未設定（要確認）')].filter(Boolean).join('／');
    });
  }

  function update() {
    syncFold();
    refreshBulk();
    const r = calc();
    $('totalCopies').textContent = fmt(r.total);
    if (!isMags()) X.render(r.list, r.adj);
    $('adjNote').hidden = !r.adj.amount;
    if (r.adj.amount) $('adjNote').textContent = `選択の合計 ${fmt(r.rawTotal)}部 − 調整 ${fmt(r.adj.amount)}部（${tableLabel(r.adj.area)}：${fmt(r.adj.area.copies)}→${fmt(r.adj.area.copies - r.adj.amount)}部）`;
    $('selCount').textContent = r.list.length;
    const groupTotals = AREA.groups.map(g => {
      const l = r.list.filter(a => a.group === g.id);
      return { g, n: l.length, copies: isMags() ? r.total : l.reduce((s, a) => s + a.copies, 0) };
    });
    $('wardSub').textContent = groupTotals.filter(w => w.n).map(w => `${w.g.title} ${fmt(w.copies)}部`).join('／');
    document.querySelectorAll('[data-ward-sel]').forEach(el => {
      const w = groupTotals.find(x => x.g.id === el.dataset.wardSel);
      el.textContent = w && w.n ? `選択 ${w.n}${word()}・${fmt(w.copies)}部` : '';
    });
    if (AREA.other) {
      $('unitNote').hidden = true;
      renderMags(r.items);
    } else {
      showUnit(r);
      $('unitFold').textContent = r.unitFold; $('foldLine').hidden = !r.fold;
      $('unitInsert').textContent = r.unitIns; $('insertLine').hidden = !r.ins;
      $('unitTotal').textContent = fmtUnit(r.unit);
    }
    $('feeYen').hidden = $('stickyYen').hidden = r.fee == null;
    $('fee').textContent = r.fee == null ? '要確認' : fmt(r.fee);
    $('stickyCopies').textContent = fmt(r.total);
    $('stickyFee').textContent = $('fee').textContent;
    writeHash(r);
    updateCircle();
  }

  // ---- URL に選択を残す（配布マップ版と同じ書き方） ----
  // コースは、誌の全コースを選んでいれば誌の記号1つ（n1 など）で書く
  function selUrls() {
    const list = AREA.areas.filter(a => selected.has(a.key));
    if (!AREA.courses) return list.map(a => a.url);
    return AREA.groups.flatMap(g => { const l = list.filter(a => a.group === g.id); return l.length && l.length === g.count ? [g.url] : l.map(a => a.url); });
  }
  function writeHash(r) {
    if (pendingHash && AREA.courses) return; // 読み込みが終わるまで、開いた共有URLを残す
    const p = new URLSearchParams();
    p.set('area', AREA.id); // エリアの並びを変えても開けるように、いつも書く
    const sel = selUrls().join(',');
    if (sel) p.set('sel', sel);
    if (r.size !== 'A4') p.set('size', r.size);
    if (r.fold) p.set('fold', '1');
    if (r.ins) p.set('ins', '1');
    if (r.manual) p.set('unit', String(r.unitSize));
    if (AREA.other) {
      for (const field of ['qty', 'up']) {
        const pairs = r.items.filter(({ a }) => a[field] != null).map(({ a }) => a.url + ':' + a[field]);
        if (pairs.length) p.set(field, pairs.join(','));
      }
    }
    if (!isMags()) X.writeHash(p, r.adj);
    const h = AREA.other ? decodeURIComponent(p.toString()) : p.toString();
    history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
  }
  function readHash(hash = location.hash) {
    const p = new URLSearchParams(hash.slice(1));
    { const u = parseFloat(p.get('unit')); unitOverride = Number.isFinite(u) && u >= 0 ? u : null; }
    // area が無いのは、西区・北区が先頭だったころのURL（2026-10-23 まで）
    const area = AREAS.find(a => a.id === (p.get('area') || (p.get('sel') ? 'seihoku' : ''))) || AREAS[0];
    const byUrl = Object.fromEntries(area.areas.map(a => [a.url, a.key]));
    const set = selectedBy[area.id] = new Set();
    for (const t of (p.get('sel') || '').split(',')) {
      if (Object.hasOwn(byUrl, t)) set.add(byUrl[t]);
      else if (area.courses) area.areas.filter(a => a.group === t).forEach(a => set.add(a.key)); // 誌まるごと
    }
    if (area.other) {
      unitOverride = null;
      if (area.courses) {
        if (!area.areas.length) pendingHash = hash;
        for (const entry of (p.get('up') || '').split(',')) {
          const parts = entry.split(':'), g = area.groups.find(x => x.id === parts[0]);
          if (parts.length === 2 && g) Other.setValue(g, 'up', parts[1]);
        }
        X.readHash(p, area);
      } else
      for (const field of ['qty', 'up']) {
        for (const entry of (p.get(field) || '').split(',')) {
          const parts = entry.split(':');
          const a = area.areas.find(x => x.url === parts[0]);
          if (parts.length === 2 && a && set.has(a.key)) Other.setValue(a, field, parts[1]);
        }
      }
      if (Other.supports(area, p.get('size')) && /^(B5|A4|B4|A3|B3)$/.test(p.get('size'))) $('size').value = p.get('size');
      return area.id;
    }
    if (Object.hasOwn(SIZE_PRICE, p.get('size'))) $('size').value = p.get('size');
    if (p.get('fold') === '1') $('fold').value = '1';
    if (p.get('ins') === '1') $('insert').value = '1';
    X.readHash(p, area);
    return area.id;
  }

  // ---- 保存用のスナップショット（order.js に渡す） ----
  function snapshot() {
    const r = calc();
    return {
      ...(AREA.other ? { magDetails: r.items.map(({ a, qty, unit }) => ({ url: a.url, qty, unit, manual: a.up != null })), count: r.list.length, word: word() } : {}),
      savedAt: Date.now(), areaId: AREA.id, areaTitle: AREA.title, url: location.href,
      sel: selUrls(), size: r.size, fold: r.fold, ins: r.ins, unitSize: r.unitSize, manual: !!r.manual,
      adj: r.adj.amount ? { url: r.adj.area.url, amount: r.adj.amount, copies: r.adj.area.copies, label: tableLabel(r.adj.area) } : null,
      rawTotal: r.rawTotal, total: r.total, fee: r.fee, text: summaryText()
    };
  }

  // ---- コピー ----
  function summaryText() {
    const r = calc();
    if (!r.list.length) return '';
    const lines = [`【同時配布】${AREA.title} 選択エリア`];
    if (AREA.other) {
      for (const { a, qty, unit, subtotal, warning, list } of r.items) {
        const amount = unit == null ? '要確認' : `${unit}円＝${yen(subtotal)}`;
        if (AREA.courses) {
          const all = list.length === a.count;
          lines.push(`${a.name}：${all ? `全${a.count}コース（` : `${list.map(displayCode).join('・')}（${list.length}コース・`}${fmt(qty)}部） × ${amount}${a.up != null ? '（手動）' : ''}`);
          continue;
        }
        lines.push(`${a.name}（${a.cities.join('・')}）：${fmt(qty)}部 × ${amount}${a.up != null ? '（手動）' : ''}`);
        if (a.partial) lines.push('※' + a.partial);
        if (warning) lines.push('※' + warning);
      }
      if (r.adj.amount) lines.push(`※${displayCode(r.adj.area)}は${fmt(r.adj.amount)}部減らして配布（${fmt(r.adj.area.copies)}→${fmt(r.adj.area.copies - r.adj.amount)}部）`);
      lines.push(`合計：${fmt(r.total)}部　チラシ${r.size}`, `配布料金：${yen(r.fee)}（税別）`);
      return lines.join('\n');
    }
    for (const g of AREA.groups) {
      const l = r.list.filter(a => a.group === g.id);
      if (!l.length) continue;
      lines.push(`${g.title}：${l.map(displayCode).join('・')}（${l.length}区画・${fmt(l.reduce((s, a) => s + a.copies, 0))}部）`);
    }
    if (r.adj.amount) lines.push(`調整：${labelOf(r.adj.area)} −${fmt(r.adj.amount)}部（${fmt(r.adj.area.copies)}→${fmt(r.adj.area.copies - r.adj.amount)}部）`);
    lines.push(`合計：${fmt(r.total)}部${r.adj.amount ? `（選択の合計 ${fmt(r.rawTotal)}部から調整）` : ''}`);
    const opts = [r.fold ? `折加工+${r.unitFold}円` : '', r.ins ? `挟み込み+${r.unitIns}円` : ''].filter(Boolean).join('・');
    lines.push(`チラシ${r.size}　単価${fmtUnit(r.unitSize)}円${r.manual ? '（手動）' : ''}${opts ? '（' + opts + '）' : ''}＝1部${fmtUnit(r.unit)}円`);
    lines.push(`配布料金：${fmt(r.fee)}円（税別）`);
    return lines.join('\n');
  }
  function flash(msg) {
    const box = $('copied');
    box.textContent = msg; box.hidden = false;
    clearTimeout(flash.t); flash.t = setTimeout(() => { box.hidden = true; }, 2500);
  }
  async function copyText(text, msg) {
    try { await navigator.clipboard.writeText(text); flash(msg); }
    catch (e) { flash('コピーできませんでした。お手数ですが手動で選択してください。'); }
  }

  // ---- 初期化 ----
  function init() {
    if (!AREAS.length) return;
    X = window.HaifuExtras.create({ labelOf: tableLabel, onChange: update });
    buildAreaTabs();
    $('areaTabs').hidden = AREAS.length < 2;
    setArea(readHash());
    update();
    ['size', 'fold', 'insert'].forEach(id => $(id).addEventListener('change', update));
    $('unitSize').addEventListener('change', readUnitInput);
    $('unitSize').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
    $('unitAuto').addEventListener('click', () => { unitOverride = null; update(); });
    X.bind(() => calc().rawTotal);
    $('showLabels').addEventListener('change', e => map.setLabels(e.target.checked));
    $('circleShow').addEventListener('click', () => { const [lat, lng] = map.center(); showCircle(lat, lng); });
    $('radius').addEventListener('change', () => { if (circle) { map.setRadius(+$('radius').value); updateCircle(); } else { const [lat, lng] = map.center(); showCircle(lat, lng); } });
    $('circleAdd').addEventListener('click', addCircle);
    $('circleClear').addEventListener('click', hideCircle);
    $('circleOmakase').addEventListener('click', circleOmakase);
    // リセット: 選んだ区画・部数の調整・円とピン・住所の目印・おまかせの案内を消し、チラシサイズは A4、折加工・挟み込みは「不要」に戻す
    $('resetAll').addEventListener('click', () => {
      if (isMags()) AREA.areas.forEach(a => { a.qty = a.up = null; });
      if (AREA.courses) { AREA.groups.forEach(g => { g.up = null; }); pendingHash = ''; }
      selected.clear(); X.clear(); hideCircle(); map.hideHome();
      $('size').value = 'A4'; $('fold').value = '0'; $('insert').value = '0'; unitOverride = null;
      ['omMsg', 'circleMsg'].forEach(id => { $(id).hidden = true; });
      repaintAll(); update();
    });
    $('circleCopies').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); circleOmakase(); } });
    $('circleCopies').addEventListener('blur', e => { const v = +e.target.value.replace(/[^0-9]/g, ''); e.target.value = v ? fmt(v) : ''; });
    $('addrForm').addEventListener('submit', e => { e.preventDefault(); searchAddress($('addrInput').value); });
    $('omForm').addEventListener('submit', e => { e.preventDefault(); omakase(); });
    // 右の欄は、ページのどこにいても下の端まで画面に収まる高さにする（パソコンの画面だけ。中は右の欄だけで上下に動く）
    const side = document.querySelector('.side');
    const fitSide = () => { side.style.maxHeight = ''; }; // 2列それぞれでスクロールするので高さはCSSで決まる
    addEventListener('scroll', fitSide, { passive: true }); addEventListener('resize', fitSide); fitSide();
    $('omCopies').addEventListener('blur', e => { const v = +e.target.value.replace(/[^0-9]/g, ''); e.target.value = v ? fmt(v) : ''; });
    $('copyBtn').addEventListener('click', () => {
      const t = summaryText();
      if (!t) { flash((isMags() ? '情報誌' : word()) + 'がまだ選ばれていません。'); return; }
      copyText(t, '選択内容をコピーしました。メールやLINEに貼り付けられます。下の「保存した選択」にも残しました。');
      window.HaifuOrder.save(snapshot());
    });
    $('shareBtn').addEventListener('click', () => copyText(location.href, 'このページのURLをコピーしました。開くと同じ選択状態になります。'));
    window.addEventListener('resize', () => { if (map) map.resize(); relayoutTables(); });
    // 保存した選択を開くとき: URLの選択状態で読み直す
    window.HaifuOrder.init({ restore: url => { const h = url.split('#')[1] || ''; location.hash = h; location.reload(); } });
  }

  const Copies = window.HaifuCopies;
  const stamp = document.querySelector('.update-date');
  const originalStamp = stamp.textContent;
  function showSource() {
    $('source').textContent = AREA.source;
    stamp.textContent = Copies.labels(AREA)?.heading || originalStamp;
  }
  function redraw() {
    const before = AREA.version;
    for (const area of AREAS) {
      const previous=area.areas.filter(a=>a.extra);
      Copies.apply(area);
      for (const a of previous) if (!area.areas.some(b=>b.key===a.key)) {
        selectedBy[area.id]?.delete(a.key);
        X.remove(area.id,a.key);
      }
    }
    refreshDates();
    showSource();
    if (before === AREA.version) return;
    hideTip();
    $('magRows').removeAttribute('data-keys');
    buildTables();
    repaintAll();
    update();
  }
  async function ensureCourses(sheet) {
    if (!sheet.courses || sheet.areas.length) return;
    loadCourses(sheet);
    while (geoState.nagoya==='loading') await new Promise(resolve=>setTimeout(resolve,100));
    if (!sheet.areas.length) throw Error('コースを読み込めません。ページを開き直してください');
  }
  async function start() {
    // 追加区画・誌全体の共有は最新の構成が分かるまでハッシュを読み書きしない。
    const params=new URLSearchParams(location.hash.slice(1));
    const wait=Copies.enabled && (params.get('sel')||'').split(',').some(t=>
      /^x\d+$/.test(t) || (params.get('area')==='other-nagoya' && /^n\d+$/.test(t)));
    const ready=Copies.enabled ? Copies.refresh().catch(()=>{}) : Promise.resolve();
    if (wait) await ready;
    AREAS.forEach(Copies.apply);
    init();
    if (!Copies.enabled) return;
    if (!wait) ready.then(redraw);
    if (!window.HAIFU_AGENCY) window.HaifuUpdater(AREAS,()=>AREA,ensureCourses,redraw,ready);
  }
  start();
})();
