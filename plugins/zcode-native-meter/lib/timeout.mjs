// Bound host calls without exposing raw exception text to the dashboard.
export function bounded(invoke,timeoutMs=3000){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('host-timeout')),timeoutMs);
    const finish=fn=>value=>{clearTimeout(timer);fn(value);};
    try{Promise.resolve(invoke()).then(finish(resolve),finish(reject));}
    catch(error){finish(reject)(error);}
  });
}
