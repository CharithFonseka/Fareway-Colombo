import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { TextField } from '../../components/TextField'
import { formatLkr, useOperationsQuery } from './operations-data'
import { ActiveBadge, Filter, QueryView, SaveDialog, SelectField, activeOptions, input, matches, preferences } from './ConfigurationShared'
import { rateStatus, type Company, type Catalog, type Rate } from './configuration-data'

const cycles = [{value:'DAILY',label:'Daily'},{value:'MONTHLY',label:'Monthly'}]

export function CorporateAccountsPage() {
    const query = useOperationsQuery<Company[]>('/corporate/accounts')
    const catalog = useOperationsQuery<Catalog>('/catalog/admin')
    const rates = useOperationsQuery<Rate[]>('/catalog/price-rules')
    const [search,setSearch] = useState('')
    const [cycle,setCycle] = useState('')
    const [status,setStatus] = useState('')
    const [selected,setSelected] = useState('')
    const [edit,setEdit] = useState<Company|'new'>()
    const [notice,setNotice] = useState('')
    const coverage = catalog.result.status === 'success' && rates.result.status === 'success'
        ? {catalog:catalog.result.data,rates:rates.result.data} : undefined
    return <section className="operations admin-page">
        <header className="operation-heading"><div><h1>Corporate accounts</h1><p>Company profiles and contract billing</p></div><Button onClick={()=>setEdit('new')}>Add company</Button></header>
        <div className="admin-filters"><input className="form-control search-input" aria-label="Search company" placeholder="Search company / email" value={search} onChange={e=>setSearch(e.target.value)}/><Filter label="Billing cycle" value={cycle} onChange={setCycle} options={[{value:'',label:'All cycles'},...cycles]}/><Filter label="Account status" value={status} onChange={setStatus} options={activeOptions}/></div>
        {notice&&<p role="status" className="inline-notice success">{notice}</p>}
        <QueryView query={query}>{data=>{
            const rows=data.filter(c=>matches(c.customer.name+' '+c.registered_email,search)&&(!cycle||c.billing_cycle===cycle)&&(!status||String(c.is_active)===status))
            const company=rows.find(c=>c.id===selected)??rows[0]
            const missing = company && coverage ? coverage.catalog.items.filter(item=>item.is_active).flatMap(item=>coverage.catalog.services.filter(service=>service.is_active&&!coverage.rates.some(rate=>rate.corporate_account_id===company.id&&rate.item_type_id===item.id&&rate.service_type_id===service.id&&rateStatus(rate)==='Active'))).length : undefined
            return <div className="admin-split"><Card title="Company directory"><DataTable caption="Company directory"><thead><tr><th>Company</th><th>Cycle</th><th>Terms</th><th>Outstanding</th><th>Status</th><th>Action</th></tr></thead><tbody>{rows.map(c=><tr key={c.id}><td><strong>{c.customer.name}</strong></td><td>{cycles.find(v=>v.value===c.billing_cycle)?.label}</td><td>{c.credit_days} d</td><td>{formatLkr(c.outstandingLkr)}</td><td><ActiveBadge active={c.is_active}/></td><td><button className="plain-action table-action" onClick={()=>setSelected(c.id)}>View →</button></td></tr>)}{!rows.length&&<tr><td colSpan={6}>No matching companies.</td></tr>}</tbody></DataTable><footer className="table-footer">Showing {rows.length} records</footer></Card>
            {company&&<Card title={company.customer.name}><dl className="record-details"><div><dt>Registered email</dt><dd>{company.registered_email}</dd></div><div><dt>Billing cycle</dt><dd>{company.billing_cycle}</dd></div><div><dt>Credit days</dt><dd>{company.credit_days}</dd></div><div><dt>Mobile</dt><dd>{company.customer.mobile??'—'}</dd></div><div><dt>Outstanding</dt><dd>{formatLkr(company.outstandingLkr)}</dd></div></dl>
                {missing!==undefined&&<p>{missing} missing active contract rate combinations.</p>}
                <Link className="button button--primary full-width" to={'/staff/pricing?category=CORPORATE&account='+company.id}>View contract prices</Link><Button className="full-width" variant="secondary" onClick={()=>setEdit(company)}>Edit account</Button>
                <h3>Recent orders</h3>{company.customer.laundry_order.length?company.customer.laundry_order.map(order=><p key={order.id}><Link className="table-action" to={'/staff/orders/'+order.id}>{order.order_ref} →</Link> · {order.status}</p>):<p>No orders.</p>}
                <h3>Recent invoices</h3>{company.recentInvoices.length?company.recentInvoices.map(invoice=><p key={invoice.invoice_no}>{invoice.invoice_no} · {formatLkr(invoice.total_lkr)} · {invoice.status}</p>):<p>No invoices.</p>}
            </Card>}</div>
        }}</QueryView>
        {edit&&<CompanyForm company={edit==='new'?undefined:edit} onClose={()=>setEdit(undefined)} onSaved={()=>{setEdit(undefined);setNotice('Company saved.');query.reload()}}/>}
    </section>
}

function CompanyForm({company,onClose,onSaved}:{company?:Company;onClose:()=>void;onSaved:()=>void}){
    return <SaveDialog title={company?'Edit account':'Add company'} description="Changing the registered email invalidates existing secure invoice links." path={'/corporate/accounts'+(company?'/'+company.id:'')} method={company?'PATCH':'POST'} onClose={onClose} onSaved={onSaved}
        payload={f=>({name:input(f,'name'),registeredEmail:input(f,'email'),billingCycle:input(f,'cycle'),creditDays:Number(input(f,'days')),mobile:input(f,'mobile')||null,notificationChannel:input(f,'channel')||null,...(company?{isActive:input(f,'active')==='true'}:{})})}>
        <TextField name="name" label="Company name" required maxLength={120} defaultValue={company?.customer.name}/><TextField name="email" label="Registered email" required type="email" defaultValue={company?.registered_email}/><TextField name="mobile" label="Mobile (international format)" defaultValue={company?.customer.mobile??''}/><SelectField name="cycle" label="Billing cycle" options={cycles} value={company?.billing_cycle??'MONTHLY'}/><TextField name="days" label="Credit days" type="number" required min={0} step={1} defaultValue={company?.credit_days??0}/><SelectField name="channel" label="Notification preference" options={preferences} value={company?.customer.notification_channel??''} required={false}/>{company&&<SelectField name="active" label="Account status" options={activeOptions.slice(1)} value={String(company.is_active)}/>}
    </SaveDialog>
}
