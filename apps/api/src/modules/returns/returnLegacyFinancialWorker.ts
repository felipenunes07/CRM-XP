import {parentPort} from 'node:worker_threads';
import {pool,redis} from '../../db/client.js';
import {ensureCustomerCreditSnapshot} from '../crm/customerCreditService.js';
if(!parentPort)throw Error('Financial source refresh must run in its background worker');
try{await ensureCustomerCreditSnapshot(false);parentPort.postMessage({ok:true});}
catch(error){parentPort.postMessage({ok:false,error:String(error)});}
finally{void pool.end();void redis.quit();}
