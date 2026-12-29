import {test} from 'node:test';
import assert from 'node:assert/strict';
import {slots,hours,onRequest} from '../functions/api/booking.js';
test('opening hours, duration, overlap, bad date',()=>{
 assert.deepEqual(hours('2027-01-03'),[0,0]);
 assert.equal(slots('2027-01-04',180,[],'2027-01-01',0)[0],540);
 assert.equal(slots('2027-01-04',180,[],'2027-01-01',0).at(-1),840);
 assert.equal(slots('2027-01-04',180,[{start:600,end:900}],'2027-01-01',0).length,0);
 assert.equal(slots('2027-02-30',60,[],'2027-01-01',0).length,0);
 assert.equal(slots('2027-01-04',60,[{start:0,end:1440}],'2027-01-01',0).length,0);
});
const req=(action,body)=>new Request('https://example.com/api/booking?action='+action,body?{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify(body)}:{});
test('missing binding fails closed, admin and public protected',async()=>{
 assert.equal((await onRequest({request:req('agenda'),env:{}})).status,503);
 const env={BOOKING_DB:{},HELENE_ADMIN_SECRET:'a'.repeat(40)};
 assert.equal((await onRequest({request:req('agenda'),env})).status,401);
 assert.equal((await onRequest({request:req('availability'),env})).status,503);
 assert.equal((await onRequest({request:req('login',{password:'wrong'}),env})).status,401);
 let login=await onRequest({request:req('login',{password:env.HELENE_ADMIN_SECRET}),env});
 assert.equal(login.status,200);assert.match(login.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
 let session=new Request('https://example.com/api/booking?action=session',{headers:{Cookie:login.headers.get('Set-Cookie').split(';')[0]}});
 assert.equal((await (await onRequest({request:session,env})).json()).authenticated,true);
});
