import { useMemo, useState } from 'react';
import {
  ///
  Bar, BarChart, CartesianGrid, Legend, Pie, PieChart, Cell,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Download, FileSpreadsheet, Printer, RotateCcw } from 'lucide-react';

type Row = Record<string, unknown>;
export interface DecisionData {
  activities: Row[];
  participants: Row[];
  registrations: Row[];
  sessions: Row[];
  presences: Row[];
}
interface Props { data: DecisionData | null; }

const COLORS = ['#2855C5', '#14A38B', '#8B5CF6', '#F59E0B', '#E05B79', '#64748B'];
const KEYS = {
  activity: ['idActivite','id_activite','activityId','activity_id'],
  participant: ['idParticipant','id_participant','participantId','participant_id'],
  session: ['idSession','id_session','sessionId','session_id','id'],
  registrationDate: ['dateInscription','date_inscription','createdAt','created_at'],
  activityDate: ['dateDebut','date_debut','dateStart','date_start'],
  sessionDate: ['dateSession','date_session','date','jour'],
};
function val(row: Row | undefined, keys: string[]): unknown {
  if (!row) return undefined;
  for (const key of keys) if (row[key] !== undefined && row[key] !== null) return row[key];
  return undefined;
}
function id(row: Row | undefined, keys: string[]): string {
  const v = val(row, keys);
  return v === undefined || v === '' ? '' : String(v);
}
function label(v: unknown): string { return String(v ?? '').trim() || 'Non renseigné'; }
function year(v: unknown): string {
  const m = String(v ?? '').match(/^(\d{4})/);
  return m?.[1] ?? '';
}
function normalized(v: unknown): string {
  return String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
}
function ageAt(birth: unknown, atYear: string): number | null {
  const s = String(birth ?? '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const d = new Date(`${s.slice(0,10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const ref = atYear ? new Date(Number(atYear),11,31) : new Date();
  let n = ref.getFullYear()-d.getFullYear();
  if (ref.getMonth()<d.getMonth() || (ref.getMonth()===d.getMonth() && ref.getDate()<d.getDate())) n--;
  return n >= 0 && n <= 120 ? n : null;
}
function ageBand(n: number | null): string {
  if (n === null) return 'Non renseigné';
  if (n < 18) return 'Moins de 18 ans';
  if (n <= 24) return '18–24 ans';
  if (n <= 34) return '25–34 ans';
  if (n <= 44) return '35–44 ans';
  return '45 ans et plus';
}
function countBy(values: string[]) {
  const m = new Map<string,number>();
  values.forEach(v => m.set(v,(m.get(v) ?? 0)+1));
  return [...m].map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value);
}
function csvCell(v: unknown) { return `"${String(v ?? '').replace(/"/g,'""')}"`; }

export default function DecisionDashboard({ data }: Props) {
  const [activity, setActivity] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [session, setSession] = useState('all');
  const [ageGroupFilter, setAgeGroupFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [type, setType] = useState('all');
  const [sex, setSex] = useState('all');
  const [education, setEducation] = useState('all');
  const [profession, setProfession] = useState('all');
  const [city, setCity] = useState('all');
  const [region, setRegion] = useState('all');
  const [registrationStatus, setRegistrationStatus] = useState('all');
  const [presenceStatus, setPresenceStatus] = useState('all');

  const options = useMemo(() => {
    const rows = data?.activities ?? [];
    const regs = data?.registrations ?? [];
    const people = data?.participants ?? [];
    const values = (items: Row[], keys: string[]) => [...new Set(items.map(x=>label(val(x,keys))).filter(x=>x!=='Non renseigné'))].sort((a,b)=>a.localeCompare(b,'fr'));
    const years = [...new Set([
      ...rows.map(x=>year(val(x,KEYS.activityDate))),
      ...regs.map(x=>year(val(x,KEYS.registrationDate))),
    ].filter(Boolean))].sort((a,b)=>b.localeCompare(a));
    return {
      years,
      activities: rows.map(x=>({id:id(x,['idActivite','id_activite','id']),name:label(val(x,['titre','title','libelle','nomActivite']))})).filter(x=>x.id),
      types: values(rows,['typeActivite','type_activite','type','categorie']),
      sexes: values(people,['sexe','gender','genre']),
      education: values(people,['niveauEtude','niveau_etude','niveau','educationLevel']),
      professions: values(people,['profession','occupation','emploi']),
      cities: values(people,['ville','city','commune']),
      regions: values(people,['region','nomRegion','nom_region']),
      statuses: values(regs,['statut','status','statutInscription','statut_inscription']),
      sessions: (data?.sessions ?? []).map(x=>({id:id(x,KEYS.session),name:label(val(x,['libelle','titre','title','nomSession','nom_session']))})).filter(x=>x.id),
    };
  },[data]);

  const result = useMemo(() => {
    if (!data) return null;
    const activityById = new Map(data.activities.map(a=>[id(a,['idActivite','id_activite','id']),a]));
    const participantById = new Map(data.participants.map(p=>[id(p,['idParticipant','id_participant','id']),p]));
    const sessionById = new Map(data.sessions.map(s=>[id(s,KEYS.session),s]));
    const registrations = data.registrations.filter(r=>{
      const aid=id(r,KEYS.activity), a=activityById.get(aid);
      const d=String(val(r,KEYS.registrationDate) ?? '').slice(0,10);
      const y=year(val(r,KEYS.registrationDate)) || year(val(a,KEYS.activityDate));
      if(activity!=='all' && aid!==activity) return false;
      if(yearFilter!=='all' && y!==yearFilter) return false;
      if(startDate && (!d || d<startDate)) return false;
      if(endDate && (!d || d>endDate)) return false;
      if(type!=='all' && label(val(a,['typeActivite','type_activite','type','categorie']))!==type) return false;
      if(registrationStatus!=='all' && label(val(r,['statut','status','statutInscription','statut_inscription']))!==registrationStatus) return false;
      if(session!=='all' && id(r,KEYS.session)!==session) return false;
      const p=participantById.get(id(r,KEYS.participant));
      if(sex!=='all' && label(val(p,['sexe','gender','genre']))!==sex) return false;
      if(education!=='all' && label(val(p,['niveauEtude','niveau_etude','niveau','educationLevel']))!==education) return false;
      if(profession!=='all' && label(val(p,['profession','occupation','emploi']))!==profession) return false;
      if(city!=='all' && label(val(p,['ville','city','commune']))!==city) return false;
      if(region!=='all' && label(val(p,['region','nomRegion','nom_region']))!==region) return false;
      if(ageGroupFilter!=='all' && ageBand(ageAt(val(p,['dateNaissance','date_naissance','dateOfBirth']),yearFilter))!==ageGroupFilter) return false;
      return true;
    });
    const participantIds=[...new Set(registrations.map(r=>id(r,KEYS.participant)).filter(Boolean))];
    const people=participantIds.map(pid=>participantById.get(pid)).filter((p):p is Row=>Boolean(p));
    const allRegCount=new Map<string,number>();
    data.registrations.forEach(r=>{const pid=id(r,KEYS.participant);if(pid)allRegCount.set(pid,(allRegCount.get(pid)??0)+1);});
    const recurrent=participantIds.filter(pid=>(allRegCount.get(pid)??0)>1).length;
    const newParticipants=participantIds.length-recurrent;
    const presenceRows=data.presences.filter(p=>{
      const sid=id(p,KEYS.session), s=sessionById.get(sid);
      const aid=id(p,KEYS.activity) || id(s,KEYS.activity);
      const d=val(s,KEYS.sessionDate) ?? val(p,['datePresence','date_presence','datePointage','date_pointage','createdAt','created_at']);
      if(activity!=='all' && aid!==activity) return false;
      if(yearFilter!=='all' && year(d)!==yearFilter) return false;
      const st=normalized(val(p,['statutPresence','statut_presence','statut','status','etat']));
      if(presenceStatus==='present' && !st.includes('PRESENT')) return false;
      if(presenceStatus==='absent' && !st.includes('ABSENT')) return false;
      return true;
    });
    const present=presenceRows.filter(p=>normalized(val(p,['statutPresence','statut_presence','statut','status','etat'])).includes('PRESENT')).length;
    const absent=presenceRows.filter(p=>normalized(val(p,['statutPresence','statut_presence','statut','status','etat'])).includes('ABSENT')).length;
    const recorded=present+absent;
    const uniqueCount=participantIds.length;
    const frequency=uniqueCount ? registrations.length/uniqueCount : 0;
    const byActivity=countBy(registrations.map(r=>label(val(activityById.get(id(r,KEYS.activity)),['titre','title','libelle'])))).slice(0,8);
    const gender=countBy(people.map(p=>label(val(p,['sexe','gender','genre']))));
    const ages=countBy(people.map(p=>ageBand(ageAt(val(p,['dateNaissance','date_naissance','dateOfBirth']),yearFilter))));
    const educationRows=countBy(people.map(p=>label(val(p,['niveauEtude','niveau_etude','niveau','educationLevel']))));
    const regions=countBy(people.map(p=>label(val(p,['region','nomRegion','nom_region']))));
    const cities=countBy(people.map(p=>label(val(p,['ville','city','commune']))));
    const statusRows=countBy(registrations.map(r=>label(val(r,['statut','status','statutInscription','statut_inscription']))));
    const monthNames=['Jan','Fév','Mar','Avr','Mai','Juin','Juil','Août','Sep','Oct','Nov','Déc'];
    const monthCounts=new Map<number,number>();
    registrations.forEach(r=>{const d=String(val(r,KEYS.registrationDate)??'');const m=/^\d{4}-(\d{2})/.exec(d);if(m){const n=Number(m[1]);if(n>=1&&n<=12)monthCounts.set(n,(monthCounts.get(n)??0)+1);}});
    const monthly=Array.from(monthCounts.entries()).sort((a,b)=>a[0]-b[0]).map(([m,value])=>({name:monthNames[m-1],value}));
    const activitySummary=data.activities.filter(a=>activity==='all'||id(a,['idActivite','id_activite','id'])===activity).map(a=>{
      const aid=id(a,['idActivite','id_activite','id']);
      const count=registrations.filter(r=>id(r,KEYS.activity)===aid).length;
      const cap=Number(val(a,['capacite','capacity','nombrePlaces','nombre_places']));
      return {name:label(val(a,['titre','title','libelle'])), registrations:count, capacity:Number.isFinite(cap)?cap:0, fill:cap>0?Math.min(100,count/cap*100):null};
    }).sort((a,b)=>b.registrations-a.registrations).slice(0,10);
    return {registrations,people,uniqueCount,recurrent,newParticipants,present,absent,recorded,participationRate:recorded?present/recorded*100:null,absenceRate:recorded?absent/recorded*100:null,frequency,byActivity,gender,ages,educationRows,regions,cities,statusRows,monthly,activitySummary};
  },[data,activity,yearFilter,session,ageGroupFilter,startDate,endDate,type,sex,education,profession,city,region,registrationStatus,presenceStatus]);

  const reset=()=>{setActivity('all');setYearFilter('all');setSession('all');setAgeGroupFilter('all');setStartDate('');setEndDate('');setType('all');setSex('all');setEducation('all');setProfession('all');setCity('all');setRegion('all');setRegistrationStatus('all');setPresenceStatus('all');};
  const exportRows = result?.activitySummary ?? [];
  const exportCsv=()=>{
    const rows=[['Activité','Inscriptions','Capacité','Taux de remplissage'],...exportRows.map(r=>[r.name,r.registrations,r.capacity||'Non renseignée',r.fill===null?'Non disponible':`${r.fill.toFixed(1)}%`])];
    const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob); const a=document.createElement('a');a.href=url;a.download='rapport-youth-computing.csv';a.click();URL.revokeObjectURL(url);
  };
  const exportExcel=()=>{
    const table=`<table><tr><th>Activité</th><th>Inscriptions</th><th>Capacité</th><th>Taux de remplissage</th></tr>${exportRows.map(r=>`<tr><td>${r.name}</td><td>${r.registrations}</td><td>${r.capacity||'Non renseignée'}</td><td>${r.fill===null?'Non disponible':r.fill.toFixed(1)+'%'}</td></tr>`).join('')}</table>`;
    const blob=new Blob([`<html><meta charset="utf-8"><body>${table}</body></html>`],{type:'application/vnd.ms-excel'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='rapport-youth-computing.xls';a.click();URL.revokeObjectURL(url);
  };
  const select=(title:string,value:string,set:(v:string)=>void,items:string[])=> <label className="decision-filter"><span>{title}</span><select value={value} onChange={e=>set(e.target.value)}><option value="all">Tous</option>{items.map(x=><option key={x} value={x}>{x}</option>)}</select></label>;
  const chart=(title:string,rows:{name:string;value:number}[])=> <article className="decision-chart"><h3>{title}</h3>{rows.length?<ResponsiveContainer width="100%" height={230}><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="name" tick={{fontSize:10}}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="value" name="Participants" fill="#2855C5" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer>:<p className="decision-empty">Données non disponibles</p>}</article>;

  return <section className="decision-dashboard">
    <div className="decision-heading"><div><span className="eyebrow">ANALYSE APPROFONDIE</span><h2>Tableau de bord décisionnel</h2><p>Analyse croisée des inscriptions, de la participation et des profils.</p></div>
      <div className="decision-actions"><button onClick={exportCsv}><Download size={15}/> CSV</button><button onClick={exportExcel}><FileSpreadsheet size={15}/> Excel</button><button onClick={()=>window.print()}><Printer size={15}/> PDF / Imprimer</button></div>
    </div>
    <div className="decision-filters">
      <label className="decision-filter"><span>Activité</span><select value={activity} onChange={e=>setActivity(e.target.value)}><option value="all">Toutes</option>{options.activities.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label className="decision-filter"><span>Année</span><select value={yearFilter} onChange={e=>setYearFilter(e.target.value)}><option value="all">Toutes</option>{options.years.map(y=><option key={y}>{y}</option>)}</select></label>
      <label className="decision-filter"><span>Date début</span><input type="date" value={startDate} onChange={e=>setStartDate(e.target.value)}/></label>
      <label className="decision-filter"><span>Date fin</span><input type="date" value={endDate} onChange={e=>setEndDate(e.target.value)}/></label>
      {select('Type d’activité',type,setType,options.types)}
      <label className="decision-filter"><span>Session</span><select value={session} onChange={e=>setSession(e.target.value)}><option value="all">Toutes</option>{options.sessions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      {select('Tranche d’âge',ageGroupFilter,setAgeGroupFilter,['Moins de 18 ans','18–24 ans','25–34 ans','35–44 ans','45 ans et plus','Non renseigné'])}
      {select('Sexe',sex,setSex,options.sexes)}
      {select('Niveau d’étude',education,setEducation,options.education)}
      {select('Profession',profession,setProfession,options.professions)}
      {select('Ville',city,setCity,options.cities)}
      {select('Région',region,setRegion,options.regions)}
      {select('Statut inscription',registrationStatus,setRegistrationStatus,options.statuses)}
      <label className="decision-filter"><span>Présence</span><select value={presenceStatus} onChange={e=>setPresenceStatus(e.target.value)}><option value="all">Tous</option><option value="present">Présent</option><option value="absent">Absent</option></select></label>
      <button className="decision-reset" onClick={reset}><RotateCcw size={14}/> Réinitialiser</button>
    </div>
    {!data || !result ? <p className="decision-empty">Chargement des données analytiques…</p> : <>
      <div className="decision-kpis">
        <div><span>Participants uniques</span><strong>{result.uniqueCount.toLocaleString('fr-FR')}</strong></div>
        <div><span>Inscriptions filtrées</span><strong>{result.registrations.length.toLocaleString('fr-FR')}</strong></div>
        <div><span>Nouveaux participants*</span><strong>{result.newParticipants.toLocaleString('fr-FR')}</strong></div>
        <div><span>Participants récurrents*</span><strong>{result.recurrent.toLocaleString('fr-FR')}</strong></div>
        <div><span>Participations moyennes / personne</span><strong>{result.uniqueCount?result.frequency.toFixed(2).replace('.',','):'—'}</strong></div>
        <div><span>Taux de participation</span><strong>{result.participationRate===null?'Non disponible':`${result.participationRate.toFixed(1).replace('.',',')} %`}</strong></div>
        <div><span>Taux d’absentéisme</span><strong>{result.absenceRate===null?'Non disponible':`${result.absenceRate.toFixed(1).replace('.',',')} %`}</strong></div>
        <div><span>Présents / absents pointés</span><strong>{result.present} / {result.absent}</strong></div>
      </div>
      <p className="decision-note">* Nouveau / récurrent est calculé sur l’ensemble des inscriptions chargées dans la base (une personne ayant plusieurs inscriptions est considérée comme récurrente). Le taux de présence est calculé uniquement sur les pointages présents ou absents ; les non pointés sont exclus.</p>
      <div className="decision-chart-grid">
        {chart('Profils par sexe',result.gender)}
        {chart('Profils par tranche d’âge',result.ages)}
        {chart('Niveau d’étude',result.educationRows)}
        {chart('Participants par région',result.regions)}
        {chart('Participants par ville',result.cities)}
        {chart('Statuts des inscriptions',result.statusRows)}
        {chart('Inscriptions par mois',result.monthly)}
        {chart('Activités les plus fréquentées',result.byActivity)}
      </div>
      <article className="decision-table-card"><h3>Capacité et fréquentation des activités</h3><div className="table-scroll"><table><thead><tr><th>Activité</th><th>Inscriptions</th><th>Capacité</th><th>Remplissage</th></tr></thead><tbody>{result.activitySummary.map((r,i)=><tr key={`${r.name}-${i}`}><td>{r.name}</td><td>{r.registrations}</td><td>{r.capacity||'Non renseignée'}</td><td>{r.fill===null?'Non disponible':`${r.fill.toFixed(1).replace('.',',')} %`}</td></tr>)}</tbody></table></div></article>
    </>}
  </section>;
}
