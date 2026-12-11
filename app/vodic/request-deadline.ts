// Bound the whole request, including the response body. Aborting a client
// request does not prove the server stopped processing it.
export async function withDeadline<T>(ms:number, run:(signal:AbortSignal)=>Promise<T>):Promise<T>{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const deadline=new Promise<never>((_,reject)=>{
    timer=setTimeout(()=>{
      reject(new DOMException("Request exceeded its deadline","TimeoutError"));
      controller.abort();
    },ms);
  });
  try{return await Promise.race([deadline,run(controller.signal)]);}
  finally{clearTimeout(timer);}
}
