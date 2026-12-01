import {parentPort} from 'node:worker_threads';
import {syncArchive} from './archive.mjs';
if(parentPort){try{parentPort.postMessage(syncArchive());}catch{parentPort.postMessage({ok:false,message:'归档工作线程失败'});}}
