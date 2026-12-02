import type {ReactNode} from 'react';

export function ReturnDataTable({label,columns,rows,empty='Nenhum lançamento nesta etapa.'}:{label:string;columns:string[];rows:{id:string;cells:ReactNode[]}[];empty?:string}){
 return <div className="returns-data-scroll"><table className="returns-data-table" aria-label={label}>
  <caption>{label}</caption><thead><tr>{columns.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
  <tbody>{rows.length?rows.map(r=><tr key={r.id}>{r.cells.map((cell,i)=><td key={i}>{cell??'—'}</td>)}</tr>):<tr><td colSpan={columns.length}>{empty}</td></tr>}</tbody>
 </table></div>;
}
