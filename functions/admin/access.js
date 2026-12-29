// Verify the actual Access JWT, never trust an email header or an unsigned claim.
const enc=new TextEncoder();
const from64=s=>{const b=s.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(b.padEnd(Math.ceil(b.length/4)*4,'=')),c=>c.charCodeAt(0))};
const requestCerts=(url,options)=>globalThis.fetch(url,options);
const parse=s=>JSON.parse(new TextDecoder().decode(from64(s)));
const fail=(status=403,ref='')=>new Response('Accès refusé. Retournez sur /admin/ pour vous connecter.'+(ref?' (Référence '+ref+')':''),{status,headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'}});
export async function verifyAccess(token,env,send=requestCerts,now=Date.now()/1000,report=()=>{}){
 let stage='A11';
 try{
  const issuer=String(env.HELENE_ACCESS_ISSUER||'').trim(),aud=String(env.HELENE_ACCESS_AUD||'').trim(),email=String(env.HELENE_ACCESS_EMAIL||'').trim();
  const reject=reason=>{report(reason);return false};
  if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer||'')||!aud||!email||typeof token!=='string'||token.length>12000)return reject('A1');
  let parts=token.split('.');if(parts.length!==3)return reject('A2');
  const [h,p,s]=parts,head=parse(h),claims=parse(p);
  if(head.alg!=='RS256'||typeof head.kid!=='string')return reject('A2');
  if(claims.iss!==issuer)return reject('A3');
  if(!(Array.isArray(claims.aud)?claims.aud.includes(aud):claims.aud===aud))return reject('A4');
  if(typeof claims.email!=='string'||claims.email.toLowerCase()!==email.toLowerCase())return reject('A5');
  if(!Number.isFinite(claims.exp)||claims.exp<=now||claims.nbf!==undefined&&(!Number.isFinite(claims.nbf)||claims.nbf>now+30))return reject('A6');
  stage='A12';
  const res=await send(issuer+'/cdn-cgi/access/certs',{redirect:'manual'});if(!res.ok)return reject('A7');
  stage='A13';
  const jwk=(await res.json()).keys?.find(x=>x.kid===head.kid&&x.kty==='RSA');if(!jwk)return reject('A8');
  stage='A14';
  const key=await crypto.subtle.importKey('jwk',{kty:'RSA',n:jwk.n,e:jwk.e},{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  stage='A15';
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,from64(s),enc.encode(h+'.'+p))||reject('A9');
 }catch{report(stage);return false}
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
 let authorized=false,ref='A0';
 for(const token of accessTokens(request)){if(await verifyAccess(token,env,requestCerts,Date.now()/1000,reason=>{ref=reason})){authorized=true;break}}
 if(!authorized)return fail(403,ref);
 const v=String(Date.now()+43200000),key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
 return new Response(null,{status:303,headers:{Location:'/admin/','Set-Cookie':'__Host-helene='+v+'.'+signature+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200','Cache-Control':'no-store'}});
}
