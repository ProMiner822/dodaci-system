const gratisVenues=new Set(["sushitime","iasai","moggcafe","kazumi podunajske"]);
export function driverAllowsFree(venue:string){
  return gratisVenues.has(venue.trim().toLocaleLowerCase("sk").normalize("NFD").replace(/\p{Diacritic}/gu,"").replace(/\s+/gu," "));
}
