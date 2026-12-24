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
      const {history}=await post('history');
      page();
      body.append(el('h3',sheet.title+' の履歴'));
      if(!history.length) body.append(el('p','履歴はありません'));
      for(const x of history) {
        body.append(el('p','第'+x.ver+'版　'+x.date+'現在　'+x.total.toLocaleString()+'部\n'+x.at+'　'+x.company+'　'+x.name));
        if(x.ver!==base) button(body,'第'+x.ver+'版に戻す',async()=>{
          if(confirm(sheet.title+' を第'+x.ver+'版の '+x.total+'部に戻しますか？'))
            done(await post('restore',{ver:x.ver}));
        });
      }
      if(history.length) {
        await ensureCourses(sheet);
        const first=api.original(sheet), sum=Object.values(first.copies).reduce((s,n)=>s+n,0);
        body.append(el('p','サイトに元から入っている部数　'+first.date+'　'+sum.toLocaleString()+'部'));
        button(body,'元の部数に戻す',async()=>{
          if(confirm(sheet.title+' を、サイトに元から入っている '+sum.toLocaleString()+'部に戻しますか？'))
            done(await post('save',{copies:first.copies,date:first.date,file:'サイトに元から入っている部数'}));
        });
      }
      button(actions,'戻る',back);
    });
  }

  function preview({copies,date,errors=[],warnings=[],missing=[],unread=[],totals=[]},file,back) {
    page();
    body.append(el('h3',sheet.title+'　'+name),el('p',file));
    const day=field(body,'部数の現在日','date',date||new Date(Date.now()+32400000).toISOString().slice(0,10));
    if(!date && (!sheet.other || sheet.courses)) warnings.push('現在日を読めないため、本日を仮入力しました');
    // 今サイトに出ている部数の日付（更新がまだ無いエリアは出典の文から読む）
    const shown=sheet.asOf||api.dateOf(sheet.source);
    const old=el('p','','copies-warn');
    const checkDate=()=>{ old.hidden=!(day.value && shown && day.value<shown); old.textContent='注意　いま表示中の部数（'+shown+'）より古い日付です。古い部数表でないか確認してください'; };
    day.oninput=checkDate; checkDate(); body.append(old);
    let before=0, after=0;
    const changes=[];
    for(const a of sheet.areas) {
      before+=a.copies;
      const n=copies[a.url]??a.copies; // Excelに無い区画は今の部数のまま
      after+=n;
      const d=Math.abs(n-a.copies);
      if(d) changes.push({a,n,d,big:d>=300 || d*10>=a.copies*3});
    }
    const fmt=n=>n.toLocaleString('ja-JP');
    body.append(el('strong','合計 '+fmt(before)+' → '+fmt(after)+'部'+'　変更 '+changes.length+'件'));
    for(const t of totals) body.append(el('p',t.name+'　読取 '+fmt(t.sum)+'／表 '+(Number.isFinite(t.total)?fmt(t.total):'不明')));
    for(const w of warnings) body.append(el('p','注意　'+w,'copies-warn'));
    for(const e of errors) body.append(el('p',e,'order-err'));
    if(unread.length) body.append(el('p','読み取れなかった行（反映されません）\n'+unread.join('\n')));
    if(missing.length) body.append(el('p','Excelに無い区画（今の部数のまま残ります）\n'+missing.join('\n')));
    const list=el('div','','copies-list');
    for(const {a,n,big} of changes.sort((x,y)=>y.big-x.big||y.d-x.d))
      list.append(el('p',(big?'▲ ':'')+a.code+' '+a.name+'　'+fmt(a.copies)+' → '+fmt(n)+'部',big?'copies-warn':''));
    body.append(el('p','▲ 30%以上または300部以上の増減'),list);
    let checked=null;
    if(!errors.length && (missing.length||unread.length)) {
      const wrap=el('label','','copies-check');
      checked=el('input');
      checked.type='checkbox';
      wrap.append(checked,'上の「読み取れなかった行」「Excelに無い区画」を確認しました。このまま反映します');
      body.append(wrap);
    }
    button(actions,'戻る',back);
    const go=button(actions,'反映する',async()=>{
      if(!day.value) throw Error('現在日を入力してください');
      if(!old.hidden && !confirm('いま表示中の部数（'+shown+'）より古い '+day.value+' の部数で上書きします。よろしいですか？')) return;
      const all=Object.fromEntries(sheet.areas.map(a=>[a.url,copies[a.url]??a.copies]));
      done(await post('save',{copies:all,date:day.value,file}));
    },true);
    go.disabled=!!errors.length||!!checked;
    if(checked) checked.onchange=()=>{ go.disabled=!checked.checked; };
  }
  function done(result) {
    redraw();
    page();
    body.append(el('p',sheet.title+' の部数を反映しました（第'+result.ver+'版・'+result.date+'現在）'));
    button(actions,'続けて更新',start);
  }
};