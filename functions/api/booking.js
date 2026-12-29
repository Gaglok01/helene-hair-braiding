import {catalog} from './catalog.js';
import {paymentConfig,deposit,squareCall,settle,verifyWebhook} from './square-payment.js';
const zone='America/Chicago';
const variations=new Map(catalog.services.flatMap(s=>s.variations.filter(v=>v.bookable && v.durationMs>0 && v.durationMs<=86400000).map(v=>[v.id,{...v,label:s.name+' — '+v.name,minutes:Math.ceil(v.durationMs/60000)}])));
const response=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const bad=(message,status=400)=>Object.assign(new Error(message),{status});
const clean=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const currentMinute=()=>{let p=new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());return Number(p.find(x=>x.type==='hour').value)*60+Number(p.find(x=>x.type==='minute').value)};
export function hours(day){let wd=new Date(day+'T00:00:00Z').getUTCDay();return wd===0?[0,0]:wd===6?[480,1320]:[540,1020]}
export function slots(day,duration,rows,nowDay=today(),minute=currentMinute()){
 if(!validDay(day)||day<nowDay)return [];
 let [start,end]=hours(day),out=[];
 for(let i=start;i+duration<=end;i+=15)if((day!==nowDay||i>minute)&&!rows.some(r=>r.start<i+duration&&r.end>i))out.push(i);
 return out;
}
const utf8=new TextEncoder();
async function sign(secret,value){let key=await crypto.subtle.importKey('raw',utf8.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,utf8.encode(value))),b=>b.toString(16).padStart(2,'0')).join('')}
async function equal(secret,a,b){return (await sign(secret,a))===(await sign(secret,b))}
async function auth(req,secret){let c=(req.headers.get('Cookie')||'').match(/(?:^|;\s*)__Host-helene=([^;]+)/)?.[1]||'';let [v,s]=c.split('.');return /^\d+$/.test(v||'')&&Number(v)>Date.now()&&Number(v)<=Date.now()+86400000&&await equal(secret,s||'',await sign(secret,v))}
const cookie=value=>'__Host-helene='+value+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+(value?'43200':'0');
async function active(db,day){return (await db.prepare("SELECT start,end FROM appointments WHERE day=? AND status!='cancelled'").bind(day).all()).results}
async function insert(db,r){await db.prepare('INSERT INTO appointments(id,day,start,end,kind,status,source,name,phone,email,service,price) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(r.id,r.day,r.start,r.end,r.kind,r.status,r.source,r.name,r.phone,r.email,r.service,r.price).run()}
// Google receives only occupied intervals, never client names, phone numbers or email.
export function calendarFeed(rows,now=new Date()){
 const stamp=now.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Helene Hair Braiding//Private Busy Calendar//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:Helene Hair Braiding','X-WR-TIMEZONE:America/Chicago'];
 const time=(day,min)=>{let d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+Math.floor(min/1440));let n=min%1440;return d.toISOString().slice(0,10).replace(/-/g,'')+'T'+String(Math.floor(n/60)).padStart(2,'0')+String(n%60).padStart(2,'0')+'00'};
 // Convert Chicago wall-clock time to UTC using its actual DST offset.
 const utc=(day,min)=>{let raw=time(day,min),target=Date.UTC(+raw.slice(0,4),+raw.slice(4,6)-1,+raw.slice(6,8),+raw.slice(9,11),+raw.slice(11,13));let ms=target;for(let i=0;i<3;i++){let f=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms));let q=Object.fromEntries(f.map(x=>[x.type,x.value]));let local=Date.UTC(+q.year,+q.month-1,+q.day,+q.hour,+q.minute);ms+=target-local}return new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')};
 for(let r of rows){if(!validDay(r.day)||!Number.isInteger(r.start)||!Number.isInteger(r.end)||r.start<0||r.end>1440||r.end<=r.start||!/^[-a-zA-Z0-9_]{1,200}$/.test(r.id))continue;lines.push('BEGIN:VEVENT','UID:'+r.id+'@helenebraids.com','DTSTAMP:'+stamp,'DTSTART:'+utc(r.day,r.start),'DTEND:'+utc(r.day,r.end),'SUMMARY:'+(r.kind==='block'?'Indisponible':'Rendez-vous'),'CLASS:PRIVATE','TRANSP:OPAQUE','END:VEVENT')}
 return lines.concat('END:VCALENDAR','').join('\r\n')
}

export async function onRequest({request,env}){
 try{
 const url=new URL(request.url), action=url.searchParams.get('action')||'', db=env.BOOKING_DB, secret=env.HELENE_ADMIN_SECRET;
 if(!db||typeof secret!=='string'||secret.length<32)return response({error:'Booking is not configured yet.'},503);
 if(request.method!=='GET'&&request.method!=='POST')return response({error:'Method not allowed'},405);
 const post=request.method==='POST', admin=await auth(request,secret), config=paymentConfig(env), live=env.BOOKING_LIVE==='yes'&&!!config&&config.mode==='production' || env.BOOKING_LIVE==='sandbox'&&config?.mode==='sandbox';
 if(action==='square-webhook'&&post){
  if(!config)return response({error:'Not configured'},503);
  let raw=await request.text();if(raw.length>262144||!await verifyWebhook(config,raw,request.headers.get('x-square-hmacsha256-signature')))return response({error:'Invalid signature'},403);
  let event=JSON.parse(raw);if(['payment.created','payment.updated'].includes(event.type)){
   let id=event.data?.object?.payment?.id;
   if(id){let {status,data}=await squareCall(config,'payments/'+encodeURIComponent(id));if(status!==200)return response({error:'Retry'},503);await settle(db,config,data.payment)}
  }
  return response({ok:true});
 }
 if(action==='payment-status'&&!post){
  let id=url.searchParams.get('id');if(!/^[0-9a-f-]{36}$/.test(id||''))throw bad('Invalid reference.');
  let r=await db.prepare("SELECT payment_state FROM appointments WHERE id=? AND source='web'").bind(id).first();
  if(!r)throw bad('Unknown reference',404);return response({payment:r.payment_state});
 }
 let b={};
 if(post){if(request.headers.get('Origin')!==url.origin)return response({error:'Invalid origin'},403);if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))return response({error:'JSON required'},415);let raw=await request.text();if(raw.length>8192)return response({error:'Request too large'},413);try{b=JSON.parse(raw);if(!b||typeof b!=='object'||Array.isArray(b))throw Error()}catch{return response({error:'Invalid JSON'},400)}}
 if(action==='login'&&post){if(!await equal(secret,clean(b.password,256),secret))return response({error:'Invalid password'},401);let v=String(Date.now()+43200000);return response({ok:true},200,{'Set-Cookie':cookie(v+'.'+await sign(secret,v))})}
 if(action==='logout'&&post)return response({ok:true},200,{'Set-Cookie':cookie('')});
 if(action==='session'&&!post)return response({authenticated:!!admin,live,today:today(),emailLogin:!!(env.HELENE_ACCESS_ISSUER&&env.HELENE_ACCESS_AUD&&env.HELENE_ACCESS_EMAIL)&&url.hostname==='helenebraids.com'});
 if(action==='calendar-link'&&!post){if(!admin)throw bad('Sign in required',401);let key=await sign(secret,'calendar-feed-v1');return response({url:url.origin+'/api/booking?action=calendar-feed&key='+key})}
 if(action==='calendar-feed'&&!post){
  if(!await equal(secret,url.searchParams.get('key')||'',await sign(secret,'calendar-feed-v1')))throw bad('Not found',404);
  let rows=(await db.prepare("SELECT id,day,start,end,kind,status FROM appointments WHERE day>=? AND status!='cancelled' ORDER BY day,start LIMIT 4000").bind(today()).all()).results;
  return new Response(calendarFeed(rows),{headers:{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'}});
 }
 if(action==='availability'&&!post){
 if(!live&&!admin)return response({error:'Online booking is not open yet. Please contact Helene.'},503);
 let day=url.searchParams.get('day'),v=variations.get(url.searchParams.get('service'));
 if(!validDay(day)||!v)throw bad('Choose a valid date and service.');
 let amount=deposit(config,v);
 if(!admin&&(!live||amount===null))throw bad('Online payment is unavailable for this service. Please contact Helene.',503);
 return response({slots:slots(day,v.minutes,await active(db,day)),duration:v.minutes,deposit:amount,...(live&&amount!==null?{payment:{app:config.app,location:config.location,mode:config.mode}}:{})});
 }
 if((action==='book'||action==='phone-book')&&post){
 const manual=action==='phone-book';
 if(manual&&!admin)throw bad('Sign in required',401);
 if(!manual&&!live)throw bad('Online booking is not open yet.',503);
 let day=b.day,start=b.start,v=variations.get(b.service),name=clean(b.name,100),phone=clean(b.phone,40),email=clean(b.email,150);
 if(!validDay(day)||!v||!Number.isInteger(start)||!name||!phone||(!manual&&!email)||!/^\+?[\d() .-]{7,40}$/.test(phone)||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw bad('Check date, service, name and phone.');
 let id=manual?crypto.randomUUID():b.id, amount=manual?0:deposit(config,v);
 if(!manual){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id||'')||typeof b.token!=='string'||b.token.length<1||b.token.length>512||amount===null||b.deposit!==amount)throw bad('Payment details changed. Refresh and try again.');
  let old=await db.prepare("SELECT payment_state FROM appointments WHERE id=? AND source='web'").bind(id).first();if(old)return response({id,payment:old.payment_state});
 }
 if(!slots(day,v.minutes,await active(db,day)).includes(start))throw bad('This time is no longer available.',409);
 if(manual){await insert(db,{id,day,start,end:start+v.minutes,kind:'booking',status:'confirmed',source:'phone',name,phone,email,service:v.label,price:v.price||'Quote'});return response({id,status:'confirmed'},201)}
 // A single atomic insertion reserves the interval BEFORE any processor request.
 try{await db.prepare("INSERT INTO appointments(id,day,start,end,kind,status,source,name,phone,email,service,price,deposit_cents,payment_state) VALUES(?,?,?,?,'booking','pending','web',?,?,?,?,?,?,'processing')").bind(id,day,start,start+v.minutes,name,phone,email,v.label,v.price||'Quote',amount).run()}catch(e){let old=await db.prepare("SELECT payment_state FROM appointments WHERE id=? AND source='web'").bind(id).first();if(old)return response({id,payment:old.payment_state});throw e}
 try{
  const {status,data}=await squareCall(config,'payments',{source_id:b.token,idempotency_key:id,reference_id:id,location_id:config.location,amount_money:{amount,currency:'USD'},autocomplete:true});
  if(data.payment)await settle(db,config,data.payment);
  else if(status===400&&Array.isArray(data.errors)&&data.errors.length&&data.errors.every(x=>x.category==='PAYMENT_METHOD_ERROR'))await db.prepare("UPDATE appointments SET payment_state='failed',status='cancelled' WHERE id=? AND payment_state='processing' AND square_payment_id IS NULL").bind(id).run();
 }catch{/* Uncertain payment remains blocked; webhook reconciliation is authoritative. */}
 let row=await db.prepare("SELECT payment_state FROM appointments WHERE id=?").bind(id).first();
 return response({id,payment:row.payment_state},201);
 }
 if(!admin)return response({error:'Sign in required'},401);
 if(action==='agenda'&&!post){let day=url.searchParams.get('day');if(!validDay(day))throw bad('Invalid date');let rows=(await db.prepare("SELECT * FROM appointments WHERE day=? AND status!='cancelled' ORDER BY start").bind(day).all()).results;return response({rows})}
 if(action==='month'&&!post){let m=url.searchParams.get('month');if(!validDay(m+'-01'))throw bad('Invalid month');let rows=(await db.prepare("SELECT day,kind,COUNT(*) count FROM appointments WHERE day LIKE ? AND status!='cancelled' GROUP BY day,kind").bind(m+'-%').all()).results;return response({rows})}
 if(action==='block'&&post){let {day,start,end}=b;if(!validDay(day)||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>1440||start>=end)throw bad('Invalid interval.');let id=crypto.randomUUID();await insert(db,{id,day,start,end,kind:'block',status:'blocked',source:'admin',name:'',phone:'',email:'',service:'',price:''});return response({id},201)}
 if(action==='change'&&post){if(b.status!=='cancelled'||typeof b.id!=='string')throw bad('Invalid action');let r=await db.prepare("UPDATE appointments SET status='cancelled' WHERE id=? AND status!='cancelled' AND payment_state!='processing'").bind(b.id).run();if(!r.meta.changes)throw bad('Appointment not found or payment still being verified.',409);return response({ok:true})}
 return response({error:'Not found'},404);
 }catch(e){if(String(e.message).includes('SLOT_CONFLICT'))return response({error:'This time overlaps an existing appointment or block.'},409);if(e.status)return response({error:e.message},e.status);console.error('Booking request failed');return response({error:'Booking temporarily unavailable.'},503)}
}
