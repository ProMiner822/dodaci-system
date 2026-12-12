type Stop={venue:string;ordered:number;plannedFree?:number;orderWriteoff?:number};
export function orderGratisDefault(stop?:Stop){
  const manual=stop?.plannedFree??0, writeoff=stop?.orderWriteoff??0;
  if(!stop||stop.venue.trim().toLocaleLowerCase("sk")!=="edokin cubicon"||!Number.isSafeInteger(writeoff)||writeoff<=0)
    return {value:String(manual), review:false};
  // Separate additions can already carry their own free pieces. Do not silently
  // count the two inputs twice or send a draft with an ambiguous split.
  if(manual>0||writeoff>stop.ordered)return {value:"", review:true};
  return {value:String(writeoff), review:false};
}
