import {useState} from 'react'
import {Button} from '../../components/Button'
import {Card} from '../../components/Card'
import {DataTable} from '../../components/DataTable'
import {Badge} from '../../components/Badge'
import {TextField} from '../../components/TextField'
import {formatDateTime,formatLkr,useOperationsQuery} from './operations-data'
import type {AdminStaff} from './admin-data'
import {QueryView,SaveDialog,Tabs,colomboDate,input,nextDate,usePricePermission} from './ConfigurationShared'

interface TaxRate{id:string;percent:string;effective_from:string;set_by_staff_id:string}
export function BillingConfigurationPage(){
    const taxes=useOperationsQuery<TaxRate[]>('/catalog/tax-rates'),threshold=useOperationsQuery<{thresholdLkr:string|null}>('/staff/billing/approval-threshold'),staff=useOperationsQuery<AdminStaff[]>('/staff')
    const [tab,setTab]=useState('tax'),[edit,setEdit]=useState(false),[notice,setNotice]=useState('')
    const allowed=usePricePermission()
    return <section className="operations admin-page"><header className="operation-heading"><div><h1>Billing configuration</h1><p>Effective tax and approval rules</p></div><Button disabled={tab==='tax'&&!allowed} onClick={()=>setEdit(true)}>{tab==='tax'?'Set new tax rate':'Edit threshold'}</Button></header>
    <Tabs values={[{value:'tax',label:'Tax rates'},{value:'threshold',label:'Approval threshold'}]} current={tab} onChange={value=>{setTab(value);setEdit(false)}}/>{notice&&<p role="status" className="inline-notice success">{notice}</p>}
    <QueryView query={taxes}>{data=><QueryView query={threshold}>{setting=>{const active=data.find(t=>Date.parse(t.effective_from)<=Date.now())
        return <><div className="metrics-grid three-metrics"><div className="metric-card"><span>Current tax</span><strong>{active?active.percent+'%':'Not configured'}</strong><small>Effective rate</small></div><div className="metric-card"><span>Approval threshold</span><strong>{setting.thresholdLkr===null?'Not configured':formatLkr(setting.thresholdLkr)}</strong></div><div className="metric-card"><span>Effective date</span><strong className="config-date">{formatDateTime(active?.effective_from??null)}</strong></div></div>
        <div className="admin-split"><Card title={tab==='tax'?'Tax rate history':'Approval threshold'}>
        {tab==='tax'?<DataTable caption="Tax rate history"><thead><tr><th>Rate</th><th>Effective date</th><th>Changed by</th><th>Status</th></tr></thead><tbody>{data.map(t=><tr key={t.id}><td>{t.percent}%</td><td>{formatDateTime(t.effective_from)}</td><td>{staff.result.status==='success'?staff.result.data.find(s=>s.id===t.set_by_staff_id)?.display_name??'—':'—'}</td><td><Badge variant={t.id===active?.id?'success':'neutral'}>{t.id===active?.id?'Active':Date.parse(t.effective_from)>Date.now()?'Future':'Historical'}</Badge></td></tr>)}</tbody></DataTable>:<p>Orders above the configured LKR threshold require authorized approval before final billing.</p>}</Card>
        <Card title={tab==='tax'?'Set new tax rate':'Edit approval threshold'}><p>{tab==='tax'?'The effective tax rate is applied at billing time. Issued invoices retain their tax snapshot.':'The server revalidates approvals against the current total.'}</p><Button disabled={tab==='tax'&&!allowed} className="full-width" onClick={()=>setEdit(true)}>{tab==='tax'?'Review new rate':'Save threshold'}</Button></Card></div>
        {edit&&<SaveDialog title={tab==='tax'?'Set new tax rate':'Approval threshold'} path={tab==='tax'?'/catalog/tax-rates':'/staff/billing/approval-threshold'} method={tab==='tax'?'POST':'PUT'} payload={f=>tab==='tax'?{percent:input(f,'amount'),effectiveFrom:colomboDate(input(f,'from'))}:{thresholdLkr:input(f,'amount')}} onClose={()=>setEdit(false)} onSaved={()=>{setEdit(false);setNotice('Billing configuration saved.');taxes.reload();threshold.reload()}} review={payload=>'Confirm '+(tab==='tax'?(payload as {percent:string}).percent+'% tax from '+formatDateTime((payload as {effectiveFrom:string}).effectiveFrom):formatLkr((payload as {thresholdLkr:string}).thresholdLkr)+' approval threshold')+'.'}>
            <TextField name="amount" label={tab==='tax'?'Tax percentage':'Approval threshold (LKR)'} type="number" min={0} max={tab==='tax'?9999.99:9999999999.99} step="0.01" required defaultValue={tab==='tax'?active?.percent:setting.thresholdLkr??''}/>{tab==='tax'&&<TextField name="from" label="Effective date and time (Colombo)" type="datetime-local" required defaultValue={nextDate()}/>}
        </SaveDialog>}</>
    }}</QueryView>}</QueryView></section>
}
