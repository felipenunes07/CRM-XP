import {Worker} from 'node:worker_threads';
import {logger} from '../../lib/logger.js';
import {automaticallyReconcileReturnLegacy} from './returnLegacyMigrationService.js';

// The API is the deployed process. Heavy workbook parsing stays outside its HTTP thread.
export function startReturnFinancialSync(intervalMinutes:number){
 let current:Worker|undefined,timeout:NodeJS.Timeout|undefined,closed=false;
 const tick=()=>{
  if(current||closed)return;
  const worker=new Worker(new URL('./returnLegacyFinancialWorker.js',import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:1536}});current=worker;
  const finish=(error?:string)=>{if(current!==worker)return;current=undefined;if(timeout)clearTimeout(timeout);timeout=undefined;void worker.terminate();if(error)logger.warn('returns financial source refresh failed; keeping the previous snapshot',{error});};
  worker.once('message',(result:{ok:boolean;error?:string})=>{finish(result.ok?undefined:result.error??'Financial source refresh failed');if(result.ok&&!closed)void automaticallyReconcileReturnLegacy().catch(error=>logger.warn('returns reconciliation after financial refresh failed',{error:String(error)}));});
  worker.once('error',error=>finish(error.message));worker.once('exit',code=>finish(code?'Financial source worker exited '+code:undefined));
  timeout=setTimeout(()=>finish('Financial source refresh exceeded ten minutes'),600000);timeout.unref();
 };
 tick();const interval=setInterval(tick,intervalMinutes*60000);interval.unref();
 return {close:async()=>{closed=true;clearInterval(interval);if(timeout)clearTimeout(timeout);const worker=current;current=undefined;if(worker)await worker.terminate();}};
}
