import {guestRequest, nextStage} from "./guest.js";
import {RULES} from "./rules.js";
import {MODIFIERS,PHO_WITH_SIDES} from "./modifiers.js";
import {sections} from "./catalog.js";
const groups=[["all","Všetko"],["favorites","♥ Moje obľúbené"],["sushi","Sushi"],["soups","Polievky"],["hot","Wok a rezance"],["small","Predjedlá a prílohy"],["vegan","Vegan"],["drinks","Nápoje"],["extra","Extra"]];
const $=s=>document.querySelector(s), menu=sections.flatMap(c=>c.items.map(x=>({...x,section:c.title,group:c.group})));
const items=new Map(menu.map(x=>[x.id,x]));
const highlights=["Futomaki losos v tempure","Gyoza Zeleninová","Ramen hovädzí flank"].map(n=>menu.find(x=>x.name===n)).filter(Boolean);
const storedKey="edokin-external-example-cart-v1",sendKey="edokin-external-example-pending-v1";
const esc=s=>String(s??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
const normalize=s=>s.toLocaleLowerCase("sk").normalize("NFD").replace(/\p{Diacritic}/gu,"").trim();
const euro=new Intl.NumberFormat("sk-SK",{style:"currency",currency:"EUR"});
const clock=new Intl.DateTimeFormat("sk-SK",{timeZone:"Europe/Bratislava",hour:"2-digit",minute:"2-digit"});
const money=n=>euro.format(n/100);
const countText=n=>n===1?"1 položka":n>1&&n<5?n+" položky":n+" položiek";
const cart=new Map(), dialog=$("#order");
const modifierDialog=document.createElement("dialog");
modifierDialog.className="customer-order modifier-dialog";
modifierDialog.setAttribute("aria-labelledby","modifier-title");
document.body.append(modifierDialog);
let modifierDraft=null,modifierInvoker=null;
const noteDialog=document.createElement("dialog");
noteDialog.className="customer-order note-dialog";
noteDialog.setAttribute("aria-labelledby","dish-note-title");
document.body.append(noteDialog);
let noteDraft=null;
const tidyNote=text=>text.normalize("NFC").replace(/\s+/gu," ").trim();

const modifiersFor=id=>Object.hasOwn(MODIFIERS,id)?MODIFIERS[id]:[];
const cleanOptions=(id,list=[])=>Array.isArray(list)&&new Set(list).size===list.length&&list.every(option=>modifiersFor(id).some(x=>x.id===option))?[...list].sort():null;
const variantKey=(id,options=[],note="")=>encodeURIComponent(JSON.stringify(note?[id,...options,{note}]:[id,...options]));
const dishCount=id=>[...cart.values()].reduce((sum,line)=>sum+(line.id===id?line.n:0),0);
const cartTuple=({id,n,options,note=""})=>note?[id,n,options,note]:options.length?[id,n,options]:[id,n];
const readTuple=p=>{
 if(!Array.isArray(p)||(p.length<2||p.length>4)||!items.has(p[0])||!Number.isSafeInteger(p[1])||p[1]<=0||p[1]>30)return null;
 const options=cleanOptions(p[0],p[2]);
 const raw=p.length===4?p[3]:"";
 const note=typeof raw==="string"&&raw.length<=RULES.lineNoteLimit?tidyNote(raw):null;
 return options&&note!==null&&note.length<=RULES.lineNoteLimit?{id:p[0],n:p[1],options,note}:null;
};
const prefsKey="edokin-external-example-prefs-v1", favoritesKey="edokin-external-example-favorites-v1", repeatKey="edokin-external-example-last-v1";
const readLocal=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const writeLocal=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{}};
const storedPrefs=readLocal(prefsKey,{}), savedFavorites=readLocal(favoritesKey,[]);
const favorites=new Set((Array.isArray(savedFavorites)?savedFavorites:[]).filter(id=>items.has(id)));
let fulfillment=storedPrefs.fulfillment==="delivery"?"delivery":"pickup",zoneId=RULES.zones.some(x=>x.id===storedPrefs.zoneId)?storedPrefs.zoneId:"",address=RULES.addresses.includes(storedPrefs.address)?storedPrefs.address:"";
let redeem=storedPrefs.redeem===true, loyalty=null, loyaltyLoading=false;
let quoteKey="",quote=null,quoteError="",quoteBusy=false,quoteSeq=0,quoteCheckedAt=0;
const quoteSelection=()=>JSON.stringify([fulfillment,fulfillment==="delivery"?zoneId:"",fulfillment==="delivery"?address:""]);
const activeQuote=()=>quoteKey===quoteSelection()?quote:null;
const zone=()=>RULES.zones.find(x=>x.id===zoneId);
const deliveryFee=()=>zone()?(activeQuote()?.fee??zone().fee):0;
const deliveryMinimum=()=>zone()?(activeQuote()?.minimum??zone().minimum):0;
const balance=()=>loyalty?.balance??0;
const rewardPoints=()=>loyalty?.points??RULES.reward.points;
const discountValue=()=>loyalty?.discount??RULES.reward.cents;
const canRedeem=()=>!!loyalty&&balance()>=rewardPoints()&&turnover()>=discountValue();
const totals=()=>{
 const subtotal=turnover(), fee=fulfillment==="delivery"?deliveryFee():0, discount=redeem&&canRedeem()?discountValue():0;
 return {subtotal,fee,discount,total:subtotal+fee-discount};
};
const validFulfillment=()=>{
 const offer=activeQuote();
 return fulfillment==="pickup"?offer?.eligible!==false:!!(zone()&&address&&offer?.eligible&&turnover()>=deliveryMinimum());
};
const earnedPreview=()=>Math.floor((turnover()-totals().discount)/100);
const historyOrders=()=>Array.isArray(loyalty?.history)?loyalty.history:[];
const lastCart=()=>{const current=historyOrders().find(o=>o.status!=="cancelled")?.lines??[];const saved=readLocal(repeatKey,[]);return current.some(x=>items.has(x.id))?current.map(x=>Array.isArray(x.modifiers)&&x.modifiers.length?[x.id,x.qty,x.modifiers.map(option=>option.id)]:[x.id,x.qty]):Array.isArray(saved)?saved:[]};
const pairsForCheckout=()=>[...cart.values()].sort((a,b)=>{
 const first=a.id<b.id?-1:a.id>b.id?1:0;
 if(first)return first;
 const x=a.options.join(","),y=b.options.join(",");
 return x<y?-1:x>y?1:(a.note??"")<(b.note??"")?-1:(a.note??"")>(b.note??"")?1:0;
}).map(cartTuple);
const choicesForCheckout=()=>({fulfillment,redeem,...(fulfillment==="delivery"?{delivery:{zone:zoneId,address}}:{})});
const currentFingerprint=()=>JSON.stringify([pairsForCheckout(),choicesForCheckout()]);
const pendingMatch=()=>requestAttempt?.fingerprint===currentFingerprint();
const submitAllowed=()=>cart.size>0&&cart.size<=30&&!submitting&&revision!==null&&(pendingMatch()||(!hasSold()&&!paused()&&validFulfillment()&&(!redeem||canRedeem())));

let group="all",query="", confirmed=null, trackId=location.hash.match(/^#objednavka=([a-f0-9]{48})$/)?.[1]??null;
let overrides=new Map(),revision=null,pauseUntil=0,submitting=false,menuLoading=false,tracking=false,orderError="",requestAttempt=null,cartUpdated=false;
try{
  const pairs=JSON.parse(localStorage.getItem(storedKey)||"[]");
  if(Array.isArray(pairs))for(const p of pairs.slice(0,30)){
   let line=readTuple(p);
   if(!line&&Array.isArray(p)&&p.length>=3&&Array.isArray(p[2])){
    const available=p[2].filter(id=>modifiersFor(p[0]).some(option=>option.id===id));
    line=readTuple(p.length===4?[p[0],p[1],available,p[3]]:[p[0],p[1],available]);
    if(line)cartUpdated=true;
   }
   if(line&&dishCount(line.id)+line.n<=30){
    const key=variantKey(line.id,line.options,line.note);
    cart.set(key,{...line,n:line.n+(cart.get(key)?.n??0)});
   }
  }
  requestAttempt=JSON.parse(sessionStorage.getItem(sendKey)||"null");
}catch{}
const req=guestRequest;
const current=id=>overrides.get(id);
const price=id=>current(id)?.cents??items.get(id).cents;
const sold=id=>!!current(id)?.sold;
const extraPrice=(id,options)=>modifiersFor(id).reduce((sum,option)=>sum+(options.includes(option.id)?option.cents:0),0);
const variantPrice=(id,options)=>price(id)+extraPrice(id,options);
const modifierNames=(id,options)=>modifiersFor(id).filter(option=>options.includes(option.id)).map(option=>option.label);
const turnover=()=>[...cart.values()].reduce((a,{id,n,options})=>a+variantPrice(id,options)*n,0);
const pieceCount=()=>[...cart.values()].reduce((a,{n})=>a+n,0);
const announce=s=>{$("#announce").textContent=s};
const paused=()=>pauseUntil>Date.now();
function pauseRender(){
 const banner=$("#pause-notice"),active=paused();
 banner.hidden=!active;
 banner.textContent=active?"Príjem nových objednávok je pozastavený do "+clock.format(pauseUntil)+". Košík zostáva uložený.":"";
}
const hasSold=()=>[...cart.values()].some(line=>sold(line.id));
$("#hero-photo").src=(highlights[0]??menu[0]).image;
function replaceKeepingFocus(target,html){
 const active=document.activeElement;
 const key=active&&target.contains(active)?active.getAttribute("data-focus"):null;
 target.innerHTML=html;
 if(key)Array.from(target.querySelectorAll("[data-focus]")).find(el=>el.getAttribute("data-focus")===key)?.focus({preventScroll:true});
}
function quoteContent(){
 if(fulfillment==="delivery"&&(!zone()||!address))return {type:"quiet",body:"Vyber zónu aj skúšobnú adresu a ukážeme ti odhad doručenia."};
 const offer=activeQuote();
 if(!offer)return quoteError?{type:"warning",body:`Odhad sa nepodarilo overiť. <button data-quote-refresh type="button" class="quote-link">Skúsiť znova</button>${fulfillment==="delivery"?' <button data-mode="pickup" type="button" class="quote-link">Prepnúť na osobný odber</button>':""}`}:{type:"quiet",body:"Overujeme orientačný čas…"};
 const range=Number.isInteger(offer.earliestMinutes)&&offer.earliestMinutes>0&&Number.isInteger(offer.latestMinutes)&&offer.latestMinutes>=offer.earliestMinutes
   ?(offer.earliestMinutes===offer.latestMinutes?String(offer.earliestMinutes):offer.earliestMinutes+"–"+offer.latestMinutes)+" min":"";
 const quotedPause=Number(offer.pauseUntil)>Date.now();
 const label=fulfillment==="delivery"?"Odhad doručenia":"Odhad vyzdvihnutia";
 const estimate=range?`<strong>${label}: ${range}</strong>`:"";
 const note=offer.eligible?(offer.busy?(fulfillment==="delivery"?"Viac objednávok pred tebou. Skús osobný odber.":"Príprava teraz trvá dlhšie."):""):esc(offer.reason||"Tento spôsob prevzatia teraz nie je dostupný.");
 const tips=quotedPause?"Odhad zahŕňa čakanie. Počkaj na obnovenie príjmu objednávok.":fulfillment==="delivery"&&(!offer.eligible||offer.busy)?'<button data-mode="pickup" type="button" class="quote-link">Pozrieť osobný odber</button>':"";
 return {type:!offer.eligible||offer.busy?"warning":"live",body:[estimate,note,tips,range?"Len simulácia, nie rezervovaný čas.":""].filter(Boolean).map(x=>`<span>${x}</span>`).join("")};
}
function quoteBlock(){
 const {type,body}=quoteContent();
 return `<div class="quote-box" role="status" aria-atomic="true" data-quote-output data-quote-type="${type}">${body}</div>`;
}
function refreshQuoteUI(financialChange=false){
 const {type,body}=quoteContent();
 for(const target of document.querySelectorAll("[data-quote-output]")){
  if(target.dataset.quoteType!==type)target.dataset.quoteType=type;
  if(target.innerHTML!==body)target.innerHTML=body;
 }
 if(financialChange){serviceRender();basketRender();}
 else{
  // Do not tear down the native selector while an estimate is returning.
  const submit=$("#simulate");if(submit)submit.disabled=!submitAllowed();
 }
}
async function loadQuote(force=false){
 const key=quoteSelection(), changed=quoteKey!==key;
 if(!changed&&(quoteBusy||!force&&Date.now()-quoteCheckedAt<12000))return;
 if(changed){quoteKey=key;quote=null;quoteError="";}
 const seq=++quoteSeq, mode=fulfillment;
 quoteBusy=false;
 if(mode==="delivery"&&(!zone()||!address)){refreshQuoteUI();return;}
 quoteBusy=true;
 if(force&&!quote)quoteError="";
 refreshQuoteUI();
 const params=new URLSearchParams({fulfillment:mode});
 if(mode==="delivery"){params.set("zoneId",zoneId);params.set("address",address);}
 const financialBefore=[deliveryFee(),deliveryMinimum()].join(":");
 try{
  const fresh=await req("/api/quote?"+params.toString());
  if(seq!==quoteSeq||key!==quoteSelection())return;
  if(fresh.fulfillment!==mode||typeof fresh.eligible!=="boolean")throw Error("Neplatný odhad.");
  quote=fresh;quoteError="";
 }catch{
  if(seq!==quoteSeq||key!==quoteSelection())return;
  quote=null;quoteError="unavailable";
 }finally{
  if(seq===quoteSeq&&key===quoteSelection()){
   quoteBusy=false;quoteCheckedAt=Date.now();
   refreshQuoteUI(financialBefore!==[deliveryFee(),deliveryMinimum()].join(":"));
  }
 }
}
function controls(){
 const button=(mode,label)=>`<button type="button" data-mode="${mode}" data-focus="mode-${mode}" aria-pressed="${fulfillment===mode}" ${submitting?"disabled":""}>${label}</button>`;
 const options=(xs,value)=>xs.map(([id,label])=>`<option value="${esc(id)}" ${id===value?"selected":""}>${esc(label)}</option>`).join("");
 return `<div class="mode-switch" role="group" aria-label="Spôsob prevzatia">${button("pickup","Osobný odber")}${button("delivery","Doručenie domov")}</div>
 ${fulfillment==="pickup"?'<p class="hint service-hint"><strong>EDO–KIN Cubicon</strong> · Staré Grunty 24, Bratislava</p>':`<div class="demo-selects"><label>Zóna<select data-zone data-focus="zone" ${submitting?"disabled":""}><option value="">Vyber zónu</option>${options(RULES.zones.map(z=>[z.id,z.label]),zoneId)}</select></label><label>Skúšobná adresa<select data-address data-focus="address" ${submitting?"disabled":""}><option value="">Vyber adresu</option>${options(RULES.addresses.map(a=>[a,a]),address)}</select></label></div>
 <p class="hint service-hint">${zone()?`Rozvoz ${money(deliveryFee())} · minimum za jedlá ${money(deliveryMinimum())} pred zľavou.`:"Vyber zónu, aby sa zobrazila cena rozvozu a minimum."} Iba vymyslené adresy, nikam sa nedoručuje.</p>`}${quoteBlock()}`;
}
function serviceRender(){
 replaceKeepingFocus($("#service-options"),`<p class="eyebrow"><span></span> NA MIESTE AJ DOMA</p><h2>Ako si dáš jedlo?</h2>${controls()}`);
}
function rewardsRender(){
 const target=$("#rewards");
 replaceKeepingFocus(target,`<p class="eyebrow"><span></span> EDO–KIN ODMENY</p><h2>${loyalty?`${balance()} bodov`:"Skúšobné odmeny"}</h2>
 ${loyalty?`<progress value="${Math.min(balance(),rewardPoints())}" max="${rewardPoints()}" aria-label="Body potrebné na zľavu"></progress><p>${balance()>=rewardPoints()?`V košíku máš nárok na zľavu ${money(discountValue())}.`:`Do zľavy ${money(discountValue())} ti chýba ${rewardPoints()-balance()} bodov.`}</p>`:"<p>Zostatok bodov sa zatiaľ nepodarilo načítať.</p>"}
 <p class="hint">1 bod za celé 1 € za jedlá po zľave, bez rozvozu. Body sa pripíšu po dokončení objednávky. ${rewardPoints()} bodov = ${money(discountValue())} zľava.</p>
 ${lastCart().length?`<button class="cartbtn" data-repeat data-focus="repeat" type="button" ${submitting?"disabled":""}>Zopakovať posledný košík</button>`:""}
 ${historyOrders().length?`<details class="order-history" ${target.querySelector("details[open]")?"open":""}><summary>Posledné objednávky</summary><ul>${historyOrders().filter(o=>/^[a-f0-9]{48}$/.test(o.token)).slice(0,5).map(o=>`<li><a href="#objednavka=${o.token}" data-history="${o.token}" data-focus="history-${o.token}">${esc(o.ref)}</a><span>${esc(stageStatus(o))} · ${money(o.total)}</span></li>`).join("")}</ul></details>`:""}`);
}
async function loadLoyalty(){
 if(loyaltyLoading)return;
 loyaltyLoading=true;
 try{
  const fresh=await req("/api/loyalty");
  if(JSON.stringify(loyalty)!==JSON.stringify(fresh)){loyalty=fresh;rewardsRender();basketRender();}
 }catch{}finally{loyaltyLoading=false}
}
function pricing(o=totals(),mode=fulfillment){
 return `<dl class="price-list"><div><dt>Jedlá</dt><dd>${money(o.subtotal??o.total)}</dd></div>
 ${mode==="delivery"?`<div><dt>Rozvoz</dt><dd>${o.zone===undefined&&!zone()?"Podľa zóny":money(o.fee||0)}</dd></div>`:""}
 <div><dt>Zľava za body</dt><dd>${o.discount?"−"+money(o.discount):money(0)}</dd></div>
 <div class="subtotal"><dt>Spolu</dt><dd>${money(o.total)}</dd></div></dl>`;
}
function groupsRender(){
  $("#groups").innerHTML=groups.map(([id,label])=>`<button class="chip" data-group="${id}" type="button" aria-pressed="${group===id}">${label}</button>`).join("");
}
function card(x,featured=false){
  const v=current(x.id);
  return `<article class="card ${v?.sold?"sold":""}"><div class="food-frame"><img src="${esc(x.image)}" alt="${esc(x.name)}" ${featured?"":"loading=lazy"} width="560" height="395" decoding="async" referrerpolicy="no-referrer"><button class="favorite" type="button" data-favorite="${x.id}" aria-pressed="${favorites.has(x.id)}" aria-label="Obľúbené: ${esc(x.name)}">${favorites.has(x.id)?"♥":"♡"}</button></div>
  <div class="card-copy"><h3>${esc(x.name)}</h3><p class="portion">${esc(x.portion)}</p>
  ${PHO_WITH_SIDES.includes(x.id)?'<p class="hint pho-sides">Chilli a limetka sú v cene.</p>':""}
  ${v?.allergens?`<p class="allergen">Alergény (údaj zadaný v skúške): ${esc(v.allergens)}</p>`:""}
  <div class="card-foot"><strong>${money(price(x.id))}</strong>${v?.sold?'<span class="sold-badge">Vypredané</span>':modifiersFor(x.id).length?`<button class="modifier-open" type="button" data-modifier="${x.id}" data-focus="mod-${x.id}" aria-label="Prispôsobiť: ${esc(x.name)}">Upraviť <span aria-hidden="true">+</span></button>`:`<button class="add" type="button" data-id="${x.id}" data-change="1" aria-label="Pridať: ${esc(x.name)}">+</button>`}</div></div></article>`;
}
const matches=(x,c)=>!query||normalize(x.name+" "+c.title).includes(query);
function menuRender(){
  const categories=sections.filter(c=>group==="all"||group==="favorites"||c.group===group).map(c=>({...c,items:c.items.filter(x=>matches(x,c)&&(group!=="favorites"||favorites.has(x.id)))})).filter(c=>c.items.length);
  const total=categories.reduce((n,c)=>n+c.items.length,0);
  $("#menu-count").textContent=countText(total);
  const featured=group==="all"&&!query&&highlights.length?`<section class="menu-section"><h3 class="section-title">Tipy z menu</h3><div class="cards">${highlights.map(x=>card(x,true)).join("")}</div></section>`:"";
  $("#catalog").innerHTML=featured+(total?categories.map(c=>`<section class="menu-section" aria-label="${esc(c.title)}"><h3 class="section-title">${esc(c.title)} <small>${c.items.length}</small></h3><div class="cards">${c.items.map(x=>card(x)).join("")}</div></section>`).join(""):`<p class="empty">${group==="favorites"&&!query?"Ťukni na srdiečko pri jedle a nájdeš ho tu nabudúce.":"Nenašli sme žiadne jedlo. Skús iný názov alebo kategóriu Všetko."}</p>`);
}
function lines(){
 if(!cart.size)return '<p class="empty">Košík je prázdny. Pridaj niečo z menu.</p>';
 return `<ul class="order-lines">${[...cart].map(([key,{id,n,options,note}])=>{
  const x=items.get(id),names=modifierNames(id,options), description=(names.length?", "+names.join(", "):"")+(note?", poznámka: "+note:"");
  return `<li><div><b>${esc(x.name)}</b>${names.length?`<small class="modifier-summary">${esc(names.join(" · "))}</small>`:""}<small>${sold(id)?"Vypredané, odober z košíka":money(variantPrice(id,options)*n)}</small>
   ${note?`<small class="cart-food-note"><strong>Poznámka:</strong> ${esc(note)}</small>`:""}
   ${!sold(id)?`<button class="dish-note-edit cartbtn" data-dish-note="${esc(key)}" data-focus="note-${esc(key)}" type="button" aria-label="${note?"Upraviť poznámku":"Pridať poznámku"}: ${esc(x.name+description)}">${note?"Upraviť poznámku":"Pridať poznámku"}</button>`:""}
   ${!sold(id)&&modifiersFor(id).length?`<button class="modifier-edit" data-edit-variant="${esc(key)}" data-focus="edit-${esc(key)}" type="button" aria-label="Upraviť príplatky: ${esc(x.name+description)}">Upraviť príplatky</button>`:""}</div>
   <div class="qty"><button data-focus="qty-${esc(key)}-minus" data-line="${esc(key)}" data-change="-1" type="button" aria-label="Odobrať: ${esc(x.name+description)}">−</button><span>${n}</span><button data-focus="qty-${esc(key)}-plus" data-line="${esc(key)}" data-change="1" type="button" aria-label="Pridať: ${esc(x.name+description)}" ${dishCount(id)>=30||sold(id)?"disabled":""}>+</button></div></li>`;
 }).join("")}</ul>`;
}
function orderItems(o,open=false){
 return Array.isArray(o.lines)&&o.lines.length?`<details class="order-summary" ${open?"open":""}><summary>Zobraziť objednané jedlá</summary><ul>${o.lines.map(line=>`<li><b>${Number(line.qty)} × ${esc(line.name)}</b>${Array.isArray(line.modifiers)&&line.modifiers.length?`<small>${esc(line.modifiers.map(option=>option.label).join(" · "))}</small>`:""}${line.note?`<small class="cart-food-note"><strong>Poznámka:</strong> ${esc(line.note)}</small>`:""}</li>`).join("")}</ul></details>`:"";
}
function basketRender(){
 const total=money(totals().total),count=pieceCount();
 replaceKeepingFocus($("#side-items"),lines());$("#side-prices").innerHTML=pricing();$("#mobile-total").textContent=total;$("#top-count").textContent=count;
 $("#mobile-count").textContent=count?"Košík · "+countText(count):"Otvoriť košík";$("#review-btn").disabled=!count;
 if(dialog.open)dialogRender();
}
const deliveryMode=o=>o.fulfillment==="delivery";
function stageStatus(o){
 return {cancelled:"Zrušená",new:"Čaká na prijatie",accepted:"V príprave",ready:deliveryMode(o)?"Čaká na vodiča":"Pripravená na odber",collected:"Prevzatá",out:"Na ceste",delivered:"Doručená"}[o.status]??"Stav sa overuje";
}
function statusCopy(o){
 if(o.status==="cancelled")return '<p class="track-cancelled"><strong>Objednávka bola zrušená.</strong> Použité body sú späť.</p>';
 const delivery=deliveryMode(o);
 const messages={new:"Skúšobná objednávka čaká na prijatie.",accepted:"Obsluha objednávku prijala. Pripravuje sa.",ready:delivery?"Jedlo je hotové a čaká na vodiča.":"Jedlo je pripravené na vyzdvihnutie.",collected:"Objednávka je označená ako prevzatá.",out:"Vodič má objednávku a je na ceste.",delivered:"Objednávka je označená ako doručená."};
 const stages=delivery?[["new","Prijatá systémom"],["accepted","V príprave"],["ready","Pripravená"],["out","Na ceste"],["delivered","Doručená"]]:[["new","Prijatá systémom"],["accepted","V príprave"],["ready","Na vyzdvihnutie"],["collected","Prevzatá"]];
 const currentStage=stages.findIndex(([stage])=>stage===o.status);
 const range=Array.isArray(o.deliveryWindow)&&o.deliveryWindow.length===2&&o.deliveryWindow.every(Number.isFinite)?o.deliveryWindow:null;
 const past=range&&range[1]<Date.now();
 return `<p><strong>${esc(messages[o.status]??"Stav sa overuje.")}</strong></p><ol class="track-steps" aria-label="Priebeh objednávky">${stages.map(([stage,label],i)=>`<li ${i<currentStage?'class="done"':""} ${i===currentStage?'aria-current="step"':""}>${i<currentStage?"✓ ":""}${label}</li>`).join("")}</ol>
 ${o.delayMinutes>0&&o.status==="accepted"?'<p class="track-delay" role="status">Obsluha posunula odhad prípravy. Nižšie je aktuálny čas.</p>':""}
 ${range?`<p class="track-estimate">${past?"Odhadovaný čas uplynul. Čakáme na nový stav.":`Skúšobný odhad doručenia <strong>${clock.format(range[0])}–${clock.format(range[1])}</strong>.`} <small>Bez sledovania GPS.</small></p>`:""}
 ${o.status==="accepted"&&o.eta?`<p>Odhad ${delivery?"dokončenia prípravy":"vyzdvihnutia"} o <strong>${clock.format(o.eta)}</strong>${o.estimate?` (príprava ${Number(o.estimate)} min)`:""}.</p>`:""}`;
}
function orderPoints(o){
 if(o.status==="cancelled")return "";
 const finished=o.status==="delivered"||o.status==="collected";
 const points=finished?Number(o.earned):Math.floor(((o.subtotal??o.total)-(o.discount||0))/100);
 return points>0?`<p class="hint">${finished?"Pripísané":"Po dokončení získaš"}: <strong>+${points} b.</strong></p>`:"";
}
function fulfillmentLabel(o){
 return deliveryMode(o)?`Skúšobný rozvoz${o.zone?" · "+esc(o.zone):""}`:"Osobný odber · EDO–KIN Cubicon";
}
let cancelling=false, cancelPrompt=false,cancelError="",trackStale=false,pendingCheck=false;
function cancelControls(o){
 if(o.status!=="new")return "";
 if(!cancelPrompt)return '<button type="button" class="cartbtn" data-cancel-preview data-focus="cancel-preview">Zrušiť objednávku</button>';
 return `<div class="track-cancelled"><p>Zrušiť túto skúšobnú objednávku? Použité body sa vrátia.</p>${cancelError?`<p role="alert">${esc(cancelError)}</p>`:""}<div class="track-meta"><button type="button" class="cartbtn" data-cancel-yes data-focus="cancel-yes" ${cancelling?"disabled":""}>Áno, zrušiť</button><button type="button" class="cartbtn" data-cancel-no ${cancelling?"disabled":""}>Späť</button></div></div>`;
}
function trackingRender(o,error=""){
 const panel=$("#tracking");panel.hidden=!trackId;
 if(!trackId)return;
 replaceKeepingFocus(panel,o?`<h2>Stav objednávky ${esc(o.ref)}</h2>${statusCopy(o)}<p class="hint">${fulfillmentLabel(o)} · ${money(o.total)} · bez platby a bez skutočného vybavenia.</p>${orderPoints(o)}${orderItems(o,!!panel.querySelector(".order-summary[open]"))}${trackStale?'<p role="status" class="track-delay">Spojenie vypadlo. Zobrazený je posledný známy stav.</p>':""}${cancelControls(o)}
 <div class="track-meta"><a href="/edokinrozvoz#objednavka=${trackId}" class="hint" data-focus="track-link">Stav v tomto okne</a><button class="cartbtn" type="button" data-track-refresh data-focus="track-refresh">Obnoviť stav</button></div>`:
 `<h2>Stav skúšobnej objednávky</h2><p>${esc(error||"Načítavam…")}</p><button class="cartbtn" type="button" data-track-refresh data-focus="track-refresh">Obnoviť stav</button>`);
 const simulator=$("#guest-advance");simulator.hidden=!o||["cancelled","delivered","collected"].includes(o.status);
 if(dialog.open&&confirmed)dialogRender();
}
$("#guest-next").onclick=()=>{if(trackId){nextStage(trackId);lastTrackText="";void poll();}};
let lastOrder=null,lastTrackText="";
async function poll(){
 if(!trackId||tracking)return;
 tracking=true;const id=trackId;
 try{
  const o=await req("/api/track?t="+encodeURIComponent(id));
  if(trackId!==id)return;
  const serialized=JSON.stringify([o,o.deliveryWindow?.[1]<Date.now()]);
  if(lastTrackText!==serialized||trackStale){lastOrder=o;lastTrackText=serialized;trackStale=false;trackingRender(o);if(["collected","delivered","cancelled"].includes(o.status))void loadLoyalty();}
 }catch(e){if(trackId===id){if(!lastOrder)trackingRender(null,e.message);else if(!trackStale){trackStale=true;trackingRender(lastOrder);}}}
 finally{tracking=false;}
}
function dialogRender(){
 const target=$("#dialog-content");
 if(confirmed){
  $("#order-title").textContent="Skúšobná objednávka";
  const o=lastOrder??confirmed;
  replaceKeepingFocus(target,`<div class="success"><strong>${esc(o.ref)}</strong><p>${fulfillmentLabel(o)}</p>${statusCopy(o)}${pricing(o,o.fulfillment??"pickup")}${orderPoints(o)}${orderItems(o,!!target.querySelector(".order-summary[open]"))}${cancelControls(o)}<p>Nič sa neplatí ani neposiela do reštaurácie.</p></div>
  <button class="button primary full" type="button" data-dismiss data-focus="dismiss">Späť na menu</button>`);
  return;
 }
 $("#order-title").textContent="Skontroluj objednávku";
 if(!cart.size){replaceKeepingFocus(target,lines());return;}
 const missing=fulfillment==="delivery"&&zone()&&turnover()<deliveryMinimum();
 replaceKeepingFocus(target,lines()+`<section class="checkout-service"><h3>Spôsob prevzatia</h3>${controls()}
  ${missing?`<p class="cart-error">Do minima v tejto zóne chýba ${money(deliveryMinimum()-turnover())} za jedlá.</p>`:""}
  </section>
  <label class="reward-option"><input data-redeem data-focus="redeem" type="checkbox" ${redeem?"checked":""} ${submitting||!redeem&&!canRedeem()?"disabled":""}><span><b>Použiť ${rewardPoints()} bodov a ušetriť ${money(discountValue())}</b><br><span class="hint">${!loyalty?"Zostatok bodov zatiaľ nie je dostupný.":balance()<rewardPoints()?`Máš ${balance()} b., na zľavu treba ${rewardPoints()} b.`:turnover()<discountValue()?`Pridaj jedlá aspoň za ${money(discountValue())}.`:`Máš ${balance()} b. Na jednu objednávku platí jedna odmena.`}</span></span></label>
  ${pricing()}<p class="hint">Po dokončení získaš +${earnedPreview()} b. Do skúšky neposielaj osobné údaje. Nič sa neplatí ani reálne nerozváža.</p>
  ${paused()?`<p class="cart-error">Nové objednávky od ${clock.format(pauseUntil)}. Košík zostáva uložený.</p>`:""}
  ${cart.size>30?'<p class="cart-error">Na objednávku môžeš vybrať najviac 30 rôznych položiek.</p>':""}
  ${cartUpdated?'<p class="hint" role="status">Staré nedostupné doplnky sme odstránili. Jedlá zostali v košíku. Skontroluj nový súčet.</p>':""}
  ${orderError?`<p class="cart-error" role="alert">${esc(orderError)}</p>`:""}
  <button class="button primary full" id="simulate" data-focus="simulate" type="button" ${!submitAllowed()?"disabled":""}>${submitting?"Ukladám skúšku…":pendingMatch()?"Zopakovať neoverený pokus":"Potvrdiť skúšobnú objednávku"}</button>`);
}
async function loadMenu(){
 if(menuLoading)return;
 menuLoading=true;
 try{
   const m=await req("/api/menu");
   const changed=m.pauseUntil!==pauseUntil;
   pauseUntil=m.pauseUntil;pauseRender();
   if(m.revision!==revision){revision=m.revision;overrides=new Map(m.overrides.map(x=>[x.id,x]));menuRender();basketRender();if(modifierDialog.open)modifierUpdate();}
   else if(changed&&dialog.open&&!confirmed)dialogRender();
   if(changed)void loadQuote(true);
 }catch(e){if(revision===null){orderError=e.message;if(dialog.open&&!confirmed)dialogRender();}}
 finally{menuLoading=false;}
}
function persist(){writeLocal(storedKey,[...cart.values()].map(cartTuple));}
function refreshCart(){
 orderError="";persist();basketRender();
}
function adjust(id,delta,options=[],note=""){
 if(!items.has(id)||submitting||(delta>0&&sold(id)))return false;
 const key=variantKey(id,options,note),line=cart.get(key);
 if(delta>0&&!line&&cart.size>=30){announce("Najviac 30 rôznych položiek na objednávku.");return false;}
 if(delta>0&&dishCount(id)>=30){announce("Najviac 30 porcií jedného jedla spolu za všetky úpravy.");return false;}
 const n=Math.max(0,Math.min((line?.n??0)+30-dishCount(id),(line?.n??0)+delta));
 if(n===(line?.n??0))return false;
 if(n)cart.set(key,{id,n,options,note});else cart.delete(key);
 refreshCart();announce(items.get(id).name+": "+n+" v košíku pre túto úpravu.");
 return true;
}
function modifierTarget(){
 if(!modifierDraft)return null;
 const {id,key,options}=modifierDraft;
 const order=key?cart.get(key):null;
 if(key&&!order)return null;
 const selected=[...options].sort(), nextKey=variantKey(id,selected,order?.note);
 return {id,key,order,selected,nextKey,quantity:order?.n??1,other:nextKey===key?0:(cart.get(nextKey)?.n??0)};
}
function modifierUpdate(){
 const info=modifierTarget();
 if(!info)return;
 const {id,key,quantity,nextKey,other,selected}=info;
 const total=variantPrice(id,selected)*quantity;
 const topping=extraPrice(id,selected);
 const soldNow=sold(id), newLineLimit=!key&&!cart.has(nextKey)&&cart.size>=30, sizeExceeded=other+quantity>30||!key&&dishCount(id)>=30;
 modifierDialog.querySelector("#modifier-total").textContent=money(total);
 modifierDialog.querySelector("#modifier-breakdown").textContent=(quantity>1?quantity+" × ":"")+money(price(id))+" za jedlo"+(topping?" + "+money(topping)+" za príplatky na porciu":"");
 const confirm=modifierDialog.querySelector("[data-modifier-apply]");
 confirm.disabled=!!(submitting||soldNow||sizeExceeded||newLineLimit);
 modifierDialog.querySelector("#modifier-problem").textContent=soldNow?"Táto položka je vypredaná.":sizeExceeded?"Najviac 30 porcií jedného jedla spolu za všetky úpravy.":newLineLimit?"Košík dosiahol limit 30 rôznych položiek.":"";
}
function openModifier(id,key,invoker){
 const options=modifiersFor(id);
 if(!options.length||sold(id)||submitting||modifierDialog.open)return;
 modifierDraft={id,key,options:new Set(key?cart.get(key)?.options:[])};
 modifierInvoker={element:invoker,focusKey:invoker.dataset.focus,inCart:dialog.open};
 modifierDialog.innerHTML=`<header class="dialog-head"><div><p class="eyebrow"><span></span> UPRAV SI JEDLO</p><h2 id="modifier-title">${esc(items.get(id).name)}</h2></div><button class="close" aria-label="Bez zmeny zatvoriť" type="button" data-modifier-close>×</button></header>
   ${PHO_WITH_SIDES.includes(id)?'<p class="hint">Chilli a limetka sú v cene.</p>':""}
   <fieldset class="modifier-options"><legend>Voliteľné príplatky</legend>${options.map(option=>`<label class="modifier-choice"><input type="checkbox" data-modifier-option="${esc(option.id)}" ${modifierDraft.options.has(option.id)?"checked":""}><span>${esc(option.label)}</span><strong>${option.cents?"+ "+money(option.cents):"Bez príplatku"}</strong></label>`).join("")}</fieldset>
   <p class="hint modifier-warning">Ceny doplnkov v skúške podľa ponuky Cubiconu na Wolte. Voľby nie sú zárukou neprítomnosti alergénov.</p>
   <div class="modifier-price"><span>${key?"Spolu za túto položku":"Cena za porciu"}<small id="modifier-breakdown"></small></span><strong id="modifier-total" aria-live="polite"></strong></div>
   <p id="modifier-problem" class="cart-error" role="status"></p><button class="button primary full" type="button" data-modifier-apply>${key?"Uložiť zmeny":"Pridať do košíka"}</button>`;
 modifierUpdate();
 modifierDialog.showModal();
}
function applyModifiers(){
 const info=modifierTarget();
 if(!info||modifierDialog.querySelector("[data-modifier-apply]").disabled)return;
 const {id,key,selected,nextKey,quantity,other}=info;
 if(key){
  if(key!==nextKey){
   if(modifierInvoker)modifierInvoker.focusKey="edit-"+nextKey;
   cart.delete(key);cart.set(nextKey,{id,n:quantity+other,options:selected,note:info.order?.note??""});refreshCart();announce("Úprava jedla bola uložená.");
  }
 }else if(!adjust(id,1,selected)){modifierUpdate();return;}
 modifierDialog.close();
}
modifierDialog.addEventListener("close",()=>{
 const restore=modifierInvoker;modifierInvoker=null;modifierDraft=null;
 if(!restore)return;
 if(restore.element.isConnected){restore.element.focus({preventScroll:true});return;}
 const container=restore.inCart?dialog:document;
 Array.from(container.querySelectorAll("[data-focus]")).find(el=>el.dataset.focus===restore.focusKey)?.focus({preventScroll:true});
});
function openDishNote(key){
 const line=cart.get(key);
 if(!line||sold(line.id)||submitting||noteDialog.open)return;
 noteDraft={key,focus:"note-"+key,inCart:dialog.open};
 const amount=line.n;
 noteDialog.innerHTML=`<header class="dialog-head"><div><p class="eyebrow"><span></span> POZNÁMKA K JEDLU</p><h2 id="dish-note-title">${esc(items.get(line.id).name)}</h2></div><button class="close" type="button" aria-label="Zavrieť poznámku bez zmeny" data-close-dish-note>×</button></header>
   <form id="dish-note-form">
   <label for="dish-note-text">Pokyn pre kuchyňu</label><textarea id="dish-note-text" maxlength="${RULES.lineNoteLimit}" placeholder="Napríklad: Bez koriandra" rows="3" aria-describedby="dish-note-help"></textarea>
   <p class="hint" id="dish-note-help">Najviac ${RULES.lineNoteLimit} znakov. Nepíš sem kontaktné údaje. Pri alergii si úpravu over priamo s kuchyňou.</p>
   ${amount>1?`<fieldset class="methods note-portion"><legend>Pre koľko porcií?</legend><label><input type="radio" name="dish-note-count" value="one" ${line.note?"":"checked"}> Len pre jednu</label><label><input type="radio" name="dish-note-count" value="all" ${line.note?"checked":""}> Pre všetky (${amount})</label></fieldset>`:""}
   <p id="dish-note-error" class="cart-error" role="status" hidden></p>
   <button class="button primary full" type="submit">Uložiť poznámku</button>
   </form>`;
 const input=noteDialog.querySelector("#dish-note-text");
 input.value=line.note??"";noteDialog.showModal();input.focus();
}
noteDialog.addEventListener("submit",event=>{
 event.preventDefault();
 if(!noteDraft||submitting)return;
 const {key}=noteDraft, current=cart.get(key);
 if(!current||sold(current.id)){noteDialog.close();return;}
 const raw=noteDialog.querySelector("textarea").value,note=tidyNote(raw);
 const error=message=>{let p=noteDialog.querySelector("#dish-note-error");p.textContent=message;p.hidden=false;};
 if(raw.length>RULES.lineNoteLimit||note.length>RULES.lineNoteLimit||/[\u0000-\u0008\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u.test(raw))return error("Skráť poznámku alebo odstráň neplatné znaky.");
 const next=variantKey(current.id,current.options,note);
 if(next===key){noteDialog.close();return;}
 const moved=noteDialog.querySelector('[name="dish-note-count"]:checked')?.value==="one"?1:current.n;
 if(moved<current.n&&!cart.has(next)&&cart.size>=30)return error("Košík má už 30 rôznych položiek. Vyber všetky porcie alebo odober inú položku.");
 const dest=cart.get(next);
 if(moved===current.n)cart.delete(key);else cart.set(key,{...current,n:current.n-moved});
 cart.set(next,{...current,n:(dest?.n??0)+moved,note});
 noteDraft.focus="note-"+next;
 refreshCart();announce(note?"Poznámka k jedlu uložená.":"Poznámka odstránená.");noteDialog.close();
});
noteDialog.addEventListener("close",()=>{
 const restore=noteDraft;noteDraft=null;
 if(!restore)return;
 const container=restore.inCart?dialog:document.querySelector("#side-items");
 Array.from(container.querySelectorAll("[data-focus]")).find(el=>el.dataset.focus===restore.focus)?.focus({preventScroll:true});
});
function clearAttempt(){requestAttempt=null;try{sessionStorage.removeItem(sendKey)}catch{}}
function rememberOrder(out,{clearCart=false,pairs=null,fromCheckout=false}={}){
 cancelPrompt=false;cancelError="";trackStale=false;
 confirmed=fromCheckout?out.order:null;lastOrder=out.order;trackId=out.token;lastTrackText="";
 history.replaceState(null,"","#objednavka="+trackId);
 if(pairs)writeLocal(repeatKey,pairs.map(p=>p.slice(0,3)));
 if(clearCart){cartUpdated=false;cart.clear();redeem=false;writeLocal(prefsKey,{fulfillment,zoneId,address,redeem});persist();}
 clearAttempt();trackingRender(lastOrder);rewardsRender();basketRender();
}
async function recoverPending(){
 if(!requestAttempt||submitting||pendingCheck)return;
 const attempt=requestAttempt;
 if(typeof attempt.id!=="string")return;
 pendingCheck=true;
 try{
  const out=await req("/api/orders/recover?r="+encodeURIComponent(attempt.id));
  if(requestAttempt?.id!==attempt.id||submitting)return;
  rememberOrder(out,{clearCart:pendingMatch()});announce("Našli sme uloženú objednávku bez ďalšieho odoslania.");
  await loadLoyalty();
 }catch{}finally{pendingCheck=false}
}
async function send(){
 if(!submitAllowed()||pendingCheck)return;
 submitting=true;orderError="";dialogRender();
 const pairs=pairsForCheckout(), choices=choicesForCheckout(), fingerprint=currentFingerprint();
 try{
  if(requestAttempt?.fingerprint!==fingerprint){requestAttempt={fingerprint,id:crypto.randomUUID()};try{sessionStorage.setItem(sendKey,JSON.stringify(requestAttempt))}catch{}}
  const out=await req("/api/orders",{requestId:requestAttempt.id,cart:pairs,revision,...choices});
  rememberOrder(out,{clearCart:true,pairs,fromCheckout:true});
  await Promise.all([poll(),loadLoyalty()]);
 }catch(e){
   if(e.status>=400&&e.status<500){
    clearAttempt();
    orderError=e.message;
   }else orderError="Nepodarilo sa overiť výsledok. Opakovaním toho istého pokusu sa objednávka nezdvojí.";
   await Promise.all([loadMenu(),loadLoyalty()]);
 }
 finally{submitting=false;basketRender();if(confirmed)dialog.querySelector("[data-dismiss]")?.focus();}
}
document.addEventListener("error",event=>{const img=event.target;if(img instanceof HTMLImageElement&&img.parentElement?.classList.contains("food-frame"))img.hidden=true},true);
function applyPreferences(){
 writeLocal(prefsKey,{fulfillment,zoneId,address,redeem});orderError="";serviceRender();basketRender();void loadQuote();
}
document.addEventListener("change",event=>{
 const target=event.target;
 if(submitting)return;
 if(target.dataset?.modifierOption!==undefined&&modifierDraft){
  const option=target.dataset.modifierOption;
  if(!modifiersFor(modifierDraft.id).some(x=>x.id===option))return;
  if(target.checked)modifierDraft.options.add(option);else modifierDraft.options.delete(option);
  modifierUpdate();return;
 }
 if(target.hasAttribute?.("data-zone")){zoneId=target.value;applyPreferences();}
 if(target.hasAttribute?.("data-address")){address=target.value;applyPreferences();}
 if(target.hasAttribute?.("data-redeem")){redeem=target.checked;applyPreferences();}
});
document.addEventListener("click",event=>{
 const past=event.target.closest?.("[data-history]");
 if(past){
  event.preventDefault();
  confirmed=null;lastOrder=null;lastTrackText="";trackStale=false;cancelPrompt=false;cancelError="";trackId=past.dataset.history;
  history.replaceState(null,"","#objednavka="+trackId);
  trackingRender(null);$("#tracking").scrollIntoView();void poll();return;
 }
 const button=event.target.closest?.("button");if(!button)return;
 if(button.hasAttribute("data-close-dish-note")){noteDialog.close();return;}
 if(button.dataset.dishNote!==undefined){openDishNote(button.dataset.dishNote);return;}
 if(button.hasAttribute("data-modifier-close")){modifierDialog.close();return;}
 if(button.hasAttribute("data-modifier-apply")){applyModifiers();return;}
 if(button.dataset.editVariant!==undefined){
  const line=cart.get(button.dataset.editVariant);
  if(line)openModifier(line.id,button.dataset.editVariant,button);return;
 }
 if(button.dataset.modifier!==undefined){openModifier(button.dataset.modifier,null,button);return;}
 if(button.hasAttribute("data-quote-refresh")){void loadQuote(true);return;}
 if(button.dataset.mode!==undefined){
   if(!submitting){fulfillment=button.dataset.mode==="delivery"?"delivery":"pickup";applyPreferences();}return;
 }
 if(button.dataset.favorite!==undefined){
   const id=button.dataset.favorite,want=!favorites.has(id);
   if(want)favorites.add(id);else favorites.delete(id);
   writeLocal(favoritesKey,[...favorites]);
   if(group==="favorites"&&!want){menuRender();($("#catalog button.favorite")??$("#groups [data-group=favorites]"))?.focus({preventScroll:true});}
   else for(const b of document.querySelectorAll("button[data-favorite]"))if(b.dataset.favorite===id){b.textContent=want?"♥":"♡";b.setAttribute("aria-pressed",String(want));}
   announce(want?"Pridané do obľúbených.":"Odstránené z obľúbených.");return;
 }
 if(button.hasAttribute("data-repeat")){
   if(submitting)return;
   let skipped=0,added=0;
   for(const p of lastCart()){
    const line=readTuple(p);
    if(!line){skipped++;continue;}
    const {id,n:requested,options}=line,key=variantKey(id,options);
    if(sold(id)||!cart.has(key)&&cart.size>=30){skipped++;continue;}
    const have=cart.get(key)?.n??0,n=have+Math.min(30-dishCount(id),requested);
    if(n>have){cart.set(key,{id,n,options});added+=n-have;}
    if(n-have<requested)skipped++;
   }
   orderError="";persist();basketRender();announce(added?"Posledná objednávka pridaná do košíka.":"Žiadne ďalšie položky sa nedali pridať.");
   confirmed=null;dialogRender();if(!dialog.open)dialog.showModal();
   if(historyOrders()[0]?.lines?.some(x=>x.note)){const repeatNote=document.createElement("p");repeatNote.className="hint";repeatNote.textContent="Poznámky z minulej objednávky sa nekopírujú. Ak treba, pridaj ich znova.";$("#dialog-content").prepend(repeatNote);}
   if(skipped){const note=document.createElement("p");note.className="cart-error";note.textContent="Nedostupné položky, neplatné príplatky alebo množstvá nad limitom sa vynechali.";$("#dialog-content").prepend(note);}
   return;
 }
 if(button.dataset.group!==undefined){
   group=button.dataset.group;groupsRender();menuRender();$("#groups").querySelector(`[data-group="${group}"]`)?.focus({preventScroll:true});return;
 }
 if(button.dataset.change!==undefined){
   const line=cart.get(button.dataset.line),delta=Number(button.dataset.change);
   if(line)adjust(line.id,delta,line.options,line.note);
   else if(button.dataset.id&&delta===1)adjust(button.dataset.id,delta);
   return;
 }
 if(button.hasAttribute("data-open")){confirmed=null;dialogRender();if(!dialog.open)dialog.showModal();void loadMenu();void loadLoyalty();void loadQuote();return;}
 if(button.id==="close"||button.hasAttribute("data-dismiss")){if(!submitting)dialog.close();return;}
 if(button.hasAttribute("data-cancel-preview")||button.hasAttribute("data-cancel-no")){
   cancelPrompt=button.hasAttribute("data-cancel-preview");cancelError="";trackingRender(lastOrder??confirmed);return;
 }
 if(button.hasAttribute("data-cancel-yes")){
   if(cancelling||!trackId)return;
   const id=trackId;cancelling=true;trackingRender(lastOrder??confirmed);
   void (async()=>{try{const out=await req("/api/orders/cancel",{token:id});
     if(trackId===id){lastOrder=out;cancelPrompt=false;cancelError="";lastTrackText="";}await loadLoyalty();
   }catch(e){if(trackId===id){cancelError=e.message;await poll();}}
   finally{cancelling=false;if(trackId===id)trackingRender(lastOrder??confirmed);}})();return;
 }
 if(button.hasAttribute("data-track-refresh")){lastTrackText="";void poll();return;}
 if(button.id==="simulate")void send();
});
dialog.addEventListener("cancel",e=>{if(submitting)e.preventDefault()});
$("#query").addEventListener("input",e=>{query=normalize(e.target.value);menuRender()});
groupsRender();menuRender();serviceRender();rewardsRender();basketRender();trackingRender(null);void loadMenu();void poll();void loadLoyalty();void loadQuote();void recoverPending();
setInterval(()=>{if(!document.hidden){void loadMenu();void poll();void loadQuote()}},4000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden){void loadMenu();void poll();void loadLoyalty();void loadQuote(true)}});
