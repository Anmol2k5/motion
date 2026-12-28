// Deliberately local-only development operator and purchase claim pages.
// No external JavaScript, browser storage, cookies, analytics, or automatic
// purchases. Production deployment/merchant account remains separately gated.
import { randomBytes } from 'node:crypto';

const styles=`
:root{color-scheme:dark;font:15px/1.45 system-ui,sans-serif;background:#111017;color:#f6f4ff}
body{max-width:720px;margin:3rem auto;padding:0 1.2rem}
main{background:#1c1b25;border:1px solid #3a354b;padding:1.6rem;border-radius:12px}
h1,h2{line-height:1.15}h1{font-size:1.7rem}h2{font-size:1.2rem}
small,p{color:#c7c2d4}label{display:block;margin:1rem 0;font-weight:600}
input:not([type=checkbox]),select,textarea{box-sizing:border-box;width:100%;background:#14121e;border:1px solid #625977;color:inherit;padding:.65rem;border-radius:6px;font:inherit;margin-top:.4rem}
button,a.button{background:#6b4ed2;color:white;border:0;border-radius:6px;padding:.7rem 1rem;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block;margin:.3rem .2rem .3rem 0}
button.secondary{background:#363245}button:disabled{opacity:.5;cursor:default}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#100f18;padding:1rem;min-height:3rem;border-radius:6px}
[hidden]{display:none!important}.notice{padding:.7rem;border-left:3px solid #a68aff;background:#292237}
`;
const commonScript=`
const q=id=>document.getElementById(id);
let busy=false;
const text=(id,value)=>{q(id).textContent=value;};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const secret=/^[A-Za-z0-9_-]{43}$/;
const license=/^SM1-[A-Za-z0-9_-]{43}$/;
async function post(path,body,auth){
 const headers={'content-type':'application/json','accept':'application/json'};
 if(auth)headers.authorization='Bearer '+auth;
 const abort=new AbortController();const timer=setTimeout(()=>abort.abort(),12000);
 try{
   const res=await fetch(path,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',signal:abort.signal});
   if(res.redirected||new URL(res.url).origin!==location.origin)throw new Error('Unexpected response');
   const bytes=await res.text();if(bytes.length>65536)throw new Error('Response too large');
   let result;try{result=JSON.parse(bytes);}catch{throw new Error('Invalid response');}
   if(!res.ok)throw new Error(typeof result?.error?.code==='string'&&/^[A-Z_]{1,60}$/.test(result.error.code)?result.error.code:'Request failed');
   return result;
 }finally{clearTimeout(timer);}
}
function announce(message){text('status',message);}
function lock(value){busy=value;for(const button of document.querySelectorAll('button[data-operation]'))button.disabled=value;}
`;
const operatorBody=`
<h1>StateMotion operator</h1>
<p class="notice">Local development only. Use synthetic test data. No real customer access, transactions or production deployment.</p>
<label for="token">Operator token (held in this field only)<input id="token" type="password" maxlength="128" autocomplete="off" spellcheck="false"></label>
<label for="action">Operation<select id="action">
<option value="inspect">License lookup / assigned devices</option><option value="order">Order lookup</option><option value="audit">Activity history</option>
<option value="issue">Issue verified entitlement</option><option value="update">Modify entitlement / revoke</option><option value="deactivate">Release a device</option><option value="recover">Rotate key / recovery</option>
</select></label>
<label id="license-field" for="license-id">License UUID<input id="license-id" maxlength="36" autocomplete="off"></label>
<label id="order-field" for="order-id" hidden>Provider order number<input id="order-id" inputmode="numeric" maxlength="18"></label>
<label id="activation-field" for="activation-id" hidden>Activation UUID<input id="activation-id" maxlength="36"></label>
<label id="limit-field" for="limit" hidden>Device limit (1–20)<input id="limit" type="number" min="1" max="20" step="1"></label>
<label id="expiry-field" for="expiry" hidden>Entitlement expiry (UTC Unix seconds; blank unchanged/default, 0 makes perpetual)<input id="expiry" type="number" min="0" step="1"></label>
<label id="status-field" for="license-status" hidden>Status<select id="license-status"><option value="">Unchanged</option><option>active</option><option>review</option><option>revoked</option></select></label>
<label id="audit-field" for="audit-before" hidden>Audit events before ID (blank latest 50)<input id="audit-before" type="number" min="1" step="1"></label>
<label id="review-field" hidden><input id="review" type="checkbox"> I verified the order/identity and reviewed authorization for this mutation.</label>
<button data-operation id="run">Run reviewed operation</button><button class="secondary" id="clear">Clear all fields and results</button>
<p id="status" role="status"></p><pre id="output" tabindex="0">No operation performed.</pre>
<p>Any issued or recovered key shown here is confidential. Deliver it only through an authorized private customer-support route. Do not put it in diagnostics or public files.</p>
`;
const operatorScript=`
const mutable=new Set(['issue','update','deactivate','recover']);
const visibility=()=>{
 const a=q('action').value;
 for(const [field,actions] of Object.entries({'license':['inspect','update','deactivate','recover'],'order':['order'],'activation':['deactivate'],'limit':['issue','update'],'expiry':['issue','update'],'status':['update'],'audit':['audit'],'review':['issue','update','deactivate','recover']}))
   q(field+'-field').hidden=!actions.includes(a);
 q('review').checked=false;text('output','No operation performed.');announce('');
};
q('action').addEventListener('change',visibility);visibility();
q('clear').addEventListener('click',()=>{
 if(busy)return;
 for(const id of ['token','license-id','order-id','activation-id','limit','expiry','audit-before'])q(id).value='';
 q('license-status').value='';visibility();announce('Cleared.');
});
q('run').addEventListener('click',async()=>{
 if(busy)return;const action=q('action').value,token=q('token').value;
 if(!/^[A-Za-z0-9_-]{43,128}$/.test(token)){announce('Enter the private operator token.');return;}
 const fields={};
 try{
   if(['inspect','update','deactivate','recover'].includes(action)){
     fields.licenseId=q('license-id').value.trim();if(!uuid.test(fields.licenseId))throw new Error('Enter a valid license UUID.');
   }
   if(action==='order'){
     fields.orderId=q('order-id').value.trim();if(!/^[1-9][0-9]{0,17}$/.test(fields.orderId))throw new Error('Enter a valid provider order number.');
   }
   if(action==='deactivate'){fields.activationId=q('activation-id').value.trim();if(!uuid.test(fields.activationId))throw new Error('Enter a valid activation UUID.');}
   if(action==='issue'||action==='update'){
     const limit=q('limit').value;if(limit){fields.deviceLimit=Number(limit);if(!Number.isSafeInteger(fields.deviceLimit)||fields.deviceLimit<1||fields.deviceLimit>20)throw new Error('Invalid device limit.');}
     const expiry=q('expiry').value;if(expiry){const n=Number(expiry);if(!Number.isSafeInteger(n)||n<0||n>253402300799)throw new Error('Invalid expiry.');fields.expiresAt=n===0?null:n;}
     if(action==='update'&&q('license-status').value)fields.status=q('license-status').value;
     if(action==='update'&&Object.keys(fields).length===1)throw new Error('Choose at least one change.');
   }
   if(action==='audit'&&q('audit-before').value){fields.beforeId=Number(q('audit-before').value);if(!Number.isSafeInteger(fields.beforeId)||fields.beforeId<1)throw new Error('Invalid audit cursor.');}
   if(mutable.has(action)&&(!q('review').checked||!confirm('Run this reviewed operator mutation?'))){announce('No change made.');return;}
 }catch(error){announce(error.message);return;}
 lock(true);text('output','');announce('Working…');
 try{const result=await post('/v1/admin/'+action,fields,token);text('output',JSON.stringify(result,null,2));announce('Service confirmed the operation.');}
 catch(error){announce('Operation not confirmed: '+error.message);}
 finally{q('review').checked=false;lock(false);}
});
window.addEventListener('pagehide',()=>{q('token').value='';text('output','');});
`;
const purchaseBody=`
<h1>StateMotion purchase and recovery</h1>
<p class="notice">Local test/sandbox purchase workflow. Starting a checkout does not create a license or charge a card. Do not make a real purchase from this development page.</p>
<h2>1. Prepare a checkout</h2>
<button data-operation id="begin">Prepare test checkout</button>
<a class="button" id="checkout" target="_blank" rel="noopener noreferrer" hidden>Open checkout</a>
<h2>2. Keep your private recovery code</h2>
<p>Copy this code to a private password manager, or retain this page. Never send the code to others. It is valid for 24 hours and is not a license key.</p>
<label for="claim-code">Private recovery code<textarea id="claim-code" rows="3" maxlength="80" autocomplete="off" spellcheck="false"></textarea></label>
<h2>3. Retrieve your license after verified payment</h2>
<button data-operation id="claim">Check payment and retrieve key</button><button id="erase" class="secondary">Clear private values</button>
<p id="status" role="status"></p>
<label for="license-key" id="license-field" hidden>License key<textarea id="license-key" rows="2" readonly spellcheck="false"></textarea></label>
<p>Activation: open StateMotion's License panel in a supported commercial Hybrid build, enter the purchase key and activate. For older supported native hosts use the standalone activation utility. Restart Premiere and Media Encoder after changing entitlement.</p>
`;
const purchaseScript=`
function clearKey(){q('license-field').hidden=true;q('license-key').value='';}
q('erase').addEventListener('click',()=>{
 if(busy)return;q('claim-code').value='';q('checkout').removeAttribute('href');q('checkout').hidden=true;clearKey();announce('Cleared.');
});
q('begin').addEventListener('click',async()=>{
 if(busy)return;
 if(q('claim-code').value&&!confirm('Start another checkout? Keep your previous private code first.'))return;
 lock(true);clearKey();q('checkout').hidden=true;announce('Preparing checkout…');
 try{
   const data=await post('/v1/checkout',{});
   if(!uuid.test(data.claimId)||!secret.test(data.claimSecret)||typeof data.checkoutUrl!=='string')throw new Error('Invalid checkout response');
   const url=new URL(data.checkoutUrl);
   if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!url.hostname.endsWith('.lemonsqueezy.com')||
      !/^\\/checkout\\/buy\\/[a-f0-9-]+$/.test(url.pathname)||url.searchParams.size!==1||
      url.searchParams.get('checkout[custom][statemotion_claim_id]')!==data.claimId||url.href.includes(data.claimSecret))
     throw new Error('Unexpected merchant URL');
   q('claim-code').value=data.claimId+'.'+data.claimSecret;
   q('checkout').href=url.href;q('checkout').hidden=false;announce('Checkout prepared. Keep the private recovery code before opening it.');
 }catch(error){announce('Checkout not confirmed: '+error.message);}
 finally{lock(false);}
});
q('claim').addEventListener('click',async()=>{
 if(busy)return;clearKey();
 const [claimId,claimSecret,...extra]=q('claim-code').value.trim().split('.');
 if(extra.length||!uuid.test(claimId||'')||!secret.test(claimSecret||'')){announce('Enter the private recovery code.');return;}
 lock(true);announce('Checking payment…');
 try{
   const result=await post('/v1/claim',{claimId,claimSecret});
   if(!license.test(result.licenseKey))throw new Error('Invalid license response');
   q('license-key').value=result.licenseKey;q('license-field').hidden=false;announce('Verified license is ready. Keep your key private.');
 }catch(error){announce(error.message==='PAYMENT_PENDING'?'The service has not verified payment yet. Retry after the signed merchant event arrives.':'License not issued: '+error.message);}
 finally{lock(false);}
});
window.addEventListener('pagehide',()=>{q('claim-code').value='';clearKey();});
`;

export function localPage(kind){
 if(!['operator','purchase'].includes(kind))throw new Error('Unsupported local page');
 const nonce=randomBytes(18).toString('base64');
 const body=kind==='operator'?operatorBody:purchaseBody;
 const script=commonScript+(kind==='operator'?operatorScript:purchaseScript);
 const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>StateMotion local '+kind+'</title><style nonce="'+nonce+'">'+styles+'</style><main>'+body+'</main><script nonce="'+nonce+'">'+script+'</script></html>';
 return {html,headers:{
   'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
   'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
   'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'",
 }};
}
