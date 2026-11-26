const $=id=>document.getElementById(id);
const selected=new Set();
let owner='',offset=0,data={owners:[],users:[],settings:{}},filtered=[],slice=[],version=0;
const perPage=100;
const key=u=>u.screenName.toLowerCase();
const relation=u=>u.followsYou===true?'yes':u.followsYou===false?'no':['yes','no'].includes(u.followsYou)?u.followsYou:'unknown';
let kept=new Set();
const eligible=u=>!u.unfollowed && !kept.has(key(u));
async function call(op,details={}) {
  const r=await browser.runtime.sendMessage({op,...details});
  if(!r || r.error) throw Error(r?.error || '请重新打开名单');
  return r;
}
function fail(e){$('error').textContent=e.message;}
const groups = [
  ['all', '全部账号', 'person.2', 'relations'],
  ['no', '未回关', 'arrow.up.right', 'relations'],
  ['yes', '已回关', 'arrow.left.arrow.right', 'relations'],
  ['unknown', '回关未知', 'questionmark.circle', 'relations'],
  ['verified', '已认证', 'checkmark.seal', 'collections'],
  ['kept', '白名单', 'shield', 'collections'],
  ['done', '已取关', 'person.crop.circle.badge.minus', 'collections'],
];
const format = n => n.toLocaleString('zh-CN');
const icon = symbol => {
  const node = document.createElement('i');
  node.dataset.icon = symbol;
  node.setAttribute('aria-hidden', 'true');
  return node;
};
function inGroup(u, id) {
  if (id === 'all') return true;
  if (id === 'done') return !!u.unfollowed;
  if (id === 'kept') return kept.has(key(u));
  return !u.unfollowed && (id === 'verified' ? u.verified : relation(u) === id);
}
for (const [id,title,symbol,section] of groups) {
  const button = document.createElement('button');
  button.className = 'category';
  button.dataset.group = id;
  const count = document.createElement('span');
  count.className = 'count';
  button.append(icon(symbol), document.createTextNode(title), count);
  button.onclick = () => {
    $('filter').value = id;
    $('filter').dispatchEvent(new Event('input'));
  };
  $(section).append(button);
  $('filter').add(new Option(title,id));
}
$('filter').value = 'no';

function avatar(u) {
  const shell = document.createElement('span');
  shell.className = 'portrait';
  shell.setAttribute('aria-hidden','true');
  const name = (u.displayName || u.screenName).trim();
  shell.textContent = Array.from(name)[0]?.toLocaleUpperCase() || '·';
  if (!u.avatar) return shell;
  try {
    const url = new URL(u.avatar);
    if (url.protocol !== 'https:' || url.hostname !== 'pbs.twimg.com') return shell;
    const img = document.createElement('img');
    img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
    img.onerror = () => img.remove();
    img.src = url.href;
    shell.append(img);
  } catch { /* An older saved entry may have an incomplete image URL. */ }
  return shell;
}
function accountCell(cell, u) {
  const identity = document.createElement('div');
  identity.className = 'identity';
  const label = document.createElement('div');
  const name = document.createElement('div');
  name.className = 'name';
  const text = document.createElement('span');
  text.textContent = u.displayName || u.screenName;
  name.append(text);
  if (u.verified) {
    const badge = icon('checkmark.seal');
    badge.removeAttribute('aria-hidden'); badge.setAttribute('role','img');
    badge.setAttribute('aria-label','已认证'); badge.title = '已认证';
    name.append(badge);
  }
  const username = document.createElement('span');
  username.className = 'handle'; username.textContent = '@'+u.screenName;
  if (u.unfollowed || kept.has(key(u))) {
    const flag = document.createElement('small');
    flag.className = 'flag'; flag.textContent = u.unfollowed ? '已取关' : '白名单';
    name.append(flag);
  }
  label.append(name,username);
  identity.append(avatar(u),label);
  cell.append(identity);
}
function render() {
  const search = $('search').value.toLowerCase().trim().replace(/^@/,'');
  const filter = $('filter').value;
  for (const button of document.querySelectorAll('.category')) {
    const id = button.dataset.group;
    button.setAttribute('aria-pressed',String(id === filter));
    button.querySelector('.count').textContent = format(data.users.filter(u=>inGroup(u,id)).length);
  }
  $('title').textContent = groups.find(([id])=>id===filter)[1];
  filtered = data.users.filter(u=>inGroup(u,filter) &&
    (!search || (u.screenName+' '+(u.displayName||'')).toLowerCase().includes(search)));
  const pages = Math.max(1, Math.ceil(filtered.length/perPage));
  offset = Math.max(0,Math.min(offset,pages-1));
  slice = filtered.slice(offset*perPage,(offset+1)*perPage);
  const showRelation = !['no','yes','unknown'].includes(filter);
  document.querySelector('table').classList.toggle('uniform', !showRelation);
  const fragment = document.createDocumentFragment();
  for (const u of slice) {
    const tr = document.createElement('tr'), box = document.createElement('input');
    box.type='checkbox'; box.checked=selected.has(key(u)); box.disabled=!eligible(u);
    box.setAttribute('aria-label','选择 @'+u.screenName);
    box.onchange=()=>{
      if (box.checked) selected.add(key(u)); else selected.delete(key(u));
      updateSelection();
    };
    tr.insertCell().append(box);
    accountCell(tr.insertCell(),u);
    const handleCell = tr.insertCell(); handleCell.className = 'handle-col handle-cell';
    handleCell.textContent = '@'+u.screenName;
    const rel = relation(u);
    const info = document.createElement('span');
    info.className = 'relation';
    info.append(icon({yes:'arrow.left.arrow.right',no:'arrow.up.right',unknown:'questionmark.circle'}[rel]),
      {yes:'已回关',no:'未回关',unknown:'未知'}[rel]);
    const relationCell = tr.insertCell(); relationCell.className = 'relation-col'; relationCell.append(info);
    const profileCell = tr.insertCell(); profileCell.className = 'profile-col';
    if (/^[a-z0-9_]{1,15}$/i.test(u.screenName)) {
      const link = document.createElement('a');
      link.href='https://x.com/'+u.screenName; link.target='_blank'; link.rel='noopener noreferrer';
      link.title='在 X 查看 @'+u.screenName; link.setAttribute('aria-label',link.title);
      link.append(icon('arrow.up.right')); profileCell.append(link);
    }
    fragment.append(tr);
  }
  $('rows').replaceChildren(fragment);
  $('page').textContent = filtered.length ? '第 '+(offset+1)+' / '+pages+' 页' : '';
  $('prev').disabled=offset===0; $('next').disabled=offset+1===pages;
  $('empty').hidden=!!slice.length;
  $('emptyTitle').textContent=data.users.length?'没有匹配的账号':'暂无名单';
  $('emptyDetail').textContent=data.users.length?(search?'试试其他名字或用户名。':'可以切换到其他分类。'):'在 Safari 工具栏打开 tutu，扫描关注列表。';
  const relevant = data.job?.owner === owner ? data.job : null;
  $('progress').textContent = relevant?.running || relevant?.kind==='unfollow' ? relevant.note : '';
  $('stop').hidden=!data.job?.running;
  $('ownerName').textContent=owner?'@'+owner:'暂无账号';
  $('scanned').textContent=data.scannedAt ? '上次扫描  '+new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(data.scannedAt) : '';
  $('stats').textContent=format(filtered.length)+' 个账号';
  updateSelection();
}
let starting = false;
function updateSelection() {
  const available=slice.filter(eligible);
  const n=available.filter(u=>selected.has(key(u))).length;
  $('pageCheck').disabled=!available.length;
  $('pageCheck').checked=n>0 && n===available.length;
  $('pageCheck').indeterminate=n>0 && n<available.length;
  $('all').disabled=!filtered.some(u=>eligible(u) && !selected.has(key(u)));
  $('selection').textContent=selected.size?'已选 '+format(selected.size)+' 人':'任务进行中';
  $('dock').hidden=!selected.size && !data.job?.running;
  $('start').hidden=!!data.job?.running;
  $('clear').hidden=!selected.size;
  $('start').hidden=!!data.job?.running;
  $('start').disabled=!selected.size || !!data.job?.running || starting;
}
async function refresh(){
  const ticket=++version;
  const next=await call('state',{owner});
  if(ticket!==version) return;
  data=next;const nextOwner=next.owners.includes(owner)?owner:next.last || next.owners[0] || '';
  if(owner!==nextOwner){owner=nextOwner;selected.clear();if(owner && owner!==next.last)return refresh();}
  const options=next.owners.map(id=>new Option('@'+id,id));
  $('accounts').replaceChildren(...(options.length?options:[new Option('暂无账号','')]));
  $('accounts').value=owner;
  kept=new Set(next.settings.whitelist.split(/[\s,，;；]+/).map(n=>n.replace(/^@/,'').toLowerCase()));
  const candidates=new Set(next.users.filter(eligible).map(key));
  for(const id of selected) if(!candidates.has(id)) selected.delete(id);
  render();
}
$('accounts').onchange=()=>{owner=$('accounts').value;offset=0;selected.clear();refresh().catch(fail);};
for(const id of ['search','filter']) $(id).oninput=()=>{offset=0;$('scroll').scrollTop=0;render();};
$('all').onclick=()=>{filtered.filter(eligible).forEach(u=>selected.add(key(u)));render();};
$('clear').onclick=()=>{selected.clear();render();};
$('pageCheck').onchange=()=>{const add=$('pageCheck').checked;for(const u of slice.filter(eligible)) if(add)selected.add(key(u));else selected.delete(key(u));render();};
$('prev').onclick=()=>{offset--;$('scroll').scrollTop=0;render();};$('next').onclick=()=>{offset++;$('scroll').scrollTop=0;render();};
let proposed=null;
async function start(proposal){
  if(starting || proposal.owner!==owner) return;
  starting=true;$('error').textContent='';$('start').disabled=true;
  try {await call('begin',{kind:'unfollow',owner:proposal.owner,targets:proposal.targets});await refresh();}
  catch(e){fail(e);}finally{starting=false;updateSelection();}
}
$('start').onclick=()=>{
  proposed={owner,targets:[...selected]};
  if(!data.settings.confirmBeforeStart) {void start(proposed);return;}
  $('question').textContent='使用 @'+owner+' 取关选中的 '+proposed.targets.length+' 个账号？';
  const displayed = new Set(filtered.map(key));
  const hiddenCount = proposed.targets.filter(id=>!displayed.has(id)).length;
  if(hiddenCount) $('question').textContent+=' 其中 '+hiddenCount+' 人在当前筛选之外。';
  $('dialog').showModal();$('back').focus();
};
$('back').onclick=()=>$('dialog').close();
$('accept').onclick=()=>{$('dialog').close();if(proposed)void start(proposed);proposed=null;};
$('stop').onclick=async()=>{
  const stop=$('stop');
  stop.disabled=true;stop.textContent='正在停止…';
  try { $('error').textContent='';await call('stop',{id:data.job?.id});await refresh(); }
  catch(e){fail(e);}
  finally {stop.disabled=false;stop.textContent='停止任务';}
};
document.addEventListener('keydown', e=>{
  if(e.key==='/' && !e.metaKey && !e.ctrlKey && !e.altKey && !$('dialog').open &&
     !e.target.closest('input,select,textarea,[contenteditable]')){
    e.preventDefault(); $('search').focus();
  }
});
let timer;
browser.storage.onChanged.addListener(()=>{clearTimeout(timer);timer=setTimeout(()=>refresh().catch(fail),90);});
refresh().catch(fail);
