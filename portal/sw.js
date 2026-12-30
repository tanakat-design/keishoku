importScripts('shared.js?v=events1');
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>e.waitUntil((async()=>{
  const devices=await portalDeviceStore('list');if(!devices.length)return;
  await Promise.all(devices.map(async d=>{
  try {
    const messages=await portalCall('inbox',d);
    for(const m of messages)await self.registration.showNotification(m.title,{body:m.body,tag:m.id,icon:'../assets/icon-192.png',data:{event:m.event||d.event||'osaka-existing',team:m.team,task:m.task}});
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
