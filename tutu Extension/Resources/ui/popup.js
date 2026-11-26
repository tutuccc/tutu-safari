const $=id=>document.getElementById(id);
let latest;
let stopping=false;
let refreshVersion=0;
async function call(op,props={}) {
  const r=await browser.runtime.sendMessage({op,...props});
  if(!r || r.error) throw Error(r?.error || '请重新打开扩展');
  return r;
}
function onError(e) { $('error').textContent=e.message; }
async function refresh() {
  const ticket=++refreshVersion;
  const snapshot=await call('state',{summary:true});
  if(ticket!==refreshVersion) return;
  latest=snapshot;
  const j=latest.job;
  $('account').textContent=(j?.running?j.owner:latest.last) ? '@'+(j?.running?j.owner:latest.last) : '关注名单';
  $('status').textContent=j?.running?'进行中':'就绪';
  $('count').textContent=j?.running && j.kind==='scan'?j.count:latest.userCount;
  $('done').textContent=j?.done || 0;
  $('failed').textContent=j?.failed || 0;
  $('scan').disabled=!!j?.running;
  $('stop').hidden=!j?.running;
  $('note').textContent=(j?.running && j.kind==='unfollow' ? (j.note+' · '+(j.done+j.failed)+' / '+j.total) : j?.note) || (latest.userCount ? '' : '先在 Safari 登录 X，再扫描关注列表。');
}
$('toggle').onclick=async()=>{
  const show=$('settings').hidden;
  if(show) {
    try {await refresh();} catch(e) {onError(e);return;}
    const s=latest.settings;
    $('min').value=s.delayMin;$('max').value=s.delayMax;$('keep').value=s.whitelist;
    $('limit').value=s.scanMaxUsers;$('pace').value=s.scanSpeed;$('confirm').checked=s.confirmBeforeStart;
  }
  $('settings').hidden=!show;$('home').hidden=show;$('toggle').textContent=show?'完成':'设置';$('error').textContent='';
};
$('settings').onsubmit=async e=>{
  e.preventDefault();
  const delayMin=Number($('min').value), delayMax=Number($('max').value);
  if(delayMin>delayMax){onError(Error('最长间隔须大于或等于最短间隔'));return;}
  try {
    await call('settings',{values:{delayMin,delayMax,whitelist:$('keep').value,scanMaxUsers:Number($('limit').value),scanSpeed:$('pace').value,confirmBeforeStart:$('confirm').checked}});
    $('toggle').click();
  } catch(e){onError(e);}
};
$('scan').onclick=async()=>{ try {$('error').textContent='';$('scan').disabled=true;await call('begin',{kind:'scan'});await refresh();} catch(e){onError(e);$('scan').disabled=false;} };
$('stop').onclick=async()=>{
  if(stopping) return;
  stopping=true;
  const stop=$('stop');
  stop.disabled=true;stop.textContent='正在停止…';
  try { $('error').textContent='';await call('stop',{id:latest?.job?.id});await refresh(); }
  catch(e){ onError(e); }
  finally { stopping=false;stop.disabled=false;stop.textContent='停止任务'; }
};
$('open').onclick=()=>browser.tabs.create({url:browser.runtime.getURL('ui/list.html')}).catch(onError);
let refreshTimer;
browser.storage.onChanged.addListener(()=>{clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh().catch(onError),60);});
refresh().catch(onError);

setInterval(()=>{if(latest?.job?.running && !document.hidden) refresh().catch(onError);},15000);
