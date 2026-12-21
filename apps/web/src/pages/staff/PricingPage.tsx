import {useState} from 'react'
import {useSearchParams} from 'react-router-dom'
import {Button} from '../../components/Button'
import {Card} from '../../components/Card'
import {DataTable} from '../../components/DataTable'
import {Badge} from '../../components/Badge'
import {TextField} from '../../components/TextField'
import {formatDateTime,formatLkr,useOperationsQuery} from './operations-data'
import {Filter,QueryView,SaveDialog,SelectField,Tabs,colomboDate,input,matches,nextDate,usePricePermission} from './ConfigurationShared'
import {rateStatus,type Catalog,type Company,type Rate} from './configuration-data'

const categories=[{value:'GUEST',label:'Guest'},{value:'WALK_IN',label:'Walk-in'},{value:'CORPORATE',label:'Corporate'}]
export function PricingPage(){
    const [params,setParams]=useSearchParams()
    const category=categories.some(c=>c.value===params.get('category'))?params.get('category')!:'WALK_IN'
    const account=params.get('account')??''
    const catalog=useOperationsQuery<Catalog>('/catalog/admin'),companies=useOperationsQuery<Company[]>('/corporate/accounts'),rates=useOperationsQuery<Rate[]>('/catalog/price-rules')
    const [search,setSearch]=useState(''),[status,setStatus]=useState(''),[service,setService]=useState(''),[date,setDate]=useState('')
    const [edit,setEdit]=useState<{rate?:Rate;item?:string;service?:string}>(),[notice,setNotice]=useState('')
    const allowed=usePricePermission()
    const scopeReady=category!=='CORPORATE'||companies.result.status==='success'&&companies.result.data.some(c=>c.id===account&&c.is_active)
    return <section className="operations admin-page"><header className="operation-heading"><div><h1>Pricing tables</h1><p>Rates in LKR · Effective dates</p></div><Button disabled={!allowed||!scopeReady||catalog.result.status!=='success'} onClick={()=>setEdit({})}>Add rate</Button></header>
        <Tabs current={category} values={categories} onChange={value=>{setParams({category:value});setEdit(undefined)}}/>
        {category==='CORPORATE'&&<QueryView query={companies}>{data=><div className="admin-filters"><Filter label="Corporate account" value={account} onChange={value=>{setParams({category,account:value});setEdit(undefined)}} options={[{value:'',label:'Select corporate account'},...data.map(c=>({value:c.id,label:c.customer.name+(c.is_active?'':' (inactive)')}))]}/></div>}</QueryView>}
        {!allowed&&<p className="inline-notice">EDIT_PRICES permission required to change rates.</p>}
        {notice&&<p className="inline-notice success" role="status">{notice}</p>}
        <QueryView query={catalog}>{data=><QueryView query={rates}>{all=>{
            const scope=all.filter(r=>r.customer_type===category&&(category==='CORPORATE'?r.corporate_account_id===account:!r.corporate_account_id))
            const at=date?Date.parse(date+'T00:00:00+05:30'):Date.now()
            const itemName=(id:string)=>data.items.find(i=>i.id===id)?.name??'Unavailable'
            const serviceName=(id:string)=>data.services.find(i=>i.id===id)?.name??'Unavailable'
            const missing=data.items.filter(i=>i.is_active).flatMap(i=>data.services.filter(s=>s.is_active&&!scope.some(r=>r.item_type_id===i.id&&r.service_type_id===s.id&&rateStatus(r,at)==='Active')).map(s=>({item:i.id,service:s.id})))
            const visible=scope.filter(r=>matches(itemName(r.item_type_id)+' '+serviceName(r.service_type_id),search)&&(!service||service===r.service_type_id)&&(!status||status===rateStatus(r,at)))
            return <><div className="admin-filters"><input className="form-control search-input" aria-label="Search rates" placeholder="Search item / service" value={search} onChange={e=>setSearch(e.target.value)}/><input className="form-control" aria-label="Effective date" type="date" value={date} onChange={e=>setDate(e.target.value)}/><Filter label="Rate status" value={status} onChange={setStatus} options={[{value:'',label:'All rates'},...['Active','Future','Historical','Missing'].map(v=>({value:v,label:v}))]}/><Filter label="Service" value={service} onChange={setService} options={[{value:'',label:'All services'},...data.services.map(s=>({value:s.id,label:s.name}))]}/></div>
            {category==='CORPORATE'&&!account?<Card title="Corporate rates"><p>Select a company to view its contract rates.</p></Card>:<div className="admin-split"><Card title={categories.find(c=>c.value===category)?.label+' rates'}><DataTable caption="Pricing tables"><thead><tr><th>Garment</th><th>Service</th><th>Rate</th><th>Effective from</th><th>Until</th><th>Status</th><th>Action</th></tr></thead><tbody>{visible.map(r=><tr key={r.id}><td>{itemName(r.item_type_id)}</td><td>{serviceName(r.service_type_id)}</td><td>{formatLkr(r.unit_price_lkr)}</td><td>{formatDateTime(r.effective_from)}</td><td>{formatDateTime(r.effective_until)}</td><td><Badge variant={rateStatus(r,at)==='Active'?'success':'neutral'}>{rateStatus(r,at)}</Badge></td><td><Button variant="secondary" disabled={!allowed||!scopeReady||rateStatus(r)!=='Active'} onClick={()=>setEdit({rate:r})}>Replace</Button></td></tr>)}
            {(!status||status==='Missing')&&missing.filter(r=>matches(itemName(r.item)+' '+serviceName(r.service),search)&&(!service||service===r.service)).map(r=><tr key={r.item+r.service}><td>{itemName(r.item)}</td><td>{serviceName(r.service)}</td><td>—</td><td>—</td><td>—</td><td><Badge variant="warning">Missing</Badge></td><td><Button disabled={!allowed||!scopeReady} variant="secondary" onClick={()=>setEdit(r)}>Add</Button></td></tr>)}</tbody></DataTable></Card><Card title="Rate configuration"><p>{missing.length} missing active item/service combinations for this scope.</p><p>New rates apply to new requests. Existing orders retain captured prices.</p><Button className="full-width" disabled={!allowed||!scopeReady} onClick={()=>setEdit({})}>Add rate</Button></Card></div>}
            {edit&&<RateForm key={category+account+(edit.rate?.id??'new')} scope={category} account={account} data={data} edit={edit} onClose={()=>setEdit(undefined)} onSaved={()=>{setEdit(undefined);setNotice('Rate saved.');rates.reload()}}/>}</>
        }}</QueryView>}</QueryView>
    </section>
}
function RateForm({scope,account,data,edit,onClose,onSaved}:{scope:string;account:string;data:Catalog;edit:{rate?:Rate;item?:string;service?:string};onClose:()=>void;onSaved:()=>void}){
    const previous=edit.rate
    return <SaveDialog title={previous?'Replace rate':'New rate'} description={scope==='CORPORATE'?'Corporate contract price':'Customer category: '+scope} path={previous?'/catalog/price-rules/'+previous.id+'/replace':scope==='CORPORATE'?'/corporate/accounts/'+account+'/price-rules':'/catalog/price-rules'} method="POST" onClose={onClose} onSaved={onSaved}
        payload={f=>({unitPriceLkr:input(f,'price'),effectiveFrom:colomboDate(input(f,'from')),...(!previous?{itemTypeId:input(f,'item'),serviceTypeId:input(f,'service'),...(scope==='CORPORATE'?{}:{customerType:scope}),...(input(f,'until')?{effectiveUntil:colomboDate(input(f,'until'))}:{})}:{})})}
        review={payload=>'Confirm rate '+formatLkr((payload as {unitPriceLkr:string}).unitPriceLkr)+' from '+formatDateTime((payload as {effectiveFrom:string}).effectiveFrom)+'. Existing orders retain their original price.'}>
        {previous?<p>Current rate: {formatLkr(previous.unit_price_lkr)}</p>:<><SelectField label="Garment" name="item" value={edit.item} options={[{value:'',label:'Choose garment'},...data.items.filter(i=>i.is_active).map(i=>({value:i.id,label:i.name}))]}/><SelectField label="Service" name="service" value={edit.service} options={[{value:'',label:'Choose service'},...data.services.filter(s=>s.is_active).map(s=>({value:s.id,label:s.name}))]}/></>}
        <TextField label="Unit rate (LKR)" name="price" type="number" min="0" max="9999999999.99" step="0.01" required defaultValue={previous?.unit_price_lkr}/><TextField label="Effective from (Colombo)" name="from" type="datetime-local" required defaultValue={nextDate()}/>{!previous&&<TextField label="Effective until (optional)" name="until" type="datetime-local"/>}
    </SaveDialog>
}
