// Private, narrow machine-to-machine endpoint; no admin or payment credentials are shared.
const encoder=new TextEncoder();
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow'}});
async function same(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length>512||b.length<43)return false;const key=await crypto.subtle.importKey('raw',encoder.encode(b),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);const tag=await crypto.subtle.sign('HMAC',key,encoder.encode(b));return crypto.subtle.verify('HMAC',key,tag,encoder.encode(a))}
const dayInChicago=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export async function onRequest({request,env}){
 const u=new URL(request.url);if(u.hostname!=='helenebraids.com'||!env.BOOKING_DB||!env.HELENE_GOOGLE_SYNC_KEY)return reply({error:'Unavailable'},503);
 if(!await same(request.headers.get('Authorization')?.replace(/^Bearer /,''),env.HELENE_GOOGLE_SYNC_KEY))return reply({error:'Unauthorized'},401);
 try{const db=env.BOOKING_DB;
 if(request.method==='GET'){
 const rows=(await db.prepare("SELECT id,day,start,end,kind,status FROM appointments WHERE day>=? AND status!='cancelled' ORDER BY day,start LIMIT 4001").bind(dayInChicago()).all()).results;
 if(rows.length>4000)return reply({error:'Calendar limit reached'},503);
 const jobs=(await db.prepare("SELECT o.id AS job_id,o.event,o.recipient,a.id,a.day,a.start,a.end,a.name,a.email,a.service,a.deposit_cents,a.payment_state,a.source,a.status FROM google_notification_outbox o JOIN appointments a ON a.id=o.appointment_id WHERE o.delivered IS NULL ORDER BY o.id LIMIT 50").all()).results;
 return reply({day:dayInChicago(),rows,jobs});
 }
 if(request.method==='POST'){
 if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))return reply({error:'JSON required'},415);
 const raw=await request.text();if(raw.length>4096)return reply({error:'Too large'},413);let b;try{b=JSON.parse(raw)}catch{return reply({error:'Invalid JSON'},400)}
 if(!Array.isArray(b.ids)||b.ids.length>50||!b.ids.every(x=>Number.isSafeInteger(x)&&x>0))return reply({error:'Invalid IDs'},400);
 for(const id of new Set(b.ids))await db.prepare("UPDATE google_notification_outbox SET delivered=CURRENT_TIMESTAMP WHERE id=? AND delivered IS NULL").bind(id).run();
 return reply({ok:true});
 }
 return reply({error:'Method not allowed'},405);
 }catch{console.error('Google sync request failed');return reply({error:'Temporarily unavailable'},503)}
}
