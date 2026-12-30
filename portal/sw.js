importScripts('shared.js?v=events1');
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
async function playInOpenPortal(event,member){
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const target=windows.find(c=>c.focused&&c.visibilityState==='visible'&&new URL(c.url).pathname.startsWith(new URL(self.registration.scope).pathname)&&new URL(c.url).searchParams.get('event')===event);
  if(!target)return false;
  return new Promise(resolve=>{
    const channel=new MessageChannel();
    const finish=value=>{clearTimeout(timer);channel.port1.close();resolve(value);};
    const timer=setTimeout(()=>finish(false),650);
    channel.port1.onmessage=e=>finish(e.data===true);
    try{target.postMessage({kind:'taskTone',event,member},[channel.port2]);}catch{finish(false);}
  });
}
self.addEventListener('push',e=>e.waitUntil((async()=>{
  const devices=await portalDeviceStore('list');if(!devices.length)return;
  await Promise.all(devices.map(async d=>{
  try {
    const messages=await portalCall('inbox',d);
    for(const m of messages){
      const event=m.event||d.event||'osaka-existing';
      const phase=m.id.endsWith(':due')?'予定':m.id.endsWith(':start')?'開始':'完了';
      const played=await playInOpenPortal(event,d.member);
      await self.registration.showNotification('【タスク'+phase+'】'+m.title,{body:m.body,tag:m.id,
        icon:'./jopt-osaka-192.png',...(played?{silent:true}:{vibrate:[90,70,90,70,200]}),data:{event,team:m.team,task:m.task}});
    }
    if(messages.length)await portalCall('ack',{...d,ids:messages.map(m=>m.id)});
  } catch(err) {
    await self.registration.showNotification('サービスポータル',{body:'ポータルを開いて最新のタスクを確認してください。',tag:'portal-sync',icon:'../assets/icon-192.png'});
  }
  }));
})()));
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const data=e.notification.data||{},url=new URL('./',self.registration.scope);
  if(data.event)url.searchParams.set('event',data.event);
  if(data.team)url.searchParams.set('team',data.team);
  if(data.task)url.searchParams.set('task',data.task);
  e.waitUntil((async()=>{
    for(const client of await self.clients.matchAll({type:'window'})){
      if(new URL(client.url).pathname.startsWith(new URL(self.registration.scope).pathname)){await client.navigate(url.href);await client.focus();return;}
    }
    await self.clients.openWindow(url.href);
  })());
});
