import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Button} from '../../components/Button'
import {Card} from '../../components/Card'
import {DataTable} from '../../components/DataTable'
import {TextField} from '../../components/TextField'
import {useOperationsQuery} from './operations-data'
import {ActiveBadge,Filter,QueryView,SaveDialog,SelectField,Tabs,activeOptions,input,matches,usePricePermission} from './ConfigurationShared'
import {rateStatus,type Catalog,type CatalogEntry,type Rate,type Tier} from './configuration-data'

const requiredServices = ['Wash & Fold', 'Wash & Iron/Press', 'Iron/Press Only', 'Dry Cleaning', 'Stain Removal/Special Treatment']
const normalizeServiceName = (name:string) => name.toLowerCase().replace(/[^a-z]/g,'')

export function CatalogPage(){
    const catalog=useOperationsQuery<Catalog>('/catalog/admin'), rates=useOperationsQuery<Rate[]>('/catalog/price-rules')
    const [tab,setTab]=useState('items'),[search,setSearch]=useState(''),[status,setStatus]=useState('')
    const [edit,setEdit]=useState<{kind:'items'|'services';entry?:CatalogEntry}>(),[notice,setNotice]=useState('')
    return <section className="operations admin-page"><header className="operation-heading"><div><h1>Item & service catalog</h1><p>Manage active garments and service choices</p></div><Button onClick={()=>setEdit({kind:tab==='items'?'items':'services'})}>Add {tab==='items'?'item':'service'}</Button></header>
        <Tabs current={tab} onChange={setTab} values={[{value:'items',label:'Items'},{value:'services',label:'Services'}]}/>
        <div className="admin-filters"><input className="form-control search-input" aria-label="Search catalog" placeholder="Search garment or service" value={search} onChange={e=>setSearch(e.target.value)}/><Filter label="Status" value={status} onChange={setStatus} options={activeOptions}/></div>
        {notice&&<p className="inline-notice success" role="status">{notice}</p>}
        <QueryView query={catalog}>{data=><><div className="admin-split"><Card title={tab==='items'?'Garment types':'Service types'}><DataTable caption="Catalog"><thead><tr><th>Name</th>{tab==='items'&&<><th>Handling note</th><th>Guest / walk-in price coverage</th></>}<th>Status</th><th>Action</th></tr></thead><tbody>
            {(tab==='items'?data.items:data.services).filter(row=>matches(row.name,search)&&(!status||String(row.is_active)===status)).map(row=><tr key={row.id}><td><strong>{row.name}</strong></td>{tab==='items'&&<><td>{row.handling_note??'—'}</td><td>{rates.result.status==='success'?data.services.some(service=>service.is_active)&&data.services.filter(service=>service.is_active).every(service=>['GUEST','WALK_IN'].every(type=>rates.result.status==='success'&&rates.result.data.some(rate=>rate.item_type_id===row.id&&rate.service_type_id===service.id&&rate.customer_type===type&&rateStatus(rate)==='Active')))?'Complete':<Link className="table-action" to="/staff/pricing">Missing rates</Link>:'Unavailable'}</td></>}<td><ActiveBadge active={row.is_active}/></td><td><button className="plain-action table-action" onClick={()=>setEdit({kind:tab==='items'?'items':'services',entry:row})}>Edit →</button></td></tr>)}
        </tbody></DataTable></Card><Card title="Service types"><div className="record-details">{data.services.map(service=><div key={service.id}><button className="plain-action table-action" onClick={()=>setEdit({kind:'services',entry:service})}>{service.name}</button><ActiveBadge active={service.is_active}/></div>)}</div><Button variant="secondary" className="full-width" onClick={()=>setEdit({kind:'services'})}>Add service</Button></Card></div>
        {tab==='services'&&<Card title="SRS service checklist">{requiredServices.map(name=><div key={name} className="record-details"><div><span>{name}</span><span>{data.services.some(service=>service.is_active&&normalizeServiceName(service.name)===normalizeServiceName(name))?'Configured':'Review required'}</span></div></div>)}</Card>}</>}</QueryView>
        {edit&&<SaveDialog title={(edit.entry?'Edit ':'Add ')+(edit.kind==='items'?'item':'service')} path={'/catalog/'+edit.kind+(edit.entry?'/'+edit.entry.id:'')} method={edit.entry?'PATCH':'POST'} onClose={()=>setEdit(undefined)} onSaved={()=>{setEdit(undefined);setNotice('Catalog saved.');catalog.reload();rates.reload()}} payload={f=>({name:input(f,'name'),...(edit.kind==='items'?{handlingNote:input(f,'note')}:{}),...(edit.entry?{isActive:input(f,'active')==='true'}:{})})}>
            <TextField name="name" label="Name" required maxLength={edit.kind==='items'?100:80} defaultValue={edit.entry?.name}/>{edit.kind==='items'&&<TextField name="note" label="Handling note" maxLength={300} defaultValue={edit.entry?.handling_note??''}/>}{edit.entry&&<SelectField name="active" label="Status" options={activeOptions.slice(1)} value={String(edit.entry.is_active)}/>}
        </SaveDialog>}
    </section>
}
const requiredTiers = [{name:'Normal',hours:24},{name:'Express',hours:12},{name:'Fast',hours:4}]
export function TiersPage(){
    const catalog=useOperationsQuery<Catalog>('/catalog/admin'), allowed=usePricePermission()
    const [edit,setEdit]=useState<Tier|'new'>(),[notice,setNotice]=useState('')
    return <section className="operations admin-page"><header className="operation-heading"><div><h1>Service tiers</h1><p>Turnaround starts after verified receipt</p></div><Button disabled={!allowed} onClick={()=>setEdit('new')}>Add tier</Button></header>
        {!allowed&&<p className="inline-notice">EDIT_PRICES permission required to change tiers.</p>}
        {notice&&<p className="inline-notice success" role="status">{notice}</p>}
        <QueryView query={catalog}>{data=><>{requiredTiers.filter(expected=>!data.tiers.some(tier=>tier.is_active&&tier.name.toLowerCase()===expected.name.toLowerCase()&&tier.turnaround_hours===expected.hours)).map(expected=><p key={expected.name} className="inline-notice">SRS baseline: {expected.name} requires an active {expected.hours}-hour tier. Review current configuration.</p>)}<div className="metrics-grid three-metrics">{data.tiers.filter(t=>t.is_active).map(t=><Card key={t.id} title={t.name}><strong className="tier-number">{t.turnaround_hours}h</strong><p>Turnaround from receipt</p><dl className="record-details"><div><dt>Surcharge</dt><dd>{t.surcharge_percent}%</dd></div></dl><Button className="full-width" variant="secondary" disabled={!allowed} onClick={()=>setEdit(t)}>Edit tier</Button></Card>)}</div>
        <Card title="Current tier configuration"><DataTable caption="Service tiers"><thead><tr><th>Tier</th><th>Duration</th><th>Surcharge</th><th>Pricing scope</th><th>Status</th><th>Action</th></tr></thead><tbody>{data.tiers.map(t=><tr key={t.id}><td><strong>{t.name}</strong></td><td>{t.turnaround_hours} hours</td><td>{t.surcharge_percent}%</td><td>New requests</td><td><ActiveBadge active={t.is_active}/></td><td><Button variant="secondary" disabled={!allowed} onClick={()=>setEdit(t)}>Edit →</Button></td></tr>)}</tbody></DataTable></Card></>}</QueryView>
        {edit&&<SaveDialog title={edit==='new'?'Add tier':'Edit tier'} description="Existing orders retain their captured surcharge and turnaround. The server protects tiers already in use." path={'/catalog/tiers'+(edit==='new'?'':'/'+edit.id)} method={edit==='new'?'POST':'PATCH'} onClose={()=>setEdit(undefined)} onSaved={()=>{setEdit(undefined);setNotice('Tier saved.');catalog.reload()}} payload={f=>({name:input(f,'name'),turnaroundHours:Number(input(f,'hours')),surchargePercent:input(f,'surcharge'),...(edit==='new'?{}:{isActive:input(f,'active')==='true'})})}>
            <TextField name="name" label="Tier name" required maxLength={30} defaultValue={edit==='new'?'':edit.name}/><TextField name="hours" label="Turnaround hours" type="number" required min={1} step={1} defaultValue={edit==='new'?undefined:edit.turnaround_hours}/><TextField name="surcharge" label="Surcharge percent" type="number" required min={0} max={9999.99} step="0.01" defaultValue={edit==='new'?undefined:edit.surcharge_percent}/>{edit!=='new'&&<SelectField name="active" label="Status" options={activeOptions.slice(1)} value={String(edit.is_active)}/>}
        </SaveDialog>}
    </section>
}
