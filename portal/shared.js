const PORTAL_ENDPOINT = 'https://script.google.com/macros/s/AKfycbzCLMde4qTOdRf06XvaUvqnHq3iKx6n3T_NXuQj_73kWVgeTVVCr8uoy8agzA7cvcSlNw/exec';
async function portalCall(action,data={}) {
  const result=await fetch(PORTAL_ENDPOINT,{method:'POST',cache:'no-store',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({fn:'portal',args:[{...data,action}]})});
  if(!result.ok)throw Error('通信できませんでした。再度お試しください。');
  const reply=await result.json();if(!reply.ok)throw Error(reply.error||'処理を完了できませんでした。');return reply.result;
}
function portalDeviceStore(mode, value, event){
  const slot=(!event||event==='osaka-existing')?'current':'event:'+event;
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('osaka-portal-device-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('device');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('device',mode==='read'||mode==='list'?'readonly':'readwrite'),s=tx.objectStore('device');
      const op=mode==='list'?s.getAll():mode==='read'?s.get(slot):mode==='clear'?s.delete(slot):s.put(value,slot);
      tx.oncomplete=()=>{db.close();resolve(op.result);};
      tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||new Error('通知設定を保存できません。'));};
    };
  });
}
