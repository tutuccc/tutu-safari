const api = browser;
const local = api.storage.local;
const RUN = 'tutuRun';
const PAYLOAD = 'tutuPending';
const LAST = 'tutuLastResult';
const confirmedKey = owner => 'tutuConfirmed:' + owner;
let revokedId = null;
let lastResult = null;
const xSite = /^https:\/\/(x|twitter)\.com\//;
const handle = value => String(value || '').replace(/^@/, '').toLowerCase();
const isHandle = value => /^[a-z0-9_]{1,15}$/.test(value);
let turn = Promise.resolve();
function serial(task) {
  const result = turn.then(task);
  turn = result.catch(() => {});
  return result;
}
function bound(value, fallback, min, max) {
  return Number.isFinite(Number(value)) && value !== '' && value != null
    ? Math.min(max, Math.max(min, Number(value))) : fallback;
}
function preferences(input = {}) {
  const legacyDefault = !input.tutu && Number(input.delayMin) === 4 && Number(input.delayMax) === 9;
  const min = bound(legacyDefault ? 2 : input.delayMin, 2, 1, 120);
  return { tutu: true, delayMin: min, delayMax: bound(legacyDefault ? 3 : input.delayMax, Math.max(3,min), min, 180),
    whitelist: String(input.whitelist || ''), scanMaxUsers: bound(input.scanMaxUsers, 3000, 50, 5000),
    scanSpeed: ['careful','normal','fast'].includes(input.scanSpeed) ? input.scanSpeed : 'fast',
    confirmBeforeStart: input.confirmBeforeStart !== false };
}
function protectedHandles(settings) {
  return new Set(settings.whitelist.split(/[\s,，;；]+/).map(handle));
}
const settingValues = async () => preferences((await local.get('settings')).settings);
async function jobRecord() { return (await local.get(RUN))[RUN] || null; }

function setBadge(text) {
  api.action.setBadgeText({text}).catch(() => {});
}
function cancelPage(job) {
  revokedId = job.id;
  api.tabs.sendMessage(job.tab,{op:'cancel',id:job.id}).catch(() => {});
}
function humanError(error) {
  return /quota|storage.*full/i.test(error.message)
    ? '本地存储空间不足，任务已停止。' : error.message;
}
async function stopWith(job,note) {
  cancelPage(job);
  // Removing the lock never needs additional storage space.
  await local.remove([RUN,PAYLOAD]);
  const {id,kind,owner,done,failed,count,total} = job;
  lastResult = {id,kind,owner,done,failed,count,total:total || 0,running:false,note,ended:Date.now()};
  await local.set({[LAST]:lastResult}).catch(()=>{});
  setBadge('');
  return lastResult;
}
async function recoverLegacy() {
  const old = (await api.storage.session.get('tutuJob')).tutuJob;
  if (!old) return;
  if (old.running) cancelPage(old);
  await api.storage.session.remove('tutuJob');
  if (old.running && !(await jobRecord())) {
    await stopWith(old,'旧版任务已停止，请按当前名单重新选择。');
  }
}
let migration = null;
function ready() {
  if (!migration) migration = recoverLegacy().catch(e=>{ migration=null; throw e; });
  return migration;
}
async function current() {
  const job = await jobRecord();
  if (!job) return lastResult || (await local.get(LAST))[LAST] || null;
  const lease = job.doc ? 300000 : 30000;
  if (Date.now() - job.updated > lease) return stopWith(job,'页面没有响应，任务已停止');
  return job;
}
async function withTabDeadline(request) {
  let timer;
  try {
    return await Promise.race([request,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('X 标签页没有响应，请刷新后重试')),2000);
    })]);
  } finally { clearTimeout(timer); }
}
async function describe(tab) {
  try { return await api.tabs.sendMessage(tab.id,{op:'describe'}); }
  catch {
    await api.scripting.executeScript({target:{tabId:tab.id},files:['timeline.js']});
    return api.tabs.sendMessage(tab.id,{op:'describe'});
  }
}
async function begin(input) {
  const previous = await current();
  if (previous?.running) throw Error('已有任务正在运行');
  const tabs = (await api.tabs.query({})).filter(t => xSite.test(t.url));
  const owner = handle(input.owner);
  tabs.sort((a,b) => Number(b.active) - Number(a.active));
  let chosen, identity;
  for (const tab of tabs) {
    let page;
    try { page = await withTabDeadline(describe(tab)); } catch { continue; }
    if (page?.owner && page.protocol !== 2) throw Error('请刷新 X 标签页以载入新版 tutu');
    if (isHandle(page?.owner) && (!owner || page.owner === owner)) {chosen=tab; identity=page; break;}
  }
  if (!chosen) throw Error(owner ? '请在 Safari 打开并登录 @'+owner+' 的 X 页面，然后重试' : '请先打开并登录 x.com，允许 tutu 访问该网站后重试');
  const settings = await settingValues();
  const blocked = protectedHandles(settings);
  const targets = [...new Set((input.targets || []).map(handle))].filter(id=>isHandle(id) && !blocked.has(id));
  const kind = input.kind === 'scan' ? 'scan' : 'unfollow';
  if (kind === 'unfollow' && !targets.length) throw Error('请选择白名单以外的账号');
  const job = {id:crypto.randomUUID(),kind,owner:identity.owner,tab:chosen.id,total:targets.length,running:true,
    doc:null,updated:Date.now(),done:0,failed:0,count:0,note:'正在打开关注列表'};
  const {delayMin,delayMax,scanMaxUsers,scanSpeed} = settings;
  const payload = {id:job.id,targets,settings:{delayMin,delayMax,scanMaxUsers,scanSpeed}};
  await local.set({[RUN]:job,[PAYLOAD]:payload});
  setBadge('···');
  try {
    if (identity.ownList) await withTabDeadline(api.tabs.sendMessage(chosen.id,{op:'wake'}));
    else await withTabDeadline(api.tabs.update(chosen.id,{url:'https://x.com/'+identity.owner+'/following'}));
  } catch (error) { await stopWith(job,'未能打开关注列表'); throw error; }
  return job;
}

// Confirmations update only the compact per-account list, never every account's scanned rows.
async function changesFor(job,input) {
  if (!input.success && !input.rows?.length) return {};
  const key = confirmedKey(job.owner);
  const flags = new Set((await local.get(key))[key] || []);
  if (input.success) {
    flags.add(input.success);
    return {[key]:[...flags]};
  }
  const {accounts={}} = await local.get('accounts');
  const row = accounts[job.owner] || {};
  const map = new Map((row.users || []).map(u=>[handle(u.screenName),u]));
  for (const user of input.rows) {
    const name = handle(user.screenName);
    if (!isHandle(name)) continue;
    flags.delete(name);
    map.set(name,{...map.get(name),...user,unfollowed:false});
  }
  return {accounts:{...accounts,[job.owner]:{...row,users:[...map.values()],scannedAt:Date.now()}},
    lastAccountId:job.owner,[key]:[...flags]};
}
async function dispatch(input,sender) {
  await ready();
  if (input.op === 'state') {
    const {accounts={},lastAccountId=''} = await local.get(['accounts','lastAccountId']);
    const owner = input.owner || lastAccountId;
    const row = accounts[owner];
    const key = confirmedKey(owner);
    const flags = new Set((await local.get(key))[key] || []);
    return {job:await current(),settings:await settingValues(),owners:Object.keys(accounts),
      last:lastAccountId,scannedAt:accounts[input.owner || lastAccountId]?.scannedAt || 0,userCount:row?.users?.length || 0,
      users:input.summary ? undefined : (row?.users || []).map(u=>flags.has(handle(u.screenName)) ? {...u,unfollowed:true} : u)};
  }
  if (input.op === 'settings') { await local.set({settings:preferences({...input.values,tutu:true})}); return {}; }
  if (input.op === 'begin') return {job:await begin(input)};
  const job = await current();
  if (input.op === 'stop' && job?.running && input.id === job.id) {
    await stopWith(job,'已停止');
    return {};
  }
  if (!job?.running || sender.tab?.id !== job.tab) return {};
  if (input.op === 'claim') {
    if (job.doc && job.doc !== input.doc) {await stopWith(job,'页面已刷新，任务已停止'); return {};}
    if (input.protocol!==2 || job.doc || input.owner !== job.owner || !input.ownList) return {};
    const payload = (await local.get(PAYLOAD))[PAYLOAD];
    if (payload?.id !== job.id) { await stopWith(job,'任务已中断'); return {}; }
    job.doc=input.doc; job.updated=Date.now();
    try {
      await local.set({[RUN]:job});
      await local.remove(PAYLOAD);
    } catch(error) { await stopWith(job,humanError(error)); throw error; }
    return {job:{...job,targets:payload.targets,settings:payload.settings}};
  }
  if (input.doc !== job.doc || input.id !== job.id || revokedId === job.id) return {};
  if (input.op === 'permit') return {accepted:true};
  if (input.op === 'report') {
    try {
      const changes = await changesFor(job,input);
      for (const key of ['count','done','failed','note']) if (input[key]!=null) job[key]=input[key];
      job.updated=Date.now();
      if (input.finished) {
        if (Object.keys(changes).length) await local.set(changes);
        await stopWith(job,input.note);
      } else {
        await local.set({...changes,[RUN]:job});
        setBadge(job.kind==='scan'?'···':String(job.done));
      }
      return {accepted:true};
    } catch(error) { await stopWith(job,humanError(error)); throw error; }
  }
  return {};
}
api.runtime.onMessage.addListener((message,sender,respond)=>{
  // Signal the page immediately, even when a progress write is already queued.
  if (message.op==='stop' && message.id) {
    jobRecord().then(job=>{ if(job?.id===message.id) cancelPage(job); }).catch(()=>{});
  }
  serial(()=>dispatch(message,sender)).then(respond,error=>respond({error:humanError(error)}));
  return true;
});
api.runtime.onStartup?.addListener(()=>serial(async()=>{
  await ready();
  const job=await jobRecord();
  if(job) await stopWith(job,'Safari 已重新启动，之前的任务已停止');
}));
api.tabs.onRemoved.addListener(id=>serial(async()=>{
  const job=await jobRecord();
  if (job?.running && job.tab===id) await stopWith(job,'标签页已关闭');
}));

serial(ready).catch(console.warn);
