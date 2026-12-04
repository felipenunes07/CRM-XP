import type {ReturnDetail} from '@olist-crm/shared';

// Presentation only. The existing server commands remain responsible for validating every movement.
export function returnFactoryView(d:ReturnDetail){
 const f=d.execution,lines=f.factoryLines.filter(r=>!r.voidedAt),results=f.results.filter(r=>!r.voidedAt),receipts=f.receipts.filter(r=>!r.voidedAt);
 const drafts=lines.filter(l=>l.state==='assembling'),sent=lines.filter(l=>l.state==='sent');
 const awaitingResult=sent.some(l=>l.quantity>results.filter(r=>r.lineId===l.id).reduce((n,r)=>n+r.quantity,0));
 const originals=sent.some(l=>l.quantity>receipts.filter(r=>r.lineId===l.id&&['original_returned','factory_retained'].includes(r.kind)).reduce((n,r)=>n+r.quantity,0));
 const substitutes=results.some(r=>r.compensation==='replacement'&&r.quantity>receipts.filter(p=>p.resultId===r.id&&p.kind==='supplier_replacement').reduce((n,p)=>n+p.quantity,0));
 const promises=new Map<string,{itemId:string;resultId:string|null;quantity:number}>();
 for(const r of f.resolutions.filter(r=>!r.voidedAt&&r.kind==='replacement')){const key=r.itemId+':'+r.resultId,old=promises.get(key);promises.set(key,{itemId:r.itemId,resultId:r.resultId,quantity:r.quantity+(old?.quantity??0)});}
 const stockNeeded=new Map<string,number>();
 for(const r of promises.values()){const fromSupplier=r.resultId?receipts.filter(p=>p.itemId===r.itemId&&p.resultId===r.resultId&&p.kind==='supplier_replacement').reduce((n,p)=>n+p.quantity,0):0;stockNeeded.set(r.itemId,(stockNeeded.get(r.itemId)??0)+Math.max(0,r.quantity-fromSupplier));}
 const stockReplacement=[...stockNeeded].some(([id,quantity])=>quantity>receipts.filter(r=>r.itemId===id&&r.kind==='stock_replacement').reduce((n,r)=>n+r.quantity,0));
 return {drafts,sent,awaitingResult,canReceive:originals||substitutes||stockReplacement,historyCount:f.factoryLines.length+f.results.length+f.receipts.length};
}
