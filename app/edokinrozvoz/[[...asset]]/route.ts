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
const roles = { obsluha: "Obsluha", kurier: "Kuriér" } as const;
type Panel = keyof typeof roles;
const panelKey = (part:string[]):Panel|null => part.length===1 && Object.hasOwn(roles,part[0]) ? part[0] as Panel : null;
const previewCss = `
:root{color:#152544;background:#f8f6f1;font:16px/1.5 system-ui,sans-serif}
*{box-sizing:border-box}body{margin:0}a{color:inherit}a:focus-visible,summary:focus-visible{outline:3px solid #bf4a3b;outline-offset:3px}header{background:#152544;color:white}
.shell{max-width:68rem;margin:auto;padding:1.15rem clamp(1rem,4vw,2.4rem)}header .shell,.switch,.line,.chips{display:flex;align-items:center;gap:.7rem;flex-wrap:wrap}
header .shell{justify-content:space-between}.brand{font-weight:850;letter-spacing:.13em}.badge{color:#963d32;background:#fae3db;padding:.28rem .65rem;border-radius:.45rem;font-weight:750;font-size:.88rem}
.kicker{margin:1rem 0 0;color:#963d32;font-weight:760}h1{font-size:clamp(2rem,7vw,3.8rem);line-height:1.03;margin:.35rem 0 .65rem}
p{margin:.5rem 0}h2{font-size:1.3rem;margin:.75rem 0}.switch a,.pill{min-height:44px;display:inline-flex;align-items:center;border:1px solid #d5d9e3;border-radius:.65rem;padding:.45rem .75rem;text-decoration:none;background:white;font-weight:680}
.switch [aria-current=page]{background:#152544;color:white;border-color:#152544}
.hero{padding-block:.8rem 1.15rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:.9rem}
article,details{margin:.25rem 0 .8rem;background:white;border:1px solid #dedfe4;border-radius:.85rem;padding:1rem}
article h3{margin:.2rem 0}summary{cursor:pointer;min-height:44px;font-weight:750}.line{justify-content:space-between}.sub{color:#526079}.number{font-weight:850;background:#f3f4f7;border-radius:.45rem;padding:.2rem .48rem}
.tablet-grid article{display:flex;flex-direction:column;padding:0;overflow:hidden;min-height:17rem}
.order-strip{display:flex;align-items:center;justify-content:space-between;gap:.45rem;flex-wrap:wrap;padding:.65rem .85rem;color:white;font-size:.95rem;font-weight:750}.order-strip.pickup{background:#17664d}.order-strip.delivery{background:#233e84}
.order-core{padding:.75rem .85rem;flex:1}.order-foot{padding:.68rem .85rem;border-top:1px solid #e3e7ed;background:#f9fafb;display:flex;justify-content:space-between;align-items:center;gap:.6rem;flex-wrap:wrap;font-weight:750}
.order-core ul{list-style:none;padding:0}.order-core li{padding:.24rem 0}.order-core b{display:inline-block;min-width:2rem;color:#364667}.order-core .note{background:#fde8e4;color:#812a22;padding:.38rem .55rem;border-radius:.28rem}.order-strip .order-no{white-space:nowrap}
.green,.amber{font-weight:700;border-radius:.5rem;padding:.25rem .55rem}.green{color:#225240;background:#e1f3eb}.amber{color:#7a422d;background:#fff0dd}
ul{padding-left:1.25rem}.note{border-left:3px solid #bf4a3b;padding-left:.6rem}.disclaimer{font-size:.92rem;color:#526079;margin:1.15rem 0}
`;
const panelMarkup = (role:Panel) => {
 const staff=role==="obsluha";
 const switcher='<nav class="switch" aria-label="Ukážky"><a '+(staff?'aria-current="page" ':"")+'href="'+ROOT+'/obsluha">Obsluha</a><a '+(!staff?'aria-current="page" ':"")+'href="'+ROOT+'/kurier">Kuriér</a><a href="'+ROOT+'">Zákaznícke demo</a></nav>';
 const staffExample='<div class="chips"><span class="pill">3 aktívne</span><span class="pill">1 osobný odber</span><span class="pill">2 rozvozy</span></div><h2>Objednávky</h2><section class="grid tablet-grid" aria-label="Aktívne objednávky"><article><div class="order-strip delivery"><span>Rozvoz</span><span>Čaká na prijatie</span><strong class="order-no">#07</strong></div><div class="order-core"><ul><li><b>1×</b> Pho s hovädzím <p class="note"><strong>Poznámka:</strong> bez koriandra</p></li><li><b>1×</b> Gyoza</li></ul><p class="sub">Karlova Ves</p><p><strong>22,40 €</strong> · kartou u kuriéra</p></div><footer class="order-foot"><span>Nová</span><span class="sub">Účet v Storyous</span></footer></article><article><div class="order-strip pickup"><span>Osobný odber</span><span>15 min</span><strong class="order-no">#08</strong></div><div class="order-core"><ul><li><b>1×</b> Sushi set</li><li><b>1×</b> Edamame</li></ul><p><strong>24,90 €</strong></p></div><footer class="order-foot"><span>V príprave</span><span class="sub">Sushi · Výdaj</span></footer></article><article><div class="order-strip delivery"><span>Rozvoz</span><span>Hotové</span><strong class="order-no">#09</strong></div><div class="order-core"><ul><li><b>2×</b> Wok s kuracím</li></ul><p class="sub">Dlhé diely</p><p><strong>31,80 €</strong> · hotovosť u kuriéra</p></div><footer class="order-foot"><span>Pre kuriéra</span><span class="sub">Priložiť účet</span></footer></article></section>';
 const courierExample='<div class="chips"><span class="pill">1 čaká na prevzatie</span><span class="pill">1 na ceste</span></div><h2>Moje doručenia</h2><details open><summary><span class="number">#09</span> Dlhé diely · pripravené na prevzatie</summary><p>2× Wok s kuracím</p><p><strong>31,80 € · hotovosť</strong></p><p class="sub">Na prevádzke si zober vytlačený účet zo Storyous.</p></details><details><summary><span class="number">#06</span> Karlova Ves · na ceste</summary><p class="sub">Ukážková 12 (fiktívna adresa)</p><p>1× Sushi set, 1× Edamame</p><p><strong>24,90 € · karta pri doručení</strong></p></details>';
 return '<!doctype html><html lang="sk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>EDOKIN · '+roles[role]+'</title><link rel="stylesheet" href="'+ROOT+'/panel.css"></head><body><header><div class="shell"><span class="brand">EDO–KIN · CUBICON</span><span class="badge">IBA UKÁŽKA</span></div></header><main class="shell">'+switcher+'<div class="hero"><p class="kicker">'+(staff?'TABLET NA PREVÁDZKE':'VLASTNÝ ROZVOZ')+'</p><h1>'+roles[role]+'</h1><p class="sub">'+(staff?'Objednávky od prijatia až po odovzdanie kuriérovi.':'Čo vyzdvihnúť, kam doručiť a ako zákazník platí.')+'</p></div>'+(staff?staffExample:courierExample)+'<p class="disclaimer">Všetky objednávky sú vymyslené. Ukážka nič neodosiela, netlačí ani neprijíma platby.</p></main></body></html>';
};
const gate = (state:"open"|"wrong"|"expired",status:number,role:Panel|null=null) => {
  const heading=role?"Ukážka: "+roles[role]:"Zákaznícka skúška";
  const action=role?ROOT+"/"+role:ROOT;
  return response("<!doctype html><html lang=\"sk\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>EDOKIN · "+heading+"</title><link href=\""+ROOT+"/gate.css\" rel=\"stylesheet\"></head><body><main><p class=\"brand\">EDO–KIN · CUBICON</p><h1>"+heading+"</h1>"+
  (state==="expired"?"<p>Platnosť tejto skúšky skončila.</p>":"<p>"+(role?"Zadaj pôvodný prístupový kód. Ukážka obsahuje iba vymyslené objednávky.":"Vyskúšaj menu, košík a doručenie bez skutočnej objednávky alebo platby.")+"</p><form action=\""+action+"\" method=\"post\"><label for=\"code\">Prístupový kód</label><input id=\"code\" name=\"code\" type=\"password\" required maxlength=\"40\" autocapitalize=\"none\" spellcheck=\"false\" autocomplete=\"off\">"+(state==="wrong"?"<p role=\"alert\">Kód nesedí. Skontroluj ho a skús znova.</p>":"")+"<button>Otvoriť skúšku</button></form>")+
  "</main></body></html>",status);
};
const gateCSS = "body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8f2e7;color:#182335;font:16px/1.5 system-ui,sans-serif}main{box-sizing:border-box;width:min(92%,460px);padding:clamp(22px,6vw,42px);border:1px solid #e4d8c8;border-radius:22px;background:#fffaf0}h1{font-size:clamp(1.7rem,6vw,2.4rem);line-height:1.04;margin:.4rem 0 1rem}.brand{font-weight:850;font-size:.8rem;letter-spacing:.14em;color:#9b352a}form{display:grid;gap:.55rem;margin-top:1.35rem}label{font-weight:700}input,button{box-sizing:border-box;min-height:48px;border-radius:10px;font:inherit;width:100%;padding:.5rem .75rem}input{background:#fff;border:1px solid #776f65}button{border:0;background:#b13e32;color:#fff;font-weight:760;cursor:pointer}[role=alert]{color:#a12722;margin:0}";
type Context = { params: Promise<{asset?:string[]}> };

export async function GET(req:NextRequest,{params}:Context) {
  const part=(await params).asset??[];
  if(part.length===1 && part[0]==="gate.css") return response(gateCSS,200,"text/css");
  const role=panelKey(part);
  if(part.length===1 && part[0]==="panel.css") {
    if(Date.now()>=END)return response("Skúška skončila.",410,"text/plain");
    return ok(req.cookies.get(COOKIE)?.value)?response(previewCss,200,"text/css"):response("Vyžaduje sa kód.",401,"text/plain");
  }
  if(!role && (part.length>1 || part.length===1&&!Object.hasOwn(assets,part[0]))) return response("Stránka sa nenašla.",404,"text/plain");
  if(Date.now()>=END) return part.length&&!role?response("Skúška skončila.",410,"text/plain"):gate("expired",410,role);
  if(!ok(req.cookies.get(COOKIE)?.value)) return part.length&&!role?response("Vyžaduje sa kód.",401,"text/plain"):gate("open",401,role);
  if(role)return response(panelMarkup(role),200);
  const name=part[0]??"index.html";
  return response(await readFile(join(process.cwd(),"lib","edokin-guest",name),"utf8"),200,assets[name]??"text/html");
}

export async function POST(req:NextRequest,{params}:Context) {
  const part=(await params).asset??[], role=panelKey(part);
  if(part.length&&!role) return response("Stránka sa nenašla.",404,"text/plain");
  if(Date.now()>=END) return gate("expired",410,role);
  const origin=req.headers.get("origin"), external=req.headers.get("host");
  const canonical=(process.env.NODE_ENV==="production"?"https://":"http://")+external;
  const sameBrowserOrigin=req.headers.get("sec-fetch-site")==="same-origin";
  const exactOrigin=!!origin && [req.nextUrl.origin,canonical].includes(origin);
  // Safari and in-app browsers can hide Origin on a form navigation.
  // Browser-provided same-origin fetch metadata is enough in that case, never cross-site.
  const allowed=exactOrigin || ((!origin||origin==="null") && sameBrowserOrigin);
  if(!allowed || req.headers.get("sec-fetch-site")==="cross-site") return response("Prístup nie je povolený.",403,"text/plain");
  if(!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return gate("wrong",400,role);
  const reader=req.body?.getReader();
  if(!reader)return gate("wrong",400,role);
  const decoder=new TextDecoder();let text="",length=0;
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;if((length+=value.length)>256){await reader.cancel();return gate("wrong",400,role);}text+=decoder.decode(value,{stream:true});}
  } catch {return gate("wrong",400,role);}
  const code=new URLSearchParams(text+decoder.decode()).get("code")?.trim();
  if(!ok(code)) return gate("wrong",401,role);
  const limit=Math.min(86400,Math.floor((END-Date.now())/1000));
  return new Response(null,{status:303,headers:{...HEADER, Location:role?ROOT+"/"+role:ROOT,
    "Set-Cookie":COOKIE+"="+code+"; Path="+ROOT+"; Max-Age="+limit+"; HttpOnly; SameSite=Strict"+(process.env.NODE_ENV==="production"?"; Secure":"")}});
}
