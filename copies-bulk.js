// UI と独立した候補選択・確認・逐次保存。版は読み込み時のまま固定する。
function CopiesBulk(P,R,api) {
  const fingerprint=c=>JSON.stringify([Object.entries(c.input.copies).sort(),
    c.input.added.map(x=>[x.group,x.code,x.name,x.qty]).sort(),c.input.errors]);
  const valid=d=>/^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
  function best(list) {
    list.sort((a,b)=>b.date.localeCompare(a.date)||Number(b.latest)-Number(a.latest));
    const first=list[0];
    const peers=list.filter(c=>c!==first && c.date===first.date && c.latest===first.latest);
    if(!peers.length) return first;
    const content=fingerprint(first);
    return peers.some(c=>fingerprint(c)!==content)?null:first;
  }
  function dates(shown,day) {
    const withYear=shown && day && shown.slice(0,4)!==day.slice(0,4);
    const short=d=>d.split('-').slice(withYear?0:1).map(Number).join('/');
    return (shown?short(shown):'不明')+' → '+(day?short(day):'未入力');
  }
  function scan(areas,books,wardChoices={}) {
    const usable=new Set();
    const groups=new Map(), wards=new Map(), unused=[];
    const city=areas.find(a=>a.courses);
    function candidate(area,parts) {
      const input=P.parse(area,parts);
      const missingDate=parts.some(p=>p.ward&&!valid(P.asOf(p.rows)));
      if(missingDate)
        input.warnings=['日付不明の区があります。各区の日付を確認してください。'+
          parts.map(p=>p.name+' '+(P.asOf(p.rows)||'日付不明')).join('／')];
      if(missingDate || !valid(input.date)) input.date='';
      if(!input.errors.length) for(const p of parts) usable.add(p.bookId);
      const summary=parts.find(p=>p.name.normalize('NFKC').replace(/\s/g,'')==='まとめ');
      const file=summary && parts.length>1
        ?summary.label.slice(0,-1)+' ほか'+(parts.length-1)+'シート］'
        :parts.map(p=>p.label).join('、');
      return {area,input,date:input.date,key:parts.map(p=>p.key).join(','),
        file,latest:parts.some(p=>p.name.includes('最新部数'))};
    }
    function add(map,key,value) {
      if(!map.has(key)) map.set(key,[]);
      map.get(key).push(value);
    }
    for(const book of books) {
      const monthly=[];
      if(book.error) unused.push(book.name+'：'+book.error);
      for(const [i,s] of book.sheets.entries()) {
        const part={...s,bookId:book.id,key:book.id+'-'+i,label:book.name+'［'+s.name+'］'};
        const {id,monthly:isMonth,ward}=P.identify(s);
        const area=areas.find(a=>a.id===id);
        if(s.error || !area || !area.areas.length) unused.push(part.label+'：'+(s.error||
          (area?'コースを読み込めません':'シート名と表題からエリアを判別できません')));
        else if(isMonth) monthly.push(part);
        else if(ward) {
          part.ward=ward;
          add(wards,ward,{...candidate(area,[part]),part});
        } else add(groups,area,candidate(area,[part]));
      }
      if(monthly.length) add(groups,city,candidate(city,monthly));
    }
    const parts=[],alternatives=[];
    let ambiguous=false;
    for(const [ward,list] of wards) {
      const auto=best(list), chosen=list.find(c=>c.key===wardChoices[ward])||auto;
      if(!chosen) ambiguous=true;
      const pick=chosen||list[0];
      parts.push(pick.part);
      for(const c of list) if(c!==pick) unused.push(c.file+'：同じ区の別候補（'+(c.date||'日付不明')+'）');
      if(list.length>1) alternatives.push({ward,list,chosen});
    }
    if(parts.length) add(groups,city,{...candidate(city,parts),ambiguous});
    return {groups,unused,alternatives,usable};
  }
  function select(list,previous,key) {
    const auto=best(list);
    const manual=key??previous?.manual;
    const picked=list.find(c=>c.key===manual);
    const candidate=picked||auto;
    const c=candidate||list[0];
    const same=previous && previous.key===c.key && previous.pending===!candidate &&
      previous.ambiguous===c.ambiguous;
    const state=same?previous:{...c,base:c.area.version||0,day:c.date,
      shown:c.area.asOf||api.dateOf(c.area.source),pending:!candidate,
      choices:c.input.added.map(()=>({value:''})),absent:{},checked:false};
    state.manual=picked?.key;
    state.list=list;
    assess(state);
    if(!same) state.checked=state.ready;
    return state;
  }
  const isOld=(s,day)=>!!((day && day<s.shown) || (s.date && s.date<s.shown));
  function assess(s) {
    const {area,input,choices,absent,day,shown}=s;
    const result=R.resolve(area,input,choices,absent);
    const diff=R.changes(area,result.copies,result.extras);
    const count=input.added.length+input.missing.length;
    const big=diff.big.length;
    const old=isOld(s,day);
    const unchanged=result.complete && day===shown && !diff.list.length &&
      area.areas.length===Object.keys(result.copies).length && area.areas.every(a=>Object.hasOwn(result.copies,a.url));
    const reason=s.pending?'同じ日付で部数が違います。シートを選んでください':
      s.ambiguous?'同じ区のシートを選んでください':input.errors[0]||
      (!valid(day)?'現在日を入力してください':s.invalid?'追加区画を確認してください':'');
    let kind='ready',status=diff.largeTotal||big||count||old?'確認済み':'反映できます';
    if(reason) {kind='blocked';status='反映できません（'+reason+'）';}
    else if((old&&!s.override) || unchanged) {
      kind='excluded';status=unchanged?'対象外（変更なし）':'古い部数表のため対象外';
    } else if(!result.complete || (big&&!s.confirmed) || (diff.largeTotal&&!s.totalConfirmed)) {
      const reasons=[];
      if(diff.largeTotal&&!s.totalConfirmed) reasons.push('合計 '+diff.totalRate);
      if(big&&!s.confirmed) reasons.push('大きな変動'+big+'件');
      if(!result.complete) reasons.push('区画の変更'+count+'件');
      kind='review';
      status='確認が必要（'+reasons.join('・')+'）';
    }
    Object.assign(s,{kind,status,result,diff,ready:kind==='ready'});
    if(!s.ready) s.checked=false;
    return s;
  }

  const conflict='ほかの人が先に更新しました。もう一度読み込んでください';
  const stop=e=>/制限中|パスワード|混み合って|ロック/.test(e.message);
  function matches(x,p) {
    return x.ver>p.base && x.date===p.date && x.name===p.name && x.file===p.file.trim() &&
      Object.keys(x.copies).length===Object.keys(p.copies).length &&
      Object.keys(p.copies).every(k=>x.copies[k]===p.copies[k]);
  }
  async function save(jobs,progress=()=>{}) {
    const todo=jobs.filter(j=>!j.saved);
    let latest,halt,refresh=false;
    try { latest=await api.refresh(); } catch(e) { halt=e.message; }
    for(const [i,j] of todo.entries()) {
      const p=j.payload;
      if(halt) { j.error='送信していません'; continue; }
      progress(i+1,todo.length);
      async function recover() {
        const {history}=await api.post({a:'history',area:p.area});
        j.saved=history.find(x=>matches(x,p));
        if(j.saved) refresh=true;
      }
      try {
        j.error='';
        if(j.uncertain) await recover();
        if(j.saved) continue;
        if((latest[p.area]?.ver||0)!==p.base) throw Error(conflict);
        try { j.saved=await api.post({a:'save',...p}); }
        catch(e) {
          if(!e.uncertain) throw e;
          j.uncertain=true;
          await recover();
          if(!j.saved) throw e;
        }
      } catch(e) {
        j.error=e.message.includes('ほかの人')?conflict:e.message;
        if(stop(e)) halt=j.error;
      }
    }
    if(refresh) try { await api.refresh(); } catch(_) { return '保存済みです。表示を更新するには再読み込みしてください'; }
    return halt;
  }
  return {dates,scan,select,assess,isOld,save};
}
if(typeof module!=='undefined') module.exports=CopiesBulk;
