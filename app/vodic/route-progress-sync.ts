export type RouteProgress=Record<string,"sending"|"sent"|"review">;
type RouteView={date:string;stops:readonly {venue:string}[];progress:RouteProgress|null};

export function pendingConfirmationVenues(
  route:RouteView,
  pending:readonly string[],
):string[]{
  return route.stops.map(s=>s.venue).filter(venue=>{
    const state=route.progress?.[venue];
    return state==="sending"||(state!=="sent"&&pending.includes(venue));
  }).sort();
}

// A background read changes only confirmed progress for the selected stops.
// It cannot reorder the route, clobber add-ons or downgrade a confirmed row.
export function reconcileConfirmedRoute<T extends RouteView>(
  current:T|null,payload:unknown,date:string,venues:readonly string[],
):T|null{
  if(!current||current.date!==date||!payload||typeof payload!=="object"||
    !("date" in payload)||payload.date!==date||!("closed" in payload)||payload.closed!==true||
    !("progress" in payload)||!payload.progress||typeof payload.progress!=="object"||
    Array.isArray(payload.progress))return current;
  const remote=payload.progress as Record<string,unknown>, wanted=new Set(venues);
  let progress:RouteProgress|null=null;
  for(const {venue} of current.stops){
    if(wanted.has(venue)&&Object.hasOwn(remote,venue)&&remote[venue]==="sent"&&current.progress?.[venue]!=="sent"){
      progress??={...current.progress};
      progress[venue]="sent";
    }
  }
  return progress?{...current,progress}:current;
}
