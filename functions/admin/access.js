// Verify the actual Access JWT, never trust an email header or an unsigned claim.
const enc=new TextEncoder();
const from64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const parse=s=>JSON.parse(new TextDecoder().decode(from64(s)));
const fail=(status=403)=>new Response('Accès refusé. Retournez sur /admin/ pour vous connecter.',{status,headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'}});
export async function verifyAccess(token,env,send=fetch,now=Date.now()/1000){
 try{
  const issuer=env.HELENE_ACCESS_ISSUER,aud=env.HELENE_ACCESS_AUD,email=env.HELENE_ACCESS_EMAIL;
  if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer||'')||!aud||!email||typeof token!=='string'||token.length>12000)return false;
  let parts=token.split('.');if(parts.length!==3)return false;
  const [h,p,s]=parts,head=parse(h),claims=parse(p);
  if(head.alg!=='RS256'||typeof head.kid!=='string'||claims.iss!==issuer||!Array.isArray(claims.aud)||!claims.aud.includes(aud)||claims.email?.toLowerCase()!==email.toLowerCase()||!Number.isFinite(claims.exp)||claims.exp<=now||claims.nbf!==undefined&&(!Number.isFinite(claims.nbf)||claims.nbf>now+30))return false;
  const res=await send(issuer+'/cdn-cgi/access/certs',{redirect:'error'});if(!res.ok)return false;
  const jwk=(await res.json()).keys?.find(x=>x.kid===head.kid&&x.kty==='RSA');if(!jwk)return false;
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,from64(s),enc.encode(h+'.'+p));
 }catch{return false}
}
export function accessTokens(request){
 const header=request.headers.get('Cf-Access-Jwt-Assertion');
 const cookies=(request.headers.get('Cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('CF_Authorization=')).map(v=>v.slice('CF_Authorization='.length));
 return [...new Set([header,...cookies].filter(Boolean))];
}
export async function onRequest({request,env}){
 if(request.method!=='GET')return fail(405);
 const secret=env.HELENE_ADMIN_SECRET;
 if(typeof secret!=='string'||secret.length<32||new URL(request.url).hostname!=='helenebraids.com')return fail(503);
 let authorized=false;
 for(const token of accessTokens(request)){if(await verifyAccess(token,env)){authorized=true;break}}
 if(!authorized)return fail();
 const v=String(Date.now()+43200000),key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
 return new Response(null,{status:303,headers:{Location:'/admin/','Set-Cookie':'__Host-helene='+v+'.'+signature+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200','Cache-Control':'no-store'}});
}
