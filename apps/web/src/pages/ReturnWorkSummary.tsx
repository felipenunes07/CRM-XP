import type {ReturnTask,ReturnWork} from '@olist-crm/shared';
import {useAuth} from '../hooks/useAuth';
import {usePermissions} from '../hooks/usePermissions';

export const workTeamName=(team:ReturnTask['team'])=>
  team==='returns.finance'?'Financeiro':team==='returns.manage'?'Equipe técnica':'Coordenação';

export function taskRelation(task:ReturnTask,userId:string,canAccess:(p:string)=>boolean){
  if(task.state==='external_wait'||task.state==='blocked')return 'waiting';
  if(task.owner)return task.owner.id===userId&&canAccess(task.team)?'mine':'other';
  return canAccess(task.team)?'team':task.state==='unassigned'?'unassigned':'other';
}

export function orderReturnTasks(tasks:ReturnTask[],userId:string,canAccess:(p:string)=>boolean){
  const priority={mine:0,team:1,unassigned:2,other:2,waiting:3};
  const rank=(task:ReturnTask)=>priority[taskRelation(task,userId,canAccess)];
  return [...tasks].sort((a,b)=>rank(a)-rank(b));
}

const ownerName=(task:ReturnTask)=>task.owner?.name??(task.id==='assign'?'Coordenação':workTeamName(task.team));
const dueLabel=(dueAt:string)=>new Date(dueAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
function taskStatus(task:ReturnTask,relation:ReturnType<typeof taskRelation>){
  if(task.state==='external_wait')return 'Aguardando retorno';
  if(task.state==='blocked')return 'Aguardando peças';
  if(relation==='mine')return 'Sua vez';
  return task.state==='unassigned'?'A definir':'A fazer';
}

function TaskStatus({task,relation}:{task:ReturnTask;relation:ReturnType<typeof taskRelation>}){
  return <span className="returns-task-status" data-state={relation==='mine'?'mine':task.state}>
    {taskStatus(task,relation)}
  </span>;
}

export function ReturnWorkCompact({work}: {work?:ReturnWork}){
  const {user}=useAuth(),{canAccess}=usePermissions();
  if(!work)return <span>Carregando pendências…</span>;
  const tasks=orderReturnTasks(work.tasks,user?.id??'',canAccess);
  const task=tasks[0];
  if(!task)return <span className="returns-work-compact"><strong>Concluído</strong></span>;
  return <span className="returns-work-compact">
    <TaskStatus task={task} relation={taskRelation(task,user?.id??'',canAccess)}/>
    <strong>{task.title}</strong>
    <small>{task.state==='external_wait'||task.state==='blocked'?'Acompanha: ':''}{ownerName(task)}
      {task.dueAt&&' · '+dueLabel(task.dueAt)}{tasks.length>1&&(' · +'+(tasks.length-1)+(tasks.length===2?' pendência':' pendências'))}
    </small>
  </span>;
}

export function ReturnWorkSummary({work,onOpen,current}:{work?:ReturnWork;onOpen:(target:ReturnTask['target'])=>void;current?:ReturnTask['target']}){
  const {user}=useAuth(),{canAccess}=usePermissions();
  if(!work)return <p role="status">Carregando pendências…</p>;
  const ordered=orderReturnTasks(work.tasks,user?.id??'',canAccess);
  const [first,...others]=ordered;
  const isCurrent=(target:ReturnTask['target'])=>current?.section===target.section&&(!target.area||current.area===target.area);
  const canOpen=(task:ReturnTask)=>task.target.area!=='finance'||canAccess('returns.finance')||canAccess('returns.logistics');
  const relation=(task:ReturnTask)=>taskRelation(task,user?.id??'',canAccess);
  const ownerLabel=(task:ReturnTask)=>relation(task)==='waiting'?'Acompanha':'Responsável';
  return <section className="returns-work" aria-label="Vez de cada pessoa">
    {first?<div className="returns-work-heading">
      <div className="returns-task-headline">
        <TaskStatus task={first} relation={relation(first)}/>
        <h3>{first.title}</h3>
        <p>{ownerLabel(first)} <strong>{ownerName(first)}</strong>{first.dueAt&&' · Prazo '+dueLabel(first.dueAt)}</p>
      </div>
      {canOpen(first)&&!isCurrent(first.target)&&<button className="button primary" onClick={()=>onOpen(first.target)}>Abrir etapa</button>}
    </div>:<div className="returns-work-heading"><h3>Atendimento concluído</h3></div>}
    <div className="returns-work-meta">
      {first?.description&&<span>{first.description}</span>}
      {work.coordinator&&<span>Coordenação <strong>{work.coordinator.name}</strong></span>}
    </div>
    {others.length>0&&<details className="returns-work-details">
      <summary>{others.length} {others.length===1?'outra pendência':'outras pendências'}</summary>
      <ul className="returns-task-list">
        {others.map(task=><li key={task.id}>
          <div>
            <TaskStatus task={task} relation={relation(task)}/>
            <strong>{task.title}</strong>
            <small>{ownerLabel(task)} {ownerName(task)}{task.dueAt&&' · Prazo '+dueLabel(task.dueAt)}</small>
            {task.description&&<small>{task.description}</small>}
          </div>
          {canOpen(task)&&<button onClick={()=>onOpen(task.target)}>Abrir etapa</button>}
        </li>)}
      </ul>
    </details>}
  </section>;
}
