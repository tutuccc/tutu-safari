(() => {
  if (globalThis.tutuTimeline) return;
  globalThis.tutuTimeline = true;
  const doc = crypto.randomUUID();
  const send = packet => browser.runtime.sendMessage({...packet,doc});
  let active = null;
  let claiming = false;
  let controller = null;
  function pause(ms) {
    const signal=controller?.signal;
    return new Promise((resolve,reject)=>{
      const stop=()=>{clearTimeout(timer); reject(Error('已停止'));};
      const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);
      if(signal?.aborted) stop(); else signal?.addEventListener('abort',stop,{once:true});
    });
  }
  function identity() {
    const link=document.querySelector('[data-testid="AppTabBar_Profile_Link"]');
    const owner=link?.pathname?.match(/^\/(\w{1,15})\/?$/)?.[1]?.toLowerCase() || '';
    return {owner,ownList:!!owner && location.pathname.toLowerCase().replace(/\/$/,'')==='/'+owner+'/following'};
  }
  function check(job) {
    const page=identity();
    if (active!==job || !page.ownList || page.owner!==job.owner) throw Error('页面或账号已切换，任务已停止');
  }
  // Resolve as soon as React renders a relevant change. A deadline handles quiet pages.
  function observe(read, limit) {
    return new Promise((resolve,reject)=>{
      let timer;
      const observer=new MutationObserver(test);
      const signal=controller?.signal;
      const stop=()=>{end();reject(Error('已停止'));};
      function end() {clearTimeout(timer);observer.disconnect();signal?.removeEventListener('abort',stop);}
      signal?.addEventListener('abort',stop,{once:true});
      function test() {
        try {const value=read(); if(value) {end();resolve(value);}}
        catch(error) {end();reject(error);}
      }
      observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
      timer=setTimeout(()=>{end(); resolve(null);},limit);
      test();
    });
  }
  function summarize(cell,id) {
    const names=[...cell.querySelectorAll('a span')].map(s=>s.textContent.trim());
    const texts=[...cell.querySelectorAll('span')].map(s=>s.textContent.trim());
    const label=/^(follows you|关注了你|已关注你|正在關注你|跟隨你|跟隨了你|正在跟隨你|跟随你|正在跟随你|フォローされています)$/i;
    const supported=/^(en|zh|ja)(-|$)/i.test(document.documentElement.lang);
    return {screenName:id,displayName:names.find(t=>t && !t.includes('@')) || id,
      followsYou:texts.some(t=>label.test(t)) ? 'yes' : supported ? 'no' : 'unknown',
      verified:!!cell.querySelector('[data-testid="icon-verified"]'),avatar:cell.querySelector('img')?.src || ''};
  }
  function cards() {
    const column=document.querySelector('[data-testid="primaryColumn"]') || document.querySelector('main');
    return column ? Array.from(column.querySelectorAll('[data-testid="UserCell"]')) : [];
  }
  function user(cell) {
    for(const link of cell.querySelectorAll('a[href]')) {
      const path=link.origin===location.origin && link.pathname.match(/^\/(\w{1,15})\/?$/);
      if(path) return path[1].toLowerCase();
    }
    return '';
  }
  function action(cell,kind) { return cell?.querySelector('button[data-testid$="-'+kind+'"], [role="button"][data-testid$="-'+kind+'"]'); }
  function dialogButton(id) {
    const dialog=document.querySelector('[data-testid="confirmationSheetDialog"], [role="alertdialog"], [role="dialog"]');
    if (!dialog) return null;
    const description=dialog.cloneNode(true);
    description.querySelectorAll('button,[role="button"]').forEach(b=>b.remove());
    const names=description.textContent.match(/@[a-zA-Z0-9_]{1,15}/g) || [];
    if (names.some(name=>name.slice(1).toLowerCase()!==id)) throw Error('确认框中的账号不一致，已停止');
    const confirm=dialog.querySelector('[data-testid="confirmationSheetConfirm"]');
    return confirm && /^(unfollow|取关|取消关注|取消關注|取消跟随|取消跟隨|取消追蹤|取消追隨|フォロー解除|フォローを解除)$/i.test(confirm.textContent.trim()) ? confirm : null;
  }
  async function permit(job) {
    const result=await send({op:'permit',id:job.id});
    check(job);
    if(!result?.accepted) throw Error(result?.error || '任务已停止');
  }
  async function unfollow(job,cell,id) {
    check(job);
    if (!cell.isConnected || user(cell)!==id || !action(cell,'unfollow')) return false;
    if (document.querySelector('[role="dialog"],[role="alertdialog"],[data-testid="confirmationSheetDialog"]')) throw Error('请先关闭 X 上已有的对话框');
    cell.scrollIntoView({block:'nearest'});
    await permit(job);
    if(!cell.isConnected || user(cell)!==id || !action(cell,'unfollow')) return false;
    action(cell,'unfollow').click();
    let confirmed=false;
    const deadline=Date.now()+5000;
    function readOutcome() {
      check(job);
      const alert=document.querySelector('[data-testid="toast"],[role="alert"]')?.textContent || '';
      if (/rate limit|try again later|限流|稍后再试|稍後再試/i.test(alert)) throw Error('X 暂时限制此操作，已停止');
      if (!confirmed && dialogButton(id)) return 'confirm';
      const same=cards().find(c=>user(c)===id);
      if (same && action(same,'follow') && !action(same,'unfollow')) return 'done';
      if (confirmed && !same && !document.querySelector('[data-testid="confirmationSheetDialog"],[role="dialog"],[role="alertdialog"]')) return 'done';
      return null;
    }
    const first=await observe(readOutcome,5000);
    if(first!=='confirm') return first==='done';
    await permit(job);
    const button=dialogButton(id);
    if(!button) return false;
    confirmed=true;
    button.click();
    return (await observe(readOutcome,Math.max(0,deadline-Date.now())))==='done';
  }
  async function run(job) {
    active=job;
    controller=new AbortController();
    const seen=new Set(), pending=new Set(job.targets);
    let done=0, failed=0, misses=0, lastAction=0, lastReport=0;
    async function report(note, extra={}) {
      check(job);
      const response=await send({op:'report',id:job.id,note,count:seen.size,done,failed,...extra});
      lastReport=Date.now();
      if (!response?.accepted) throw Error(response?.error || '任务已停止');
    }
    try {
      await report(job.kind==='scan'?'正在扫描':'正在取关');
      window.scrollTo(0,0);
      await observe(()=>cards().length,6000);
      let quiet=0;
      const start=Date.now();
      while(quiet<7 && Date.now()-start<45*60*1000) {
        check(job);
        const before=seen.size, rows=[];
        for(const cell of cards()) {
          check(job);
          const id=user(cell);
          if(!id || !cell.isConnected || !action(cell,'unfollow')) continue;
          if(job.kind==='scan') {
            if(!seen.has(id)) {seen.add(id);rows.push(summarize(cell,id));}
            if(seen.size>=job.settings.scanMaxUsers) break;
          } else {
            seen.add(id);
            if(!pending.has(id)) continue;
            const wait=lastAction-Date.now();
            if(wait>0) await pause(wait);
            check(job);
            if (!cell.isConnected || user(cell)!==id) continue;
            const ok=await unfollow(job,cell,id);
            pending.delete(id);
            const {delayMin,delayMax}=job.settings;
            lastAction=Date.now()+(delayMin+Math.random()*(delayMax-delayMin))*1000;
            if(ok) {done++; misses=0;} else {failed++; misses++;}
            await report(ok?'已取关 @'+id:'未确认 @'+id,{success:ok?id:undefined});
            if(!ok && document.querySelector('[role="dialog"],[role="alertdialog"],[data-testid="confirmationSheetDialog"]')) throw Error('请检查 X 的确认框，任务已暂停');
            if(misses>=3) throw Error('连续三次未确认结果，已暂停');
          }
        }
        if(rows.length) await report('正在扫描',{rows});
        else if(Date.now()-lastReport>15000) await report('正在查找账号');
        if(job.kind==='scan' ? seen.size>=job.settings.scanMaxUsers : pending.size===0) break;
        const offset=window.scrollY;
        window.scrollBy(0,Math.max(200,Math.floor(innerHeight*0.8)));
        const settle={fast:280,normal:520,careful:850}[job.settings.scanSpeed];
        await pause(settle);
        if (offset===window.scrollY && before===seen.size) {quiet++; await pause(400);}
        else quiet=0;
      }
      const note=job.kind==='scan' ? '已扫描 '+seen.size+' 人' :
        '已取关 '+done+' 人'+(failed?' · 未确认 '+failed+' 人':'')+(pending.size?' · 未找到 '+pending.size+' 人':'');
      await report(note,{finished:true});
    } catch(error) {
      await send({op:'report',id:job.id,finished:true,note:error.message,done,failed,count:seen.size}).catch(()=>{});
    } finally {if(active===job) active=null;}
  }
  async function wake() {
    if(active || claiming) return;
    claiming=true;
    try {
      if (!identity().owner) await observe(()=>identity().owner,8000);
      const reply=await send({op:'claim',protocol:2,...identity()});
      if(reply?.job) void run(reply.job);
    } catch {} finally {claiming=false;}
  }
  browser.runtime.onMessage.addListener((m,sender,reply)=>{
    if(m.op==='describe') reply({...identity(),protocol:2});
    else if(m.op==='wake') {reply({});setTimeout(wake,0);}
    else if(m.op==='cancel') {
      if(active?.id===m.id) {controller?.abort();active=null;}
      reply({});
    }
  });
  void wake();
})();
