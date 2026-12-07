import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { supplier, VAT_RATE } from "./constants";
import type { PDFData } from "./pdf";
import { formatEUR, formatDateSK } from "./formatting";

export async function generateGreenDeliveryPDF(data: PDFData): Promise<Uint8Array> {
  const {date,quantity,freeQuantity,priceWithVat,signatureData}=data;
  const delivered=quantity+freeQuantity;
  const H=841.89;
  const doc=await PDFDocument.create();doc.registerFontkit(fontkit);
  doc.setTitle("Tropic Avokáda | Dodací list "+data.deliveryNumber);
  const page=doc.addPage([595.276,H]);
  const fontPath=join(process.cwd(),"public","fonts");
  const [regularFile,boldFile]=await Promise.all([readFile(join(fontPath,"Roboto-Regular.ttf")),readFile(join(fontPath,"Roboto-Bold.ttf"))]);
  const normal=await doc.embedFont(regularFile,{subset:true});
  const bold=await doc.embedFont(boldFile,{subset:true});
  const C={forest:"#153B2C",dark:"#172B25",muted:"#4B6155",fresh:"#DDF4A9",pale:"#EDF5ED",line:"#DDE7DF",white:"#FFFFFF",light:"#D4E6D8"};
  const color=(s:string)=>rgb(...[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)/255) as [number,number,number]);
  const box=(x:number,y:number,w:number,h:number,fill:string,r=0)=>{
    if(!r)return page.drawRectangle({x,y:H-y-h,width:w,height:h,color:color(fill)});
    const d=`M ${r} 0 H ${w-r} Q ${w} 0 ${w} ${r} V ${h-r} Q ${w} ${h} ${w-r} ${h} H ${r} Q 0 ${h} 0 ${h-r} V ${r} Q 0 0 ${r} 0 Z`;
    page.drawSvgPath(d,{x,y:H-y,color:color(fill)});
  };
  const txt=(s:string,x:number,y:number,size=11,b=false,fill=C.dark,align="left",max=0)=>{
    const f=b?bold:normal;
    const nominal=f.widthOfTextAtSize(s,size);
    if(max&&nominal>max)size*=max/nominal;
    const w=f.widthOfTextAtSize(s,size);
    page.drawText(s,{x:x-(align==="right"?w:align==="center"?w/2:0),y:H-y,size,font:f,color:color(fill)});
  };
  const label=(s:string,x:number,y:number,c=C.muted)=>txt(s.toLocaleUpperCase("sk"),x,y,8,true,c);
  const line=(x:number,y:number,x2:number,y2=y)=>page.drawLine({start:{x,y:H-y},end:{x:x2,y:H-y2},thickness:.8,color:color(C.line)});
  box(34,34,527,132,C.forest,14);
  page.drawSvgPath("M 0 1 C -4 1 -5 5 -7 10 C -12 17 -9 25 0 26 C 9 26 12 17 7 10 C 5 5 4 1 0 1 Z",{x:56,y:H-46,color:color(C.fresh)});
  page.drawCircle({x:56,y:H-64,size:4.7,color:color("#779840")});
  label("Tropic Avokáda",74,63,C.fresh);

  txt("Dodací list",49,109,35,true,C.white);
  txt("Číslo dokladu: "+data.deliveryNumber,50,139,10,false,C.light,"left",345);
  label("Dátum dodania",418,115,C.light);txt(formatDateSK(date),418,139,13,true,C.white);
  const clean=(v:string)=>v.replace(/[\x00-\x1F\x7F]/g," ").trim();
  const searchWrap=(v:string,width:number,size:number)=>{
    const rows:string[]=[];let row="";
    for(const word of clean(v).split(/\s+/u)){
      const chunks:string[]=[];
      let s="";
      for(const ch of Array.from(word)){if(s&&normal.widthOfTextAtSize(s+ch,size)>width){chunks.push(s);s="";}s+=ch;}
      if(s)chunks.push(s);
      for(const chunk of chunks){
        const next=row?row+" "+chunk:chunk;
        if(row&&normal.widthOfTextAtSize(next,size)>width){rows.push(row);row=chunk;}
        else row=next;
      }
    }
    if(row)rows.push(row);
    return rows;
  };
  const partyLines = [
    [36,"Dodávateľ",supplier.name,[supplier.address1,supplier.address2,supplier.country,
      "IČO: "+supplier.ico+"  |  DIČ: "+supplier.dic,"IČ DPH: "+supplier.icdph,supplier.email+"  |  "+supplier.phone]],
    [310,"Odberateľ",data.customerName,[data.address,data.ico&&"IČO: "+data.ico,data.icdph&&"IČ DPH: "+data.icdph,data.customerEmail]],
  ] as [number,string,string,string[]][];
  const parties=partyLines.map(([x,section,name,raw])=>{
    let size=10.5;
    let lines=raw.flatMap(v=>searchWrap(v,235,size));
    while(lines.length>11&&size>7){size-=.5;lines=raw.flatMap(v=>searchWrap(v,235,size));}
    return {x,section,name,lines,size};
  });
  const partyBottom=Math.max(326,...parties.map(q=>247+(q.lines.length-1)*Math.min(16,q.size+3)));
  const shift=Math.max(0,partyBottom-326);
  // Upper columns can be taller than usual; scale only the remaining vertical spacing.
  const bodyY=(y:number)=>y+shift*(788-y)/(788-337);
  for(const {x,section,name,lines,size} of parties){
    label(section,x,202);txt(clean(name),x,225,17,true,C.dark,"left",235);
    lines.forEach((v,i)=>txt(v,x,247+i*Math.min(16,size+3),size,false,C.muted));
  }
  line(292,201,292,partyBottom);line(34,bodyY(337),561);
  const money=(n:number)=>formatEUR(n);
  const totals=data;
  txt("Položky dodávky",35,bodyY(366),17,true);
  txt("Dodané spolu: "+delivered+" ks",559,bodyY(365),10,true,C.forest,"right");
  box(34,bodyY(380),527,30,C.pale,6);
  const xs=[47,284,352,416,476,548];
  for(const [i,s] of ["Položka","Počet","Cena/ks","Bez DPH","DPH","Spolu"].entries())txt(s,xs[i],bodyY(399),9,true,C.forest,i?"right":"left");
  const rows=[
    ["Avokádo Hass",quantity+" ks",money(priceWithVat),money(totals.totalWithoutVat),money(totals.vatAmount),money(totals.totalWithVat)],
    ...(freeQuantity>0?[["Avokádo Hass grátis",freeQuantity+" ks",...Array<string>(4).fill(money(0))]]:[]),
  ];
  rows.forEach((r,j)=>{
    const y=bodyY(436+j*42);
    r.forEach((s,i)=>txt(s,xs[i],y,10.8,i===0||i===5,j?C.forest:C.dark,i?"right":"left",i?56:190));
    line(34,y+19,561);
  });
  box(34,bodyY(522),230,bodyY(605)-bodyY(522),C.pale,8);label("Rozpis kusov",48,bodyY(544),C.forest);
  txt(quantity+" ks platených",48,bodyY(570),13,true);if(freeQuantity>0)txt(freeQuantity+" ks grátis",48,bodyY(590),11,false,C.muted);
  txt("Suma bez DPH",309,bodyY(535),10,false,C.muted);txt(money(totals.totalWithoutVat),547,bodyY(535),10,false,C.dark,"right");
  txt("DPH "+Math.round(VAT_RATE*100)+" %",309,bodyY(554),10,false,C.muted);txt(money(totals.vatAmount),547,bodyY(554),10,false,C.dark,"right");
  box(292,bodyY(571),269,bodyY(622)-bodyY(571),C.forest,8);txt("Suma spolu",307,bodyY(602),12,true,C.white);txt(money(totals.totalWithVat),547,bodyY(605),25,true,C.fresh,"right",143);
  line(34,bodyY(662),561);label("Potvrdenie prevzatia",35,bodyY(685));
  txt("Prevzal:",35,bodyY(719),11,true);
  txt("Dňa:",384,bodyY(719),11,true);
  if(signatureData){
    const bitmap=await doc.embedPng(Buffer.from(signatureData.replace(/^data:image\/png;base64,/,""),"base64"));
    const sz=bitmap.scaleToFit(165,43);
    page.drawImage(bitmap,{x:91,y:H-bodyY(715)-sz.height/2,width:sz.width,height:sz.height});
  }else line(90,bodyY(721),332);
  if(signatureData&&data.signatureDate)txt(data.signatureDate,417,bodyY(719),11);
  else line(419,bodyY(721),560);
  line(34,bodyY(766),561);
  txt("TROPIC AVOKÁDA",560,bodyY(788),8,true,C.forest,"right");
  return doc.save();
}
