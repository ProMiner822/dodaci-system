import { formatEUR } from "./formatting";
import { escapeHtml } from "./sanitize";

export function driverNoteEmail(details:{
  deliveryNumber:string;customerName:string;delivered:number;freeQuantity:number;totalWithVat:number;
}){
  const count=String(details.delivered)+(details.freeQuantity?(" (z toho "+details.freeQuantity+" ks grátis)"):"");
  return {number:details.deliveryNumber,customer:details.customerName,count,total:formatEUR(details.totalWithVat)};
}

type Body=ReturnType<typeof driverNoteEmail>;
export function renderDriverNoteEmail(body:Body){
  const {number,customer,count,total}=body;
  return {
    text:["Dobrý deň,","v prílohe posielame dodací list "+number+".","Odberateľ: "+customer,
      "Počet kusov: "+count,"Suma spolu: "+total].join("\n\n"),
    html:[
      "<p>Dobrý deň,</p>",
      "<p>v prílohe posielame dodací list <strong>"+escapeHtml(number)+"</strong>.</p>",
      "<p>Odberateľ: "+escapeHtml(customer)+"</p>",
      "<p>Počet kusov: "+escapeHtml(count)+"</p>",
      "<p>Suma spolu: "+escapeHtml(total)+"</p>",
    ].join("\n"),
  };
}
