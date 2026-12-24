// 併配料金。単価のない誌を含む合計は null（要確認）。
(function () {
  'use strict';
  const rates = window.HAIFU_OTHER_PRICE;
  const hasRates = !!(rates?.nagoya || Object.keys(rates?.mags || {}).length);

  function auto(area, a, size, reduced, allFull) {
    let price;
    if (area.id === 'other-nagoya') {
      if (!['B5', 'A4', 'B4', 'A3'].includes(size)) return null;
      price = rates?.nagoya?.[allFull ? 'allFull' : reduced ? 'segment' : 'full'];
    } else {
      price = rates?.mags?.[a.url]?.[size];
      if (Number.isFinite(price) && a.star && reduced) price += rates.star?.plus ?? 2;
    }
    return Number.isFinite(price) ? price + window.HaifuPrice.AGENCY_PLUS : null;
  }

  function supports(area, size) {
    if (area.courses && hasRates) return auto(area, null, size, false, false) != null;
    if (!hasRates) return size !== 'A2' && !(area.courses && size === 'B3');
    return area.areas.some(a => auto(area, a, size, false, false) != null);
  }

  // 入力欄と共有URLで同じ制約を使う。既定値は保存しない。
  function setValue(a, field, value) {
    const n = Number(value);
    if (field === 'qty') {
      a.qty = a.adjustable && /^\d+$/.test(value) && n > 0 && n < a.copies ? n : null;
    } else {
      a.up = /^\d+(?:\.\d+)?$/.test(value) && Number.isSafeInteger(Math.round(n * a.copies)) ? n : null;
    }
  }

  // 例：50部 × 1.15円 が浮動小数点の誤差で57円にならないよう、整数にして掛ける。
  function roundFee(qty, unit) {
    const [whole, fraction = ''] = String(unit).split('.');
    if (String(unit).includes('e')) return Math.round(qty * unit);
    return Math.round(qty * Number(whole + fraction) / (10 ** fraction.length));
  }

  function calc(area, list, size) {
    const items = list.map(a => {
      const qty = a.qty ?? a.copies;
      const unit = a.up ?? auto(area, a, size, !!a.qty, false);
      const min = rates?.star?.min ?? 5000;
      const warning = a.star && a.qty && qty < min ? window.HaifuPrice.fmt(min) + '部以上から' : '';
      const subtotal = unit == null ? null : roundFee(qty, unit);
      return { a, qty, unit, subtotal, warning };
    });
    const total = items.reduce((s, x) => s + x.qty, 0);
    const fee = items.some(x => x.subtotal == null) ? null : items.reduce((s, x) => s + x.subtotal, 0);
    return { list, items, size, total, fee, adj: { amount: 0 }, fold: false, ins: false };
  }

  // 名古屋市: 選んだコースを誌ごとに集計する。1コースでも欠けるか部数を減らしていればセグメント、4誌すべて全数なら最安の単価
  function calcCourses(area, list, size, adj) {
    const { fmt } = window.HaifuPrice;
    const items = area.groups.map(a => {
      const own = list.filter(c => c.group === a.id);
      const qty = own.reduce((s, c) => s + c.copies, 0) - (adj.amount && adj.area.group === a.id ? adj.amount : 0);
      return { a, list: own, qty, full: own.length > 0 && own.length === a.count && qty === a.copies, warning: '' };
    });
    const allFull = items.every(x => x.full);
    const used = items.filter(x => x.list.length);
    for (const x of used) {
      x.unit = x.a.up ?? auto(area, null, size, !x.full, allFull);
      x.subtotal = x.unit == null ? null : roundFee(x.qty, x.unit);
      x.state = x.full ? `全${fmt(x.a.count)}コース・${allFull ? '4誌とも全数' : '全数'}` : `${x.list.length}/${x.a.count}コース・セグメント`;
    }
    const total = used.reduce((s, x) => s + x.qty, 0);
    const fee = used.some(x => x.subtotal == null) ? null : used.reduce((s, x) => s + x.subtotal, 0);
    return { list, items: used, size, total, fee, adj, fold: false, ins: false };
  }

  window.HaifuOtherPrice = { calc, calcCourses, supports, setValue, hasRates };
})();
