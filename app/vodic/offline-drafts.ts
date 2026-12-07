"use client";

export type LocalSignature={png:string;delivered:number;free:number;ordered:number;updated:number};
const storeName="signed-drafts";
const database="tropic-rozvoz-offline-v1";
const retention=24*60*60*1000;
const front=(account:string)=>JSON.stringify(account)+"|";
export const signatureKey=(account:string,date:string,venue:string)=>front(account)+JSON.stringify([date,venue]);
let operations:Promise<unknown>=Promise.resolve();

function serialize<T>(work:()=>Promise<T>){
  const next=operations.then(work,work);
  operations=next.catch(()=>{});
  return next;
}
function openDatabase(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(Error("Local storage unavailable"));return;}
    const r=indexedDB.open(database,1);
    let expired=false;
    const timeout=setTimeout(()=>{expired=true;reject(Error("Local storage timed out"));},4000);
    r.onupgradeneeded=()=>{
      if(!r.result.objectStoreNames.contains(storeName))r.result.createObjectStore(storeName);
    };
    r.onsuccess=()=>{clearTimeout(timeout);if(expired)r.result.close();else resolve(r.result);};
    r.onerror=()=>{clearTimeout(timeout);reject(r.error??Error("Local storage unavailable"));};
    r.onblocked=()=>{clearTimeout(timeout);expired=true;reject(Error("Local storage is blocked"));};
  });
}
async function transaction<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore,done:(value:T)=>void)=>void){
  const db=await openDatabase();
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(storeName,mode);
      let value:T;
      const timeout=setTimeout(()=>{try{tx.abort();}catch{} reject(Error("Local storage timed out"));},4000);
      tx.oncomplete=()=>{clearTimeout(timeout);resolve(value);};
      tx.onabort=tx.onerror=()=>{clearTimeout(timeout);reject(tx.error??Error("Local storage unavailable"));};
      try{run(tx.objectStore(storeName),v=>{value=v;});}
      catch(e){clearTimeout(timeout);try{tx.abort();}catch{}reject(e);}
    });
  }finally{db.close();}
}
function valid(value:unknown):value is LocalSignature{
  const v=value as LocalSignature|null;
  return !!v&&typeof v.png==="string"&&v.png.length<=330000&&/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(v.png)&&
    Number.isInteger(v.delivered)&&v.delivered>=1&&v.delivered<=100000&&Number.isInteger(v.free)&&v.free>=0&&v.free<=v.delivered&&
    Number.isInteger(v.ordered)&&v.ordered>=0&&typeof v.updated==="number"&&v.updated<=Date.now()&&Date.now()-v.updated<=retention;
}
export function readOfflineDraft(key:string){
  return serialize(()=>transaction<LocalSignature|null>("readonly",(table,done)=>{
    const req=table.get(key);
    req.onsuccess=()=>done(valid(req.result)?req.result:null);
  }));
}
export function saveOfflineDraft(key:string,value:Omit<LocalSignature,"updated">){
  const draft={...value,updated:Date.now()};
  if(!valid(draft))return Promise.reject(Error("Invalid local signature"));
  return serialize(()=>transaction<void>("readwrite",table=>{table.put(draft,key);}));
}
export function removeOfflineDraft(key:string){
  return serialize(()=>transaction<void>("readwrite",table=>{table.delete(key);}));
}
export function purgeOfflineDrafts(account?:string){
  return serialize(()=>transaction<void>("readwrite",table=>{
    const scan=table.openCursor();
    scan.onsuccess=()=>{
      const item=scan.result;if(!item)return;
      if(!valid(item.value)||(account!==undefined&&typeof item.key==="string"&&item.key.startsWith(front(account))))
        item.delete();
      item.continue();
    };
  }));
}

export function offlineDraftKeys(keys:string[]){
  return serialize(()=>transaction<Set<string>>("readonly",(table,done)=>{
    const saved=new Set<string>();
    done(saved);
    for(const key of keys){
      const request=table.get(key);
      request.onsuccess=()=>{if(valid(request.result))saved.add(key);};
    }
  }));
}
