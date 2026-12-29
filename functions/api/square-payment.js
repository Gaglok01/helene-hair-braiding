// Square is the payment processor only. The booking database owns availability.
export function paymentConfig(env){
 const mode=env.SQUARE_PAYMENT_ENV, app=env.SQUARE_APPLICATION_ID, location=env.SQUARE_LOCATION_ID;
 const token=env.SQUARE_PAYMENT_ACCESS_TOKEN, signature=env.SQUARE_WEBHOOK_SIGNATURE_KEY, webhook=env.SQUARE_WEBHOOK_URL;
 if(!['sandbox','production'].includes(mode)||!app||!location||!token||!signature||!webhook)return null;
 let fixed=env.SQUARE_DEPOSIT_CENTS, percent=env.SQUARE_DEPOSIT_PERCENT, byService=env.SQUARE_DEPOSIT_BY_SERVICE;
 if([fixed,percent,byService].filter(Boolean).length!==1)return null;
 let amount;
 if(fixed){if(!/^\d+$/.test(fixed)||Number(fixed)<1||Number(fixed)>1000000)return null;amount=()=>Number(fixed)}
 if(percent){if(!/^\d+(\.\d{1,2})?$/.test(percent)||Number(percent)<=0||Number(percent)>100)return null;amount=v=>Math.round(v.amount*Number(percent)/100)}
 if(byService){let map;try{map=JSON.parse(byService)}catch{return null}if(!map||typeof map!=='object'||Array.isArray(map))return null;amount=v=>map[v.id]}
 return {mode,app,location,token,signature,webhook,amount,base:mode==='production'?'https://connect.squareup.com':'https://connect.squareupsandbox.com'};
}
export function deposit(config,v){
 if(!config||!v||v.currency!=='USD')return null;
 const n=config.amount(v);
 return Number.isSafeInteger(n)&&n>0&&n<=1000000&&(!Number.isFinite(v.amount)||v.amount===0||n<=v.amount)?n:null;
}
export async function squareCall(config,path,body,send=fetch){
 const res=await send(config.base+'/v2/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json','Square-Version':'2025-10-16'},...(body?{body:JSON.stringify(body)}:{})});
 return {status:res.status,data:await res.json()};
}
export async function settle(db,config,p){
 if(!p||p.location_id!==config.location||typeof p.reference_id!=='string'||typeof p.id!=='string')return false;
 let row=await db.prepare("SELECT id,deposit_cents,payment_state,square_payment_id FROM appointments WHERE id=? AND source='web'").bind(p.reference_id).first();
 if(!row||row.deposit_cents!==p.amount_money?.amount||p.amount_money?.currency!=='USD'||(row.square_payment_id&&row.square_payment_id!==p.id))return false;
 if(row.payment_state!=='processing')return true; // Never undo a terminal booking state because of a delayed event.
 if(p.status==='COMPLETED'){
  await db.prepare("UPDATE appointments SET payment_state='paid',status='confirmed',square_payment_id=? WHERE id=? AND payment_state='processing'").bind(p.id,row.id).run();
 }else if(['FAILED','CANCELED'].includes(p.status)){
  await db.prepare("UPDATE appointments SET payment_state='failed',status='cancelled',square_payment_id=? WHERE id=? AND payment_state='processing'").bind(p.id,row.id).run();
 }else{
  await db.prepare("UPDATE appointments SET square_payment_id=? WHERE id=? AND payment_state='processing'").bind(p.id,row.id).run();
 }
 return true;
}
export async function verifyWebhook(config,raw,signature){
 if(!signature||!config)return false;
 let bytes;try{bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0))}catch{return false}
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(config.signature),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 return crypto.subtle.verify('HMAC',key,bytes,enc.encode(config.webhook+raw));
}
