const CopiesReview = (() => {
  const limit=200;
  function changes(sheet,copies,extras=[]) {
    const previous=new Map(sheet.areas.map(a=>[a.url,a]));
    const all=[...sheet.areas,...extras.filter(x=>!previous.has(x.url))];
    const list=[];
    let before=0,after=0;
    for(const a of all) {
      const old=previous.get(a.url)?.copies??0, n=copies[a.url]??0, diff=n-old;
      before+=old; after+=n;
      if(diff) list.push({a,old,n,diff,big:Math.abs(diff)>=limit,mark:Math.abs(diff)*10>=old*3});
    }
    list.sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff));
    return {before,after,list,big:list.filter(c=>c.big)};
  }
  function resolve(sheet,{copies,added=[],missing=[]},choices,absent) {
    const all={...copies}, extras=[], used=new Set();
    let next=sheet.nextX||1, complete=true;
    for(const [i,row] of added.entries()) {
      const {value,group}=choices[i];
      if (!value) { complete=false; continue; }
      if (value==='skip') continue;
      if (value==='add') {
        const url='x'+next++;
        if (!group) complete=false;
        extras.push({url,code:row.code,name:row.name,group});
        all[url]=row.qty;
      } else {
        if (!missing.some(a=>a.url===value) || used.has(value)) complete=false;
        used.add(value);
        all[value]=row.qty;
      }
    }
    for(const a of missing) {
      if(used.has(a.url)) continue;
      const choice=absent[a.url];
      if(choice==='remove' && a.extra) continue;
      if(!choice) complete=false;
      all[a.url]=choice==='zero'?0:a.copies;
    }
    for(const {url,code,name,group,extra} of sheet.areas)
      if(extra && Object.hasOwn(all,url)) extras.push({url,code,name,group});
    return {copies:all,extras,used,complete};
  }
  function compare(sheet,previous,current) {
    const areas=[...sheet.areas.filter(a=>!a.extra),...(previous.extras||[])]
      .map(a=>({...a,copies:previous.copies[a.url]??0}));
    return changes({areas},current.copies,current.extras);
  }
  function notes(warnings,choices) {
    const count=warnings.length+choices.length;
    const trim=s=>Array.from(s).slice(0,200).join('');
    const limit=count>100?99:100;
    const w=warnings.slice(0,limit).map(trim), c=choices.slice(0,limit-w.length).map(trim);
    if(count>100) c.push('ほか'+(count-99)+'件');
    return {warnings:w,choices:c};
  }
  // 照合結果の配列は変えず、表示する候補だけ並べ替える。
  const candidates=r=>[...r.matches].sort((a,b)=>Math.abs(a.copies-r.qty)-Math.abs(b.copies-r.qty));
  return {changes,resolve,limit,compare,notes,candidates};
})();

window.HaifuUpdater = function (areas,current,ensureCourses,redraw,ready) {
  const api = window.HaifuCopies;
  const el = (tag,text='',cls='')=>{
    const x=document.createElement(tag);
    x.textContent=text;
    x.className=cls;
    return x;
  };
  const open=el('button','部数を更新','guide-btn copies-open');
  document.getElementById('guideBtn').before(open);
  const dlg=el('dialog','','order-dlg copies-dialog');
  dlg.setAttribute('aria-label','部数を更新');
  const body=el('div'), message=el('p','','order-err'), actions=el('div','','order-actions');
  message.setAttribute('role','status');
  dlg.append(el('h2','部数を更新'),body,message,actions);
  document.body.append(dlg);
  let pass='', user, busy=false, sheet, name='', base;
  try { name=localStorage.getItem('haifu-updater')||''; } catch (_) {}
  dlg.oncancel=e=>{if(busy)e.preventDefault();};
  dlg.onclose=()=>body.replaceChildren();

  async function run(fn) {
    if (busy) return;
    busy=true;
    body.inert=actions.inert=true;
    message.textContent='処理中…';
    try { await fn(); if(message.textContent==='処理中…') message.textContent=''; }
    catch(e) { message.textContent=e.message; }
    finally { busy=false; body.inert=actions.inert=false; }
  }
  function button(parent,label,fn,primary=false) {
    const b=el('button',label,primary?'btn-primary':'btn-ghost');
    b.type='button';
    b.onclick=()=>run(fn);
    parent.append(b);
    return b;
  }
  function page() {
    body.replaceChildren();
    actions.replaceChildren();
    message.textContent=busy?'処理中…':'';
    dlg.scrollTop=0;
    if(user) button(actions,'ログアウト',()=>{pass='';user=null;login();});
    button(actions,'閉じる',()=>dlg.close());
  }
  function field(parent,label,type,value) {
    const wrap=el('label',label);
    const x=el(type==='select'?'select':'input');
    if(type!=='select') { x.type=type; x.value=value??''; }
    wrap.append(x);
    parent.append(wrap);
    return x;
  }
  const post=(a,fields={})=>api.post({a,pass,area:sheet?.id,name,base,...fields});
  function login() {
    page();
    body.append(el('p','担当会社のパスワードを入力してください。'));
    const form=el('div','','order-pass');
    const input=el('input');
    input.type='password';
    input.autocomplete='current-password';
    input.setAttribute('aria-label','パスワード');
    form.append(input);
    body.append(form);
    const submit=button(form,'ログイン',async()=>{
      const auth=await api.post({a:'login',pass:input.value});
      pass=input.value;
      user=auth;
      await start();
    });
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing) submit.click();};
  }
  open.onclick=()=>{
    if(user) run(start); else login();
    dlg.showModal();
  };
  async function start() {
    page();
    button(body,'再取得',start);
    await ready;
    await api.refresh();
    redraw();
    sheet=current();
    edit();
  }
  function edit() {
    page();
    body.append(el('p',user.company));
    const area=field(body,'更新エリア','select');
    for(const x of areas) area.add(new Option(x.title,x.id));
    area.value=sheet.id;
    const who=field(body,'お名前','text',name);
    who.oninput=()=>{ name=who.value.trim(); };
    button(body,'前回の注意点',()=>historyPage(sheet));
    function remember() {
      if(!name) throw Error('お名前を入力してください');
      try { localStorage.setItem('haifu-updater',name); } catch (_) {}
    }
    const panel=el('div'), review=el('div');
    body.append(panel,review);
    const back=()=>edit();
    function choose() {
      sheet=areas.find(a=>a.id===area.value);
      base=sheet.version;
      panel.replaceChildren();
      review.replaceChildren();
      message.textContent='';
      if(sheet.other && !sheet.courses) {
        const inputs=sheet.areas.map(a=>{
          const x=field(panel,a.name+'（部）','number',a.copies);
          x.min=0; x.max=500000; x.step=1;
          return x;
        });
        button(review,'確認する',()=>{
          remember();
          if(inputs.some(x=>!x.value || !x.checkValidity())) throw Error('部数は0〜500000の整数で入力してください');
          const copies=Object.fromEntries(sheet.areas.map((a,i)=>[a.url,+inputs[i].value]));
          preview({copies},'直接入力',back);
        },true);
      } else {
        const drop=el('div','','copies-drop');
        const pick=field(drop,sheet.courses?'Excelを選択またはドロップ（4誌のブック1冊、または旧書式1〜5区）':'Excelを選択またはドロップ','file');
        pick.accept='.xlsx,.xlsm,.xls';
        pick.multiple=!!sheet.courses;
        panel.append(drop);
        pick.onchange=()=>run(()=>load([...pick.files]));
        drop.ondragover=e=>e.preventDefault();
        drop.ondrop=e=>{e.preventDefault();run(()=>load([...e.dataTransfer.files]));};
        async function load(files) {
          review.replaceChildren();
          if(!files.length || files.length>(sheet.courses?5:1)) throw Error('ファイル数を確認してください');
          await ensureCourses(sheet);
          if(!window.XLSX) await new Promise((resolve,reject)=>{
            const script=el('script');
            script.src='https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
            script.integrity='sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT'; // 改ざん検査。版を上げたら計算し直す
            script.crossOrigin='anonymous';
            script.onload=resolve;
            script.onerror=()=>reject(Error('Excel読込機能を取得できません'));
            document.head.append(script);
          });
          const books=[];
          for(const f of files) {
            let wb;
            try { wb=window.XLSX.read(await f.arrayBuffer(),{type:'array',bookVBA:false}); }
            catch (_) { throw Error(f.name+' を読み込めません'); }
            if(sheet.courses && CopiesParse.isMonthly(wb.SheetNames)) {
              if(files.length!==1) throw Error('月号の部数表は1冊だけ選択してください');
              review.append(el('p',f.name+'（まとめと4誌を一括確認）'));
              for(const n of wb.SheetNames) books.push({wb,select:{value:n}});
              continue;
            }
            const select=field(review,f.name+' のシート','select');
            for(const n of wb.SheetNames) select.add(new Option(n,n));
            select.value=CopiesParse.preferred(sheet.id,wb.SheetNames);
            books.push({wb,select});
          }
          button(review,'確認する',()=>{
            remember();
            const list=books.map(({wb,select})=>({
              name:select.value,rows:window.XLSX.utils.sheet_to_json(wb.Sheets[select.value],{header:1,raw:true,defval:null,range:0})
            }));
            preview(CopiesParse.parse(sheet,list),files.map(f=>f.name).join('、'),back);
          },true);
        }
      }
    }
    area.onchange=choose;
    choose();
    button(body,'前の部数に戻す',async()=>{
      remember();
      await ensureCourses(sheet);
      const {history}=await post('history');
      page();
      body.append(el('h3',sheet.title+' の履歴'));
      if(!history.length) body.append(el('p','履歴はありません'));
      for(const x of history) {
        body.append(el('p','第'+x.ver+'版　'+x.date+'現在　'+x.total.toLocaleString()+'部\n'+x.at+'　'+x.company+'　'+x.name));
        if(x.ver!==base) button(body,'第'+x.ver+'版に戻す',async()=>{
          if(confirm(warning(x)+sheet.title+' を第'+x.ver+'版の '+x.total+'部に戻しますか？'))
            done(await post('restore',{ver:x.ver}));
        });
      }
      if(history.length) {
        const first=api.original(sheet), sum=Object.values(first.copies).reduce((s,n)=>s+n,0);
        body.append(el('p','サイトに元から入っている部数　'+first.date+'　'+sum.toLocaleString()+'部'));
        button(body,'元の部数に戻す',async()=>{
          if(confirm(warning(first)+sheet.title+' を、サイトに元から入っている '+sum.toLocaleString()+'部に戻しますか？'))
            done(await post('save',{copies:first.copies,date:first.date,file:'サイトに元から入っている部数',
              notes:CopiesReview.notes([],['サイトに元から入っている部数に戻した'])}));
        });
      }
      button(actions,'戻る',back);
    });
  }

  async function historyPage(area) {
    page();
    body.append(el('h3','前回の注意点'));
    const select=field(body,'エリア','select');
    for(const a of areas) select.add(new Option(a.title,a.id));
    select.value=area.id;
    select.onchange=()=>run(()=>historyPage(areas.find(a=>a.id===select.value)));
    button(actions,'戻る',edit);
    await ensureCourses(area);
    const {history,comparison}=await post('history',{area:area.id});
    if(!history.length) return body.append(el('p','履歴はありません'));
    let index=0;
    const older=button(body,'1つ前へ',()=>show(index+1));
    const newer=button(body,'新しいほうへ',()=>show(index-1));
    const content=el('div');
    body.append(content);
    function show(i) {
      index=i;
      older.disabled=i===history.length-1;
      newer.disabled=i===0;
      const x=history[i], prev=history[i+1]||comparison;
      const summary=el('div'), details=el('div');
      content.replaceChildren(el('h3',area.title+'　第'+x.ver+'版'),
        el('p',x.at+' 更新　'+x.company+'　'+x.name+'\nファイル名　'+(x.file||'—')+'\n部数の現在日　'+x.date),
        el('p',x.ver===1?'サイトに元から入っている部数と比較':'第'+(x.ver-1)+'版と比較'),summary);
      if(x.ver===1 || prev?.ver===x.ver-1)
        renderChanges(summary,details,CopiesReview.compare(area,prev||api.original(area),x));
      else summary.append(el('p','比較する版がありません'));
      if(!x.notes) content.append(el('p','この更新では、選んだ内容の記録がありません（記録は今回の改良から）'));
      else {
        for(const w of x.notes.warnings) content.append(el('p','注意　'+w,'copies-warn'));
        if(x.notes.choices.length) content.append(el('h3','区画の変更と選んだ対応'));
        for(const c of x.notes.choices) content.append(el('p',c));
      }
      content.append(details);
      dlg.scrollTop=0;
    }
    show(0);
  }

  const fmt=n=>n.toLocaleString('ja-JP');
  const signed=n=>(n>0?'+':n<0?'−':'')+fmt(Math.abs(n));
  const rate=(old,diff)=>old?signed(Math.round(diff*1000/old)/10)+'%':diff?'—':'0%';
  const repeated=a=>a.name===a.code || (!a.course && window.HaifuLabel?.nameHasCode(a));
  const label=a=>(repeated(a)?a.name:a.code+' '+(a.name||'地名なし'))+(a.extra?'（地図なし）':'');
  function table(headers,cls='') {
    const box=el('div','','copies-list'), grid=el('table','',cls);
    const head=el('thead'), row=el('tr'), rows=el('tbody');
    row.append(...headers.map(h=>el('th',h)));
    head.append(row);
    grid.append(head,rows);
    box.append(grid);
    return {box,grid,rows};
  }
  function changeTable(title,items) {
    const section=el('section'), heading=el('div','','copies-head');
    heading.append(el('h3',title+'　'+items.length+'件'));
    section.append(heading);
    if(!items.length) return section;
    const {box,grid,rows}=table(['番号','地名','前回','今回','増減','増減率'],'copies-diff');
    section.append(box);
    const foot=el('tfoot');
    grid.append(foot);
    function row(title,name,old,n) {
      const diff=n-old, cls=diff>0?'gain':diff<0?'loss':'';
      const tr=el('tr'), delta=el('td',signed(diff),cls);
      const pct=(old && Math.abs(diff)*10>=old*3?'▲':'')+rate(old,diff);
      delta.append(el('small',pct));
      tr.append(el('td',title),el('td',name),el('td',fmt(old)),el('td',fmt(n)),delta,el('td',pct,cls));
      return tr;
    }
    foot.append(row('合計','',items.reduce((s,c)=>s+c.old,0),items.reduce((s,c)=>s+c.n,0)));
    let byCode=false;
    const sort=button(heading,'',()=>{byCode=!byCode; draw();});
    function draw() {
      sort.textContent=byCode?'増減の大きい順にする':'番号順にする';
      const list=byCode?[...items].sort((x,y)=>String(x.a.code).localeCompare(String(y.a.code),'ja',{numeric:true})):items;
      rows.replaceChildren(...list.map(({a,old,n})=>row(repeated(a)?a.name:a.code,
        (repeated(a)?'':a.name||'')+(a.extra||/^x\d+$/.test(a.url)?'（地図なし）':''),old,n)));
      box.scrollTop=0;
    }
    draw();
    return section;
  }
  function renderChanges(summary,details,{before,after,list,big},complete=true) {
    const delta=after-before;
    summary.replaceChildren(el('h3',(complete?'':'暫定')+'合計 '+fmt(before)+' → '+fmt(after)+'部（'+signed(delta)+'部・'+rate(before,delta)+'）変更 '+list.length+'件'),
      el('p','▲ は30%以上の増減、— は前回0部で算出不可'),
      changeTable('大きく変わった区画（200部以上）',big));
    details.replaceChildren(changeTable('そのほかの変更',list.filter(c=>!c.big)));
  }
  function warning({copies,extras}) {
    const n=CopiesReview.changes(sheet,copies,extras).big.length;
    return n?CopiesReview.limit+'部以上変わる区画が'+n+'件あります。\n':'';
  }
  function preview(input,file,back) {
    const {date,errors=[],warnings=[],missing=[],added=[],totals=[]}=input;
    page();
    body.append(el('h3',sheet.title+'　'+name),el('p',file));
    const day=field(body,'部数の現在日','date',date||new Date(Date.now()+32400000).toISOString().slice(0,10));
    if(!date && (!sheet.other || sheet.courses)) warnings.push('現在日を読めないため、本日を仮入力しました');
    // 今サイトに出ている部数の日付（更新がまだ無いエリアは出典の文から読む）
    const shown=sheet.asOf||api.dateOf(sheet.source);
    const old=el('p','','copies-warn');
    const checkDate=()=>{ old.hidden=!(day.value && shown && day.value<shown); old.textContent='注意　いま表示中の部数（'+shown+'）より古い日付です。古い部数表でないか確認してください'; };
    day.oninput=checkDate; checkDate(); body.append(old);
    const summary=el('div'), details=el('div');
    body.append(summary);
    if(totals.length) {
      const {box,rows}=table(['シート','読取合計','表の合計']);
      for(const t of totals) {
        const row=el('tr');
        row.append(el('td',t.name),el('td',fmt(t.sum)),el('td',Number.isFinite(t.total)?fmt(t.total):'不明'));
        rows.append(row);
      }
      body.append(box);
    }
    for(const w of warnings) body.append(el('p','注意　'+w,'copies-warn'));
    for(const e of errors) body.append(el('p',e,'order-err'));

    function select(parent,title,options) {
      const s=field(parent,title,'select');
      s.add(new Option('選んでください',''));
      for(const [v,t] of options) s.add(new Option(t,v));
      s.onchange=render;
      return s;
    }
    const controls=[], paired=new Map();
    for(const pairedOnly of [true,false]) {
      const rows=added.filter(r=>!!r.matches.length===pairedOnly);
      if(!rows.length) continue;
      body.append(el('h3',pairedOnly?'番号や地名が変わった区画':'増えた区画'));
      for(const r of rows) {
        const block=el('div');
        body.append(block);
        const candidates=CopiesReview.candidates(r);
        const preferred=candidates.find(a=>!paired.has(a.url));
        if(preferred) paired.set(preferred.url,block);
        const others=missing.filter(a=>!r.matches.includes(a));
        const action=select(block,'Excel: '+label(r)+' '+fmt(r.qty)+'部'+
          (preferred?' ／ サイト: '+label(preferred):''),[
          ...candidates.map(a=>[a.url,'サイトの '+label(a)+' として読む（'+
            (String(a.code).normalize('NFKC').trim()===r.code?'番号':'地名')+'が同じ・'+fmt(a.copies)+'→'+fmt(r.qty)+'部）']),
          ['add','新しい区画として追加（一覧だけ・地図なし）'],['skip','今回は入れない'],
          ...others.map(a=>[a.url,'サイトの'+label(a)+'の部数として読む'])
        ]);
        const group=r.group?null:select(block,'追加先',sheet.groups.map(g=>[g.id,g.title]));
        controls[added.indexOf(r)]={action,group};
      }
    }
    const rest=el('div'), fields=new Map();
    body.append(rest);
    const title=el('h3','なくなった区画');
    rest.append(title);
    const bulk=el('div');
    rest.append(bulk);
    for(const [value,text] of [['keep','すべて前のまま'],['zero','すべて0部']])
      button(bulk,text,()=>{
        for(const s of fields.values()) if(!s.parentElement.hidden) s.value=value;
        render();
      });
    for(const a of missing) fields.set(a.url,select(paired.get(a.url)||rest,'サイト: '+label(a)+' '+fmt(a.copies)+'部',[
      ['keep','前の部数のまま残す'],['zero','配布なし（0部）にする'],
      ...(a.extra?[['remove','一覧から外す']]:[])
    ]));
    body.append(details);
    button(actions,'戻る',back);
    let result;
    const go=button(actions,'反映する',async()=>{
      if(!day.value) throw Error('現在日を入力してください');
      if(!old.hidden && !confirm('いま表示中の部数（'+shown+'）より古い '+day.value+' の部数で上書きします。よろしいですか？')) return;
      if(sheet.other && !sheet.courses && warning(result) && !confirm(warning(result)+'反映しますか？')) return;
      const choices=added.map((r,i)=>{
        const {action,group}=controls[i], value=action.value;
        const target=r.group||group?.value;
        const decision=value==='skip'?'今回は入れなかった':value==='add'?
          (sheet.groups.find(g=>g.id===target)?.title||target)+'に追加した':
          'サイトの '+label(missing.find(a=>a.url===value))+' として読んだ';
        return (r.matches.length?'番号・地名変更':'増加')+'　Excel: '+label(r)+' '+fmt(r.qty)+'部 → '+decision;
      });
      const decisions={keep:'前の部数のまま残した',zero:'配布なし（0部）にした',remove:'一覧から外した'};
      for(const a of missing) if(!result.used.has(a.url))
        choices.push('なくなった区画　'+label(a)+' → '+decisions[fields.get(a.url).value]);
      const notes=CopiesReview.notes(old.hidden?warnings:[old.textContent.replace(/^注意　/,''),...warnings],choices);
      done(await post('save',{copies:result.copies,extras:result.extras,date:day.value,file,notes}));
    },true);
    function render() {
      const choices=controls.map(({action,group},i)=>{
        if(group) group.parentElement.hidden=action.value!=='add';
        return {value:action.value,group:added[i].group||group?.value};
      });
      const absent=Object.fromEntries([...fields].map(([url,s])=>[url,s.value]));
      result=CopiesReview.resolve(sheet,input,choices,absent);
      const {used,complete,copies,extras}=result;
      for(const {action} of controls) for(const o of action.options)
        o.disabled=used.has(o.value) && o.value!==action.value;
      let count=0;
      for(const [url,s] of fields) {
        const block=paired.get(url);
        const hide=used.has(url) || (block && !block.querySelector('select').value);
        s.parentElement.hidden=hide;
        if(hide) s.value='';
        else if(!block) count++;
      }
      title.hidden=!count;
      bulk.hidden=count<2;
      const diff=CopiesReview.changes(sheet,copies,extras);
      const {big}=diff;
      renderChanges(summary,details,diff,complete);
      const invalid=extras.length>60 || extras.some(x=>x.code.length+x.name.length>120 || +x.url.slice(1)>9999);
      if(invalid) summary.append(el('p','追加区画は60件まで、番号と地名は計120字まで、記号はx9999までです。','order-err'));
      go.disabled=invalid || !!errors.length || !complete || !!big.length;
      if(big.length) {
        const wrap=el('label','','copies-check'), check=el('input');
        check.type='checkbox';
        check.disabled=invalid || !complete || !!errors.length;
        check.onchange=()=>{go.disabled=!check.checked;};
        wrap.append(check,'上の'+big.length+'件を確認しました');
        summary.append(wrap);
      }
      if(!complete) details.prepend(el('p','すべて選んでから上の合計と増減を確認してください。','copies-warn'));
    }
    render();
  }
  function done(result) {
    redraw();
    page();
    body.append(el('p',sheet.title+' の部数を反映しました（第'+result.ver+'版・'+result.date+'現在）'));
    button(actions,'続けて更新',start);
  }
};
