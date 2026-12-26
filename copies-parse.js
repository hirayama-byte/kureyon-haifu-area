// SheetJS の raw 配列を受け取る。セル位置は報告用に1始まりで残す。
const CopiesParse = (() => {
  const norm = x => String(x ?? '').normalize('NFKC').replace(/\s/g,'').replace(/木曾川/g,'木曽川').replace(/清洲/g,'清須');
  const number = x => /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(norm(x)) ? +norm(x).replace(/,/g,'') : NaN;
  const titles = {ichinomiya:'一宮',inazawa:'稲沢',konan:'江南',kiyosu:'清須',kitanagoya:'北名古屋',tsushima:'津島',seihoku:'西区'};
  const wards = {nk:'中村',ng:'中川',mn:'港',md:'緑',my:'守山'};
  const fits = (id,s) => norm(s).includes(titles[id]);
  function preferred(id,names) {
    const list = names.filter(n => fits(id,n));
    return list.find(n => norm(n).includes('最新部数')) || list[0] || names[0];
  }
  function asOf(rows) {
    for (const row of rows) {
      const i = row.findIndex(v => ['現在','更新'].includes(norm(v)));
      if (i<0) continue;
      const v = row.slice(0,i).reverse().find(v => norm(v));
      if (typeof v==='number' && v>30000 && v<100000)
        return new Date((Math.floor(v)-25569)*86400000).toISOString().slice(0,10);
      const m = norm(v).match(/^(\d{4})[年./-](\d\d?)[月./-](\d\d?)日?$/);
      if (m) return m.slice(1).map(n=>n.padStart(2,'0')).join('-');
    }
    return '';
  }
  const editions = {'中村区・中川区(北)':'n1','中川区(南)・港区':'n2','緑区':'n3','守山区':'n4'};
  const isMonthly = names => names.some(n=>norm(n)==='まとめ' || Object.hasOwn(editions,norm(n)));
  // 完全一致をすべて割り当ててから、残った区画だけを候補にする。
  function reconcile(area,copies,added,errors) {
    const missing=area.areas.filter(a=>!Object.hasOwn(copies,a.url));
    const seen=new Set();
    for (const row of added) {
      const key=JSON.stringify([row.group,row.code,row.name]);
      if (seen.has(key)) errors.push('区画が重複しています：'+row.info);
      seen.add(key);
      const sameName=a=>row.name && (area.courses?town(a.name)===town(row.name):norm(a.name)===row.name);
      row.matches=missing.filter(a=>(!row.group || a.group===row.group) &&
        (sameName(a) || (row.code && norm(a.code)===row.code)))
        .sort((a,b)=>Number(!!sameName(b))-Number(!!sameName(a)));
    }
    return {added,missing};
  }
  // 地図用の町名は「丁目」を省略し、区切り記号を整理済み。
  const town=s=>norm(s).replace(/~/g,"〜").replace(/丁目/g,'').replace(/[、,・.]+/g,'・').replace(/・$/,'').replace(/高杉町下之一色町/g,'高杉町・下之一色町');
  const wardGroups={nk:'n1',mn:'n2',md:'n3',my:'n4'};
  const wardKey=code=>Object.keys(wards).find(k=>norm(code).startsWith(wards[k]));
  function monthly(area,sheets) {
    const copies={}, errors=[], warnings=[], added=[], codes=new Set(), totals=[];
    const byName = new Map(sheets.map(s=>[norm(s.name),s.rows]));
    const summary = byName.get('まとめ') || [];
    const issue = rows => {
      const m = norm(rows[1]?.join('')).match(/部数は(\d{4})年(1[012]|0?[1-9])月号/);
      return m ? m[1]+'-'+m[2].padStart(2,'0')+'-01' : '';
    };
    const date = issue(summary);
    const issues=new Set(sheets.map(s=>issue(s.rows)).filter(Boolean));
    if (issues.size>1) errors.push('月号が一致しません');
    const incomplete=sheets.some(s=>!issue(s.rows));
    if(incomplete) warnings.push('月号を読めないシートがあります。現在日を確認してください');
    if (!norm(summary[0]?.join('')).includes('名古屋市同時配布エリア部数表') ||
        norm(summary[3]?.join('|'))!=='エリア|コース数|部数') errors.push('名古屋市の「まとめ」と対象の月号を確認してください');
    if (sheets.length!==5 || byName.size!==5) errors.push('「まとめ」と4誌のシートが必要です');
    const lines = summary.slice(4).filter(r=>r.some(v=>norm(v)));
    if (lines.length!==5) errors.push('まとめの行数が一致しません');
    function check(name,sum,count) {
      const match = lines.filter(r=>norm(r[0])===name);
      if (match.length!==1 || number(match[0][1])!==count || number(match[0][2])!==sum)
        errors.push(name+'：まとめのコース数または部数が一致しません');
    }
    let grand = 0, grandCount=0;
    for (const [name,id] of Object.entries(editions)) {
      const rows=byName.get(name);
      if (!rows || norm(rows[3]?.slice(0,4).join('|'))!=='区|コース名|地区名|部数') {
        errors.push(name+'：シートまたは見出しを確認してください');
        continue;
      }
      let sum=0, count=0, total=NaN, ended=false;
      for (let i=4;i<rows.length;i++) {
        const row=rows[i];
        if (!row.some(v=>norm(v))) continue;
        if (ended) { errors.push(name+'：合計の後にデータがあります'); break; }
        if (norm(row[0])==='合計') { total=number(row[3]); ended=true; continue; }
        const code=norm(row[1]), qty=number(row[3]);
        const info=name+' '+(i+1)+'行 '+code+' '+(row[3]??'空欄')+'部';
        const district=norm(row[2]), ward=wardKey(code);
        if (!ward || code.replace(/\d.*$/,'')!==wards[ward] || norm(row[0])!==wards[ward]+'区' || !name.includes(wards[ward]+'区') ||
            !Number.isInteger(qty) || qty>500000) { errors.push(info); continue; }
        if (codes.has(code)) errors.push('コースが重複しています：'+info);
        codes.add(code);
        const hits=area.areas.filter(a=>norm(a.code)===code);
        const exact=hits.find(a=>town(a.name)===town(district) && a.group===id);
        if (hits.length && !hits.some(a=>a.group===id)) errors.push('誌が違います：'+info);
        if (exact) copies[exact.url]=qty;
        else added.push({code,name:district,group:id,qty,info});
        grandCount++;
        sum+=qty;
        count++;
      }
      if (sum!==total) errors.push(name+'：シートの合計が一致しません');
      check(name,sum,count);
      totals.push({name:name+' '+count+'コース',sum,total});
      grand+=sum;
    }
    check('合計',grand,grandCount);
    return {copies,errors,warnings,...reconcile(area,copies,added,errors),totals,date:incomplete?'':date};
  }
  function parse(area,sheets) {
    if (area.courses && isMonthly(sheets.map(s=>s.name))) return monthly(area,sheets);
    const {id,areas,courses} = area;
    const copies = {}, errors = [], warnings = [], added = [], courseCodes = new Set(), totals = [];
    const seen = new Set(), districts = new Set(), branches = new Map();
    const branchSets = {'清須48':'ABC','清須56':'AB','清須57':'AB'};
    if (!sheets.length || (!courses && sheets.length!==1)) errors.push('対象のシートを選んでください');
    for (const {name,rows} of sheets) {
      const top = rows[0]?.join('') || '';
      const wardOf = s => Object.keys(wards).find(k => norm(s).includes(wards[k]));
      const ward = wardOf(top);
      if (courses) {
        if (!ward || !/併配.*部数表/.test(norm(top)) || (wardOf(name) && wardOf(name)!==ward)) {
          errors.push(name+'：名古屋の区を確認できません'); continue;
        }
        if (districts.has(ward)) errors.push(name+'：同じ区が重複しています');
        districts.add(ward);
      } else if (!fits(id,name) || !fits(id,top)) errors.push(name+'：別エリアのシートです');

      let sum = 0, total = NaN, headers = 0;
      for (const [i,row] of rows.entries()) for (const [j,value] of row.entries()) {
        const h = norm(value);
        if (h === (courses?'総配布可能数':'全エリア合計')) total = number(row[j+(courses?2:1)]);
        if (courses ? h!=='コース番号' : h!=='配布エリア') continue;
        const q = courses ? row.findIndex((x,k)=>k>j && norm(x)==='配布数') : j+1;
        if (q<0 || (!courses && norm(row[q])!=='可能部数')) continue;
        headers++;
        const numbered = /番号$/.test(norm(row[j-1]));
        // 北名古屋の旧様式だけ、第3ブロックの重複番号42〜62を全21地名で検証する。
        const corrected = id==='kitanagoya' && headers===3 && numbered &&
          Array.from({length:21},(_,k)=>k).every(k=>{
            const r = rows[i+1+k];
            return r && number(r[j-1])===42+k && areas.some(a=>+a.code===83+k && norm(a.name)===norm(r[j]));
          });
        if (corrected) warnings.push('北名古屋の第3列は地名を照合し、42〜62を83〜103として読み取りました');
        for (let k=i+1;k<rows.length;k++) {
          const r = rows[k], text = norm(r[j]), raw = r[q];
          if (!courses && /合計|クライアント/.test(text)) break;
          if (courses && !text && /小計|総合計/.test(norm(r[q-1]))) break;
          if (courses ? !norm(raw) : !text && !norm(raw)) continue;
          const code = numbered ? norm(r[j-1]) : '';
          const info = name+' '+(k+1)+'行 '+(j+1)+'列 '+code+' '+(text||'地名なし')+' '+(raw??'空欄')+'部';
          const qty = number(raw);
          if (!Number.isInteger(qty) || qty>500000) { errors.push(info); continue; }
          sum += qty;
          let matches, suffix = '', group='', label=text, serial=code;
          if (courses) {
            serial=wards[ward]+text.replace(/ー/g,'-').replace(/\.0$/,'').toUpperCase();
            label=norm(r.slice(j+1,q).filter(v=>norm(v)).join(''));
            const canonical=x=>norm(x).replace(/[ー-]/g,'').toUpperCase();
            if (!text || courseCodes.has(canonical(serial))) errors.push('番号が空欄または重複：'+info);
            courseCodes.add(canonical(serial));
            group=wardGroups[ward]||'';
            matches=areas.filter(a=>canonical(a.code)===canonical(serial) && town(a.name)===town(label));
          } else if (id==='kitanagoya' || id==='seihoku') {
            serial=corrected && k-i<=21 ? String(+code+41) : code;
            group=id==='seihoku'?(headers===3?'北':'西'):'北名古屋';
            matches=areas.filter(a=>norm(a.code)===serial && norm(a.name)===text && a.group===group);
          } else {
            const branch=id==='kiyosu' && text.match(/^(清須(?:48|56|57))([ABC])$/);
            if (branch) suffix=branch[2];
            const parts=id==='inazawa' && text.match(/^([A-Z]\d+)(.*)$/);
            if (parts) {
              group='稲沢'; serial=parts[1]; label=parts[2];
            } else {
              const groups=area.groups.filter(g=>g.id.split('・').some(t=>text.includes(norm(t))));
              if (groups.length===1) group=groups[0].id;
              serial=text.match(/[A-Z]?\d+$/)?.[0] || text;
            }
            matches=areas.filter(a=>a.extra
              ? norm(a.code)===serial && norm(a.name)===label
              : norm((a.group==='稲沢'?a.code:'')+a.name)===(branch?branch[1]:text));
          }
          if (!matches.length && (serial || label) && !suffix) {
            added.push({code:serial,name:label,qty,group,info});
            continue;
          }
          if (matches.length!==1) { errors.push(info); continue; }
          const a = matches[0], key = a.url;
          if (seen.has(key) && (!suffix || !branches.has(key) || branches.get(key).includes(suffix))) {
            errors.push('区画が重複しています：'+info); continue;
          }
          if (suffix) branches.set(key,(branches.get(key)||'')+suffix);
          seen.add(key);
          copies[key] = (copies[key]||0)+qty;
        }
      }
      if (!headers) errors.push(name+'：見出しが見つかりません');
      totals.push({name,sum,total});
      if (!Number.isFinite(total)) (courses?errors:warnings).push(name+'：合計セルを読めません。合計を確認してください');
      else if (sum!==total) errors.push(name+'：合計が一致しません（読取 '+sum+'／表 '+total+'）');
    }
    for (const [key,letters] of branches) {
      const label = norm(areas.find(a=>a.url===key).name);
      if (letters.split('').sort().join('')!==branchSets[label]) errors.push(label+'の枝番が一致しません');
    }
    if (courses) for (const a of areas)
      if (!districts.has(wardKey(a.code))) copies[a.url]=a.copies;
    if (Object.values(copies).some(n=>n>500000)) errors.push('合算後の部数が50万部を超えています');
    const dates = [...new Set(sheets.map(s=>asOf(s.rows)).filter(Boolean))].sort();
    if (dates.length>1) warnings.push('区ごとに更新日が異なります。最新日を仮入力しました。'+sheets.map(s=>s.name+' '+asOf(s.rows)).join('／'));
    return {copies,errors,warnings,...reconcile(area,copies,added,errors),totals,date:dates.pop()||''};
  }
  function identify({name,rows}) {
    const top=norm(rows[0]?.join(''));
    if (/併配.*部数表/.test(top)) {
      const ward=Object.keys(wards).find(k=>top.includes(wards[k]));
      if(ward) return {id:'other-nagoya',ward};
    }
    if(isMonthly([name])) return {id:'other-nagoya',monthly:true};
    const ids=Object.keys(titles).filter(id=>fits(id,name)&&fits(id,top));
    return ids.length===1?{id:ids[0]}:{};
  }
  return {parse,preferred,isMonthly,identify,asOf};
})();
if (typeof module!=='undefined') module.exports=CopiesParse;