import { createHash } from 'node:crypto';
export interface Applicant {id:string; appliedAt:number; preferences:string[]; groundFloor:boolean; scribe:boolean}
export interface Capacity {id:string; district:string; centre:string; sitting:string; seats:number; groundFloor:number; scribes:number}
export interface Assignment {candidateId:string; capacityId:string; groundFloor:boolean; scribe:boolean; preference:number}
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
export class AllocationError extends Error {}
export function allocate(applicants:Applicant[], capacities:Capacity[]) {
 const ids=new Set<string>();
 for(const a of applicants){if(ids.has(a.id)||!Number.isFinite(a.appliedAt)||a.preferences.length!==3||new Set(a.preferences).size!==3)throw new AllocationError('Invalid or duplicate applicant');ids.add(a.id);}
 const capacityIds=new Set<string>();
 const remaining=capacities.map(c=>{if(capacityIds.has(c.id)||![c.seats,c.groundFloor,c.scribes].every(x=>Number.isInteger(x)&&x>=0)||c.groundFloor>c.seats||c.scribes>c.seats)throw new AllocationError('Invalid capacity');capacityIds.add(c.id);return {...c,used:0,groundUsed:0,scribeUsed:0};}).sort((a,b)=>compare(a.id,b.id));
 const districts=new Map<string,typeof remaining>();
 for(const c of remaining){const list=districts.get(c.district) ?? [];list.push(c);districts.set(c.district,list);}
 const ordered=[...applicants].sort((a,b)=>a.appliedAt-b.appliedAt||compare(a.id,b.id));
 const assigned=new Map<string,Assignment>();
 // Reserve scarce resources before admitting candidates without accessibility needs.
 for(const group of [3,2,1,0]){
  const cohort=ordered.filter(a=>(Number(a.groundFloor)*2+Number(a.scribe))===group);
  for(let preference=0;preference<3;preference++){
   for(const a of cohort){if(assigned.has(a.id))continue;
    const c=districts.get(a.preferences[preference])?.find(c=>c.used<c.seats&&(!a.groundFloor||c.groundUsed<c.groundFloor)&&(!a.scribe||c.scribeUsed<c.scribes));
    if(!c)continue;
    c.used++;if(a.groundFloor)c.groundUsed++;if(a.scribe)c.scribeUsed++;
    assigned.set(a.id,{candidateId:a.id,capacityId:c.id,groundFloor:a.groundFloor,scribe:a.scribe,preference:preference+1});
   }
  }
 }
 if(assigned.size!==applicants.length)throw new AllocationError(`Insufficient suitable preferred capacity: ${applicants.length-assigned.size} unallocated; no plan activated`);
 const assignments=[...assigned.values()].sort((a,b)=>compare(a.candidateId,b.candidateId));
 const digest=createHash('sha256');for(const a of assignments)digest.update(JSON.stringify(a)+'\n');
 return {assignments,digest:digest.digest('hex'),usage:remaining.map(c=>({capacityId:c.id,seats:c.used,groundFloor:c.groundUsed,scribes:c.scribeUsed}))};
}
