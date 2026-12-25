import {createHash} from "node:crypto";
import {get,put} from "@vercel/blob";
import {z} from "zod";

export const invoiceNumber=z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N}][\p{L}\p{N} ._/#–-]*$/u);
export const dispositionSchema=z.enum(["active","test","error"]);
export type Disposition=z.infer<typeof dispositionSchema>;
export const reasonSchema=z.string().trim().min(3).max(240).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
const auditEntry=z.object({disposition:dispositionSchema,reason:reasonSchema,changedAt:z.number().int().positive()}).strict();
const entry=z.object({invoice:invoiceNumber.nullable(),revision:z.uuid(),changedAt:z.number().int().positive(),
  audit:z.array(auditEntry).max(50).optional()}).strict();
const stored=z.record(z.string().regex(/^[a-f0-9]{64}$/),entry);
export type DocState=z.infer<typeof entry>;
export const stateKey=(id:string,date:string)=>createHash("sha256").update(JSON.stringify([id,date])).digest("hex");
const key=(month:string)=>"dodaci-system/owner-billing-v1/"+month+".json";
export const disposition=(row:DocState|undefined):Disposition=>row?.audit?.at(-1)?.disposition??"active";
export async function readDocMonth(month:string){
  const blob=await get(key(month),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(6000)});
  if(!blob)return {rows:{} as z.infer<typeof stored>,etag:null};
  if(blob.statusCode!==200||!blob.stream||blob.blob.size>800000)throw Error("Document state unavailable");
  return {rows:stored.parse(await new Response(blob.stream).json()),etag:blob.blob.etag};
}
export async function putDocMonth(month:string,rows:z.infer<typeof stored>,etag:string|null){
  const body=JSON.stringify(rows);
  if(Buffer.byteLength(body)>800000)throw Error("Document state limit");
  return put(key(month),body,{access:"private",allowOverwrite:!!etag,addRandomSuffix:false,
    ...(etag?{ifMatch:etag}:{}),contentType:"application/json",abortSignal:AbortSignal.timeout(6000)});
}
export async function docStates(docs:{id:string;date:string}[]){
  const months=new Map(await Promise.all([...new Set(docs.map(x=>x.date.slice(0,7)))].map(async m=>[m,(await readDocMonth(m)).rows] as const)));
  return (doc:{id:string;date:string})=>months.get(doc.date.slice(0,7))?.[stateKey(doc.id,doc.date)];
}
