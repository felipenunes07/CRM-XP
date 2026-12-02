import {EventEmitter} from 'node:events';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({workers:[] as any[],reconcile:vi.fn(async()=>{}),warn:vi.fn()}));
vi.mock('node:worker_threads',()=>({Worker:class extends EventEmitter{terminate=vi.fn(async()=>0);constructor(..._args:any[]){super();mocks.workers.push(this);}}}));
vi.mock('../../lib/logger.js',()=>({logger:{warn:mocks.warn}}));
vi.mock('./returnLegacyMigrationService.js',()=>({automaticallyReconcileReturnLegacy:mocks.reconcile}));
import {startReturnFinancialSync} from './returnLegacyFinancialSync.js';
describe('financial refresh in the deployed API',()=>{
 beforeEach(()=>{vi.useFakeTimers();mocks.workers.length=0;vi.clearAllMocks();});
 afterEach(()=>vi.useRealTimers());
 it('keeps one workbook worker and reconciles after a successful refresh',async()=>{
  const job=startReturnFinancialSync(5);await vi.advanceTimersByTimeAsync(300000);expect(mocks.workers).toHaveLength(1);
  mocks.workers[0].emit('message',{ok:true});expect(mocks.reconcile).toHaveBeenCalledTimes(1);expect(mocks.workers[0].terminate).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(300000);expect(mocks.workers).toHaveLength(2);await job.close();expect(mocks.workers[1].terminate).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(600000);expect(mocks.workers).toHaveLength(2);
 });
 it('keeps the previous financial snapshot on error or timeout',async()=>{
  const job=startReturnFinancialSync(5);mocks.workers[0].emit('error',Error('unavailable'));expect(mocks.reconcile).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(300000);await vi.advanceTimersByTimeAsync(600000);expect(mocks.workers[1].terminate).toHaveBeenCalled();expect(mocks.warn).toHaveBeenCalled();expect(mocks.reconcile).not.toHaveBeenCalled();await job.close();
 });
});
