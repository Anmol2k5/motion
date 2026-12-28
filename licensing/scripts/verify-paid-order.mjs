// Read-only reconciliation for an existing live purchase. No checkout,
// new activation, license mutation or logging of customer identifiers.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyLease } from '../lease.mjs';

export async function checkOrder(db, {orderId,storeId,variantId,deviceId,lease,publicKeys},
                                 apiToken, request=fetch, now=Math.floor(Date.now()/1000)) {
  if(typeof orderId!=='string'||!/^[1-9][0-9]{0,17}$/.test(orderId)||!apiToken||
     !Number.isSafeInteger(storeId)||storeId<1||!Number.isSafeInteger(variantId)||variantId<1)
    throw Error('Missing order configuration');
  const grant=verifyLease(lease,{deviceId,publicKeys,now});
  if(!grant.valid||grant.kind!=='paid')throw Error('Paid lease is invalid or expired');
  const response=await request('https://api.lemonsqueezy.com/v1/orders/'+orderId,{
    headers:{Accept:'application/vnd.api+json',Authorization:'Bearer '+apiToken},
    redirect:'error',signal:AbortSignal.timeout(15000)
  });
  if(!response.ok)throw Error('Merchant order lookup failed');
  const {data}=await response.json();
  const a=data?.attributes;
  if(data?.type!=='orders'||data.id!==orderId||a?.status!=='paid'||a.test_mode!==false||
     a.refunded!==false||a.refunded_amount!==0||!Number.isSafeInteger(a.total)||a.total<=0||
     a.store_id!==storeId||a.first_order_item?.variant_id!==variantId||
     a.first_order_item.test_mode!==false||!Number.isSafeInteger(a.customer_id)||a.customer_id<=0)
    throw Error('Not a matching paid live order');
  const match=db.prepare(`SELECT 1 FROM orders o
    JOIN purchase_claims c ON c.id=o.claim_id AND c.order_id=o.order_id AND c.license_id=o.license_id
    JOIN licenses l ON l.id=o.license_id
    JOIN activations d ON d.license_id=l.id
    WHERE o.order_id=? AND o.mode=0 AND o.store_id=? AND o.variant_id=? AND o.customer_id=?
      AND o.status='paid' AND l.kind='paid' AND l.status='active' AND l.id=?
      AND (l.expires_at IS NULL OR l.expires_at>=?)
      AND d.id=? AND d.device_id=? AND d.active=1 AND d.created_at<=? AND d.last_seen>=?
      AND EXISTS(SELECT 1 FROM webhook_events WHERE order_id=o.order_id AND event_name='order_created')`)
    .get(orderId,storeId,variantId,String(a.customer_id),grant.licenseId,grant.expiresAt,
         grant.activationId,deviceId,grant.issuedAt,grant.issuedAt);
  if(!match)throw Error('Payment, webhook, claim and active device do not match');
  return {livePayment:true,linkedClaim:true,activePaidLease:true,checkedAt:now};
}

function privateFile(path){
  const stat=lstatSync(path);
  if(!stat.isFile()||stat.size>16384||
    (process.platform!=='win32'&&((stat.mode&0o077)!==0||stat.uid!==process.getuid())))
    throw Error('Private input files required');
  return readFileSync(path,'utf8').trim();
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  let db;
  try{
    const env=process.env;
    if(env.NODE_ENV!=='production'||env.SM_LICENSE_LEMON_TEST_MODE!=='false'||!env.SM_LICENSE_DB)
      throw Error('Live environment required');
    const {orderId,deviceId,lease}=JSON.parse(privateFile(env.SM_ORDER_CHECK_FILE));
    const publicKeys=JSON.parse(readFileSync(env.SM_RELEASE_PUBLIC_KEYS,'utf8'));
    db=new DatabaseSync(env.SM_LICENSE_DB,{readOnly:true});
    console.log(JSON.stringify(await checkOrder(db,{orderId,deviceId,lease,publicKeys,
      storeId:Number(env.SM_LICENSE_LEMON_STORE_ID),variantId:Number(env.SM_LICENSE_LEMON_VARIANT_ID)},
      privateFile(env.SM_LEMON_API_TOKEN_FILE))));
  }catch{
    console.error('Live order validation failed. Check private inputs, merchant status and active entitlement.');
    process.exitCode=1;
  }finally{db?.close();}
}
