import {useEffect,useId,useLayoutEffect,useRef,useState,type KeyboardEvent} from 'react';
import {createPortal} from 'react-dom';
import {useQuery} from '@tanstack/react-query';
import type {ReturnCatalogProduct} from '@olist-crm/shared';
import {api} from '../lib/api';
import {toLayoutPx} from '../lib/appZoom';

export function ReturnProductInput({token,caseId,label,value,disabled,onChange,onSelect}:{token:string;caseId:string;label:string;value:string;disabled:boolean;onChange:(value:string)=>void;onSelect:(product:ReturnCatalogProduct)=>void}){
 const input=useRef<HTMLInputElement>(null),popup=useRef<HTMLDivElement>(null),id=useId(),term=value.trim().slice(0,150);
 const [search,setSearch]=useState(term),[open,setOpen]=useState(false),[active,setActive]=useState(-1),[position,setPosition]=useState<{left:number;top?:number;bottom?:number;width:number;maxHeight:number}>();
 useEffect(()=>{setActive(-1);const timer=setTimeout(()=>setSearch(term),250);return()=>clearTimeout(timer);},[term]);
 const query=useQuery({queryKey:['return-product-catalog',caseId,search],queryFn:()=>api.returnProductCatalog(token,search,caseId),enabled:open&&!disabled&&search.length>=2,staleTime:60000});
 const visible=open&&!disabled&&term.length>=2,ready=term===search&&!query.isFetching,products=ready?query.data??[]:[];
 useLayoutEffect(()=>{
  if(!visible)return;
  const place=()=>{const r=input.current?.getBoundingClientRect();if(!r)return;if(r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth){setOpen(false);return;}const width=Math.min(550,innerWidth-24),below=innerHeight-r.bottom-12,above=below<180&&r.top>below;setPosition({left:toLayoutPx(Math.max(12,Math.min(r.left,innerWidth-width-12))),width:toLayoutPx(width),maxHeight:toLayoutPx(Math.min(320,Math.max(90,above?r.top-12:below))),...(above?{bottom:toLayoutPx(innerHeight-r.top+4)}:{top:toLayoutPx(r.bottom+4)})});};
  const scroll=(event:Event)=>{if(event.target instanceof Node&&popup.current?.contains(event.target))return;place();};place();window.addEventListener('resize',place);window.addEventListener('scroll',scroll,true);return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',scroll,true);};
 },[visible]);
 useEffect(()=>{if(active>=0)document.getElementById(id+'-'+active)?.scrollIntoView({block:'nearest'});},[active,id]);
 const choose=(product:ReturnCatalogProduct)=>{if(disabled||term!==search)return;onSelect(product);setOpen(false);setActive(-1);};
 const key=(event:KeyboardEvent<HTMLInputElement>)=>{
  if(event.key==='Escape'||event.key==='Tab'){setOpen(false);return;}
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){if(term.length<2)return;event.preventDefault();setOpen(true);if(products.length)setActive(n=>event.key==='ArrowDown'?Math.min(n+1,products.length-1):Math.max(n-1,0));}
  if(event.key==='Enter'&&visible&&active>=0&&products[active]){event.preventDefault();choose(products[active]!);}
 };
 return <><input ref={input} role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={visible} aria-controls={visible?id:undefined} aria-activedescendant={visible&&active>=0?id+'-'+active:undefined} value={value} placeholder="Digite modelo ou SKU" maxLength={500} disabled={disabled} onFocus={()=>setOpen(true)} onBlur={()=>setOpen(false)} onKeyDown={key} onChange={e=>{onChange(e.target.value);setOpen(true);}}/>
  {visible&&position&&createPortal(<div ref={popup} className="returns-product-popup" style={position}>
   {!ready?<p role="status">Buscando peças...</p>:query.isError?<div role="alert">Não foi possível buscar. <button type="button" onPointerDown={e=>e.preventDefault()} onClick={()=>void query.refetch()}>Tentar novamente</button></div>:products.length?<div id={id} role="listbox" aria-label="Sugestões de peças">{products.map((p,n)=><div key={p.sku}>
    {(n===0||p.purchasedByCustomer!==products[n-1]?.purchasedByCustomer)&&<div className="returns-product-group">{p.purchasedByCustomer?'Compras deste cliente':'Catálogo completo'}</div>}
    <button type="button" role="option" tabIndex={-1} id={id+'-'+n} aria-selected={active===n} onPointerDown={e=>e.preventDefault()} onMouseEnter={()=>setActive(n)} onClick={()=>choose(p)}><strong>{p.model||p.sku}</strong><span>{[p.sku,p.frame,p.color,p.quality].filter(Boolean).join(' · ')}</span>{p.purchasedByCustomer&&<small>Já comprou</small>}</button>
   </div>)}</div>:<p role="status">Nenhuma peça encontrada. Você pode informar o modelo manualmente.</p>}
  </div>,document.body)}
 </>;
}
