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
    if (!hasRates) return size !== 'A2' && !(area.id === 'other-nagoya' && size === 'B3');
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
    const allFull = list.length === 4 && list.every(a => !a.qty);
    const items = list.map(a => {
      const qty = a.qty ?? a.copies;
      const unit = a.up ?? auto(area, a, size, !!a.qty, allFull);
      const min = rates?.star?.min ?? 5000;
      const warning = a.star && a.qty && qty < min ? window.HaifuPrice.fmt(min) + '部以上から' : '';
      const subtotal = unit == null ? null : roundFee(qty, unit);
      return { a, qty, unit, subtotal, warning };
    });
    const total = items.reduce((s, x) => s + x.qty, 0);
    const fee = items.some(x => x.subtotal == null) ? null : items.reduce((s, x) => s + x.subtotal, 0);
    return { list, items, size, total, fee, adj: { amount: 0 }, fold: false, ins: false };
  }

  window.HaifuOtherPrice = { calc, supports, setValue, hasRates };
})();
