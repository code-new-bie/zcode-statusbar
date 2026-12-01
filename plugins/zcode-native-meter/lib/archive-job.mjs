import {Worker} from 'node:worker_threads';
import {dbPath} from './usage.mjs';
import {archivePath} from './archive.mjs';
export function createArchiveJob({makeWorker=(url,options)=>new Worker(url,options),timeoutMs=120000,source=dbPath(),target=archivePath()}={}){
  let pending=null;
  return function sync(){
    if(pending)return pending;
    const job=new Promise(resolve=>{
      let worker;
      try{worker=makeWorker(new URL('./archive-worker.mjs',import.meta.url),{workerData:{source,target}});}
      catch{resolve({ok:false,message:'宿主不支持归档工作线程；请使用 CLI'});return;}
      let settled=false;
      const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);resolve(result);};
      const timer=setTimeout(()=>{void worker.terminate().catch(()=>{});finish({ok:false,message:'归档超时；可使用 CLI 重试'});},timeoutMs);
      worker.once('message',result=>finish(result));
      worker.once('error',()=>finish({ok:false,message:'归档失败；请使用 CLI 检查'}));
      worker.once('exit',()=>finish({ok:false,message:'归档工作线程已退出'}));
    });
    pending=job.finally(()=>{pending=null;});
    return pending;
  };
}
