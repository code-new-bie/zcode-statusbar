import {parentPort,workerData} from 'node:worker_threads';
import {syncArchive} from './archive.mjs';
// The extension host resolves paths, not the dashboard or the worker environment.
if(parentPort){
  try{
    if(typeof workerData?.source!=='string'||!workerData.source||typeof workerData?.target!=='string'||!workerData.target)throw Error('missing paths');
    parentPort.postMessage(syncArchive({source:workerData.source,target:workerData.target}));
  }catch{parentPort.postMessage({ok:false,message:'归档工作线程失败'});}
}
