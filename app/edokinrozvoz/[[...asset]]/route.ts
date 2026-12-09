import type { NextRequest } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const ROOT = "/edokinrozvoz";
const END = Date.parse("2026-12-16T23:00:00+01:00");
const COOKIE = "edokin_guest_20261209";
const HASH = Buffer.from("17a82c2a2745c9ede12e02ba79c953a424482b4e883b8efe1248bd705d15c05c", "hex");
const assets: Record<string,string> = {
  "app.js":"text/javascript", "guest.js":"text/javascript", "catalog.js":"text/javascript",
  "modifiers.js":"text/javascript", "rules.js":"text/javascript", "style.css":"text/css",
};
const HEADER = {
  "Cache-Control":"private, no-store, max-age=0",
  "X-Robots-Tag":"noindex, nofollow, noarchive",
  "Referrer-Policy":"same-origin",
  "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://wolt-menu-images-cdn.wolt.com; connect-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
function ok(code?: string) {
  return typeof code === "string" && /^[A-Za-z0-9_-]{27}$/.test(code) &&
    timingSafeEqual(createHash("sha256").update(code).digest(), HASH);
}
const response = (body:string,status:number,type="text/html") =>
  new Response(body,{status,headers:{...HEADER,"Content-Type":type+"; charset=utf-8"}});
const gate = (state:"open"|"wrong"|"expired",status:number) =>
  response("<!doctype html><html lang=\"sk\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>EDOKIN · zákaznícka skúška</title><link href=\""+ROOT+"/gate.css\" rel=\"stylesheet\"></head><body><main><p class=\"brand\">EDO–KIN · CUBICON</p><h1>Zákaznícka skúška</h1>"+
  (state==="expired"?"<p>Platnosť tejto skúšky skončila.</p>":"<p>Vyskúšaj menu, košík a doručenie bez skutočnej objednávky alebo platby.</p><form action=\""+ROOT+"\" method=\"post\"><label for=\"code\">Prístupový kód</label><input id=\"code\" name=\"code\" type=\"password\" required maxlength=\"40\" autocapitalize=\"none\" spellcheck=\"false\" autocomplete=\"off\">"+(state==="wrong"?"<p role=\"alert\">Kód nesedí. Skontroluj ho a skús znova.</p>":"")+"<button>Otvoriť skúšku</button></form>")+
  "</main></body></html>",status);
const gateCSS = "body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8f2e7;color:#182335;font:16px/1.5 system-ui,sans-serif}main{box-sizing:border-box;width:min(92%,460px);padding:clamp(22px,6vw,42px);border:1px solid #e4d8c8;border-radius:22px;background:#fffaf0}h1{font-size:clamp(1.7rem,6vw,2.4rem);line-height:1.04;margin:.4rem 0 1rem}.brand{font-weight:850;font-size:.8rem;letter-spacing:.14em;color:#9b352a}form{display:grid;gap:.55rem;margin-top:1.35rem}label{font-weight:700}input,button{box-sizing:border-box;min-height:48px;border-radius:10px;font:inherit;width:100%;padding:.5rem .75rem}input{background:#fff;border:1px solid #776f65}button{border:0;background:#b13e32;color:#fff;font-weight:760;cursor:pointer}[role=alert]{color:#a12722;margin:0}";
type Context = { params: Promise<{asset?:string[]}> };

export async function GET(req:NextRequest,{params}:Context) {
  const part=(await params).asset??[];
  if(part.length===1 && part[0]==="gate.css") return response(gateCSS,200,"text/css");
  if(part.length>1 || part.length===1&&!Object.hasOwn(assets,part[0])) return response("Stránka sa nenašla.",404,"text/plain");
  if(Date.now()>=END) return part.length?response("Skúška skončila.",410,"text/plain"):gate("expired",410);
  if(!ok(req.cookies.get(COOKIE)?.value)) return part.length?response("Vyžaduje sa kód.",401,"text/plain"):gate("open",401);
  const name=part[0]??"index.html";
  return response(await readFile(join(process.cwd(),"lib","edokin-guest",name),"utf8"),200,assets[name]??"text/html");
}

export async function POST(req:NextRequest,{params}:Context) {
  if((await params).asset?.length) return response("Stránka sa nenašla.",404,"text/plain");
  if(Date.now()>=END) return gate("expired",410);
  const origin=req.headers.get("origin"), external=req.headers.get("host");
  const canonical=(process.env.NODE_ENV==="production"?"https://":"http://")+external;
  const sameBrowserOrigin=req.headers.get("sec-fetch-site")==="same-origin";
  const exactOrigin=!!origin && [req.nextUrl.origin,canonical].includes(origin);
  // Safari and in-app browsers can hide Origin on a form navigation.
  // Browser-provided same-origin fetch metadata is enough in that case, never cross-site.
  const allowed=exactOrigin || ((!origin||origin==="null") && sameBrowserOrigin);
  if(!allowed || req.headers.get("sec-fetch-site")==="cross-site") return response("Prístup nie je povolený.",403,"text/plain");
  if(!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return gate("wrong",400);
  const reader=req.body?.getReader();
  if(!reader)return gate("wrong",400);
  const decoder=new TextDecoder();let text="",length=0;
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;if((length+=value.length)>256){await reader.cancel();return gate("wrong",400);}text+=decoder.decode(value,{stream:true});}
  } catch {return gate("wrong",400);}
  const code=new URLSearchParams(text+decoder.decode()).get("code")?.trim();
  if(!ok(code)) return gate("wrong",401);
  const limit=Math.min(86400,Math.floor((END-Date.now())/1000));
  return new Response(null,{status:303,headers:{...HEADER, Location:ROOT,
    "Set-Cookie":COOKIE+"="+code+"; Path="+ROOT+"; Max-Age="+limit+"; HttpOnly; SameSite=Strict"+(process.env.NODE_ENV==="production"?"; Secure":"")}});
}
