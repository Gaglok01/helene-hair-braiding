import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequest} from '../functions/api/booking.js';
import {paymentConfig,deposit,verifyWebhook} from '../functions/api/square-payment.js';
import {catalog} from '../functions/api/catalog.js';
const envBase={HELENE_ADMIN_SECRET:'x'.repeat(40),BOOKING_LIVE:'sandbox',SQUARE_PAYMENT_ENV:'sandbox',SQUARE_APPLICATION_ID:'fake-app',SQUARE_LOCATION_ID:'fake-location',SQUARE_PAYMENT_ACCESS_TOKEN:'fake-token',SQUARE_WEBHOOK_SIGNATURE_KEY:'fake-key',SQUARE_WEBHOOK_URL:'https://example.com/api/booking?action=square-webhook',SQUARE_DEPOSIT_CENTS:'2500'};
function db(){let store=new DatabaseSync(':memory:');for(let file of ['0001_booking','0002_square_payments'])store.exec(readFileSync(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8'));return {prepare(sql){return {bind(...args){return {first:async()=>store.prepare(sql).get(...args),all:async()=>({results:store.prepare(sql).all(...args)}),run:async()=>({meta:store.prepare(sql).run(...args)})}}}},store}}
function req(action,body,cookie){return new Request('https://example.com/api/booking?action='+action,body?{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)}:{})}
const v=catalog.services[0].variations[0],data=()=>({id:crypto.randomUUID(),day:'2027-01-04',start:540,service:v.id,name:'Test User',phone:'5551234567',email:'test@example.com',deposit:2500,token:'fake-card-token'});
test('payment config does not guess deposit',()=>{assert.equal(paymentConfig({...envBase,SQUARE_DEPOSIT_CENTS:''}),null);assert.equal(deposit(paymentConfig(envBase),v),2500);assert.equal(deposit(paymentConfig({...envBase,SQUARE_DEPOSIT_CENTS:'',SQUARE_DEPOSIT_PERCENT:'10'}),v),2250)});
test('paid, duplicate, overlapping, phone, decline, uncertainty and signed event',async()=>{
 const database=db(),env={...envBase,BOOKING_DB:database};
 const call=(a,b,c)=>onRequest({request:req(a,b,c),env});
 let count=0,mode='COMPLETED',last;const saved=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{assert.match(url,/connect.squareupsandbox.com/);if(opts.method==='POST'){count++;last=JSON.parse(opts.body);if(mode==='unknown')throw Error('network');if(mode==='declined')return Response.json({errors:[{category:'PAYMENT_METHOD_ERROR',code:'CARD_DECLINED'}]},{status:400})}return Response.json({payment:{id:'payment-'+last.idempotency_key,location_id:'fake-location',reference_id:last.reference_id,amount_money:last.amount_money,status:mode}})};
 try{
 let b=data();let r=await call('book',b);assert.equal(r.status,201);assert.equal((await r.json()).payment,'paid');assert.equal(count,1);
 assert.equal((await (await call('book',b)).json()).payment,'paid');assert.equal(count,1);
 assert.equal((await call('book',data())).status,409);assert.equal(count,1);
 let login=await call('login',{password:env.HELENE_ADMIN_SECRET}),cookie=login.headers.get('Set-Cookie').split(';')[0];
 let phone={...data(),day:'2027-01-05'};assert.equal((await call('phone-book',phone)).status,401);
 assert.equal((await call('phone-book',phone,cookie)).status,201);assert.equal(count,1);
 mode='declined';let fail={...data(),day:'2027-01-06'};assert.equal((await (await call('book',fail)).json()).payment,'failed');
 mode='unknown';let uncertain={...data(),day:'2027-01-06'};assert.equal((await (await call('book',uncertain)).json()).payment,'processing');
 assert.equal((await call('change',{id:uncertain.id,status:'cancelled'},cookie)).status,409);assert.equal((await call('book',{...data(),day:'2027-01-06'})).status,409);
 mode='COMPLETED';let event=JSON.stringify({type:'payment.updated',data:{object:{payment:{id:'payment-'+uncertain.id}}}}), enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.SQUARE_WEBHOOK_SIGNATURE_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']),signature=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(env.SQUARE_WEBHOOK_URL+event)))));
 const webhook=sig=>onRequest({request:new Request(env.SQUARE_WEBHOOK_URL,{method:'POST',headers:{'x-square-hmacsha256-signature':sig},body:event}),env});
 assert.equal((await webhook('bad')).status,403);assert.equal((await webhook(signature)).status,200);
 assert.equal(database.store.prepare('SELECT status FROM appointments WHERE id=?').get(uncertain.id).status,'confirmed');
 }finally{globalThis.fetch=saved}
});
