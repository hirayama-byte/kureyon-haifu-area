window.HAIFU_COPIES_URL = 'https://script.google.com/macros/s/AKfycbyIqN4BVy_MLH8MzZKpMUqeBHcDDFtLtWxGffLxUrfh5azMgn9vImsXkZ9LFwVg95jg/exec';
window.HaifuCopies = (() => {
  const url = window.HAIFU_COPIES_URL;
  const key = 'haifu-copies-v1:'+url;
  const initial = new WeakMap();
  let data = {};
  if (url) {
    try { data = JSON.parse(localStorage.getItem(key)) || {}; } catch (_) {}
  }
  function apply(area) {
    if (!url) return;
    if (!initial.has(area)) initial.set(area,area.source);
    const entry = data[area.id];
    const source = initial.get(area);
    area.source = source;
    area.version = entry?.ver || 0;
    area.asOf = valid(entry?.date) ? entry.date : '';
    if (area.asOf) {
      const day = area.asOf.split('-').map(Number);
      area.source = !area.other ? source.replace(/\d{4}\.\d+\.\d+/,day.join('.')) :
        area.courses ? source.replace(/\d{4}年\d+月号/,day.join('/')+'更新') :
        /\d{4}\/\d+\/\d+更新/.test(source) ? source.replace(/\d{4}\/\d+\/\d+更新/,day.join('/')+'更新') :
        source+'・'+day.join('/')+'更新';
    }
    area.nextX = entry?.nextX || 1;
    if (area.courses && !area.areas.length) return;
    if (!area.other || area.courses) {
      area.areas = area.areas.filter(a=>!a.extra);
      for (const {url,code,name,group} of entry?.extras || []) {
        if (!/^x[1-9][0-9]{0,3}$/.test(url) || !area.groups.some(g=>g.id===group)) continue;
        area.areas.push({key:url,url,code,name,group,copies:0,polys:[],label:null,noMap:true,extra:true,
          ...(area.courses?{course:true}:{})});
      }
    }
    for (const a of area.areas) {
      if (!initial.has(a)) initial.set(a,a.copies);
      const n = entry?.copies?.[a.url];
      a.copies = Number.isInteger(n) && n>=0 && n<=500000 ? n : initial.get(a);
      if (a.qty && a.qty>=a.copies) a.qty=null;
    }
    if (area.courses && area.areas.length) for (const g of area.groups) {
      g.count=area.areas.filter(c=>c.group===g.id).length;
      g.copies = area.areas.reduce((s,c)=>s+(c.group===g.id?c.copies:0),0);
    }
  }
  function cache(next) {
    data = next;
    try { localStorage.setItem(key,JSON.stringify(data)); } catch (_) {}
  }
  async function request(body) {
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),body?30000:6000);
    let result;
    try {
      const response = await fetch(body?url:url+'?a=copies',{
        signal:controller.signal, cache:'no-store',
        ...(body?{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify(body)}:{})
      });
      result = await response.json();
    } catch (_) { throw Object.assign(Error('通信できません。再送前に履歴を確認してください'),{uncertain:true}); }
    finally { clearTimeout(timer); }
    if (!result?.ok) throw Error(result?.error || '処理できません');
    return result;
  }
  async function refresh() {
    if (!url) return;
    const {areas} = await request();
    if (!areas || typeof areas!=='object') throw Error('部数を取得できません');
    cache(areas);
    return areas;
  }
  let cid;
  function deviceId() {
    if (cid) return cid;
    const storageKey = 'haifu-copies-cid';
    try { cid = localStorage.getItem(storageKey); } catch (_) {}
    if (!/^[a-z0-9]{12,40}$/.test(cid || '')) {
      cid = Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
      try { localStorage.setItem(storageKey,cid); } catch (_) {}
    }
    return cid;
  }
  async function post(body) {
    const result = await request({...body,cid:deviceId()});
    if (result.copies) {
      const {ver,date,at,copies,extras,nextX} = result;
      cache({...data,[body.area]:{ver,date,at,copies,extras,nextX}});
    }
    return result;
  }
  // サイトに元から入っている部数と、その日付（最初の更新の前に戻すとき用）
  const original = area => ({
    date:dateOf(initial.get(area)||area.source),
    copies:Object.fromEntries(area.areas.filter(a=>!a.extra).map(a=>[a.url,initial.has(a)?initial.get(a):a.copies]))
  });
  // 出典の文から日付を読む（2026.6.30／2026/12/18／2026年12月号）
  function valid(s) {
    return typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
  }
  function sourceDate(source) {
    const dates=[...String(source).matchAll(/(\d{4})[./年-](\d{1,2})(?:[./月-](\d{1,2}))?(?![\d./-])日?(更新)?/g)];
    const m=dates.find(x=>x[4])||dates[0];
    if(!m) return {};
    const date=[m[1],m[2],m[3]||'1'].map(x=>x.padStart(2,'0')).join('-');
    return valid(date)?{date,monthly:!m[3]}:{};
  }
  const dateOf=source=>sourceDate(source).date||'';
  function labels(area,year=new Date(Date.now()+32400000).getUTCFullYear()) {
    const {date,monthly}=area.asOf?{date:area.asOf}:sourceDate(initial.get(area)??area.source);
    if(!valid(date)) return null;
    const [y,m,d]=date.split('-').map(Number);
    const short=monthly?m+'月':m+'/'+d;
    const spoken=m+'月'+(monthly?'':d+'日');
    return {
      tab:(y===year?short:y+'/'+m+(monthly?'':'/'+d))+'更新',
      aria:area.title+'（'+(y===year?'':y+'年')+spoken+'更新）',
      heading:area.title+'：'+(monthly?y+'年'+spoken:[y,m,d].join('.'))+'更新'
    };
  }
  return {enabled:!!url,apply,refresh,post,original,dateOf,labels};
})();
