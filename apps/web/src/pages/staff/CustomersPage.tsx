import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { useOperationsQuery } from './operations-data'
import { ActiveBadge, Filter, QueryView, SaveDialog, SelectField, Tabs, activeOptions, input, matches, preferences } from './ConfigurationShared'
import type { Customer } from './configuration-data'
import { TextField } from '../../components/TextField'

export function CustomersPage() {
    const {state}=useAuth()
    const admin=state.status==='signed-in' && state.user.role==='ADMIN'
    const [category,setCategory]=useState('WALK_IN')
    const [search,setSearch]=useState('')
    const [offset,setOffset]=useState(0)
    const query=useOperationsQuery<Customer[]>(admin?'/staff/orders/customers':'/staff/workspace/customers?category=WALK_IN&limit=50&offset='+offset+'&search='+encodeURIComponent(search.trim()))
    const [preference,setPreference]=useState('all')
    const [status,setStatus]=useState('')
    const [selected,setSelected]=useState('')
    const [edit,setEdit]=useState<Customer>()
    const [notice,setNotice]=useState('')
    return <section className="operations admin-page">
        <header className="operation-heading"><div><h1>Customers</h1><p>Guest and walk-in customer records</p></div></header>
        {admin && <Tabs values={[{value:'GUEST',label:'Guests'},{value:'WALK_IN',label:'Walk-in'}]} current={category} onChange={setCategory}/>}
        <div className="admin-filters"><input className="form-control search-input" aria-label="Search customers" placeholder="Search name / mobile / email" value={search} onChange={e=>{setSearch(e.target.value);setOffset(0)}}/>
            {admin && <><Filter label="Notification preference" value={preference} onChange={setPreference} options={[{value:'all',label:'All preferences'},...preferences]}/><Filter label="Customer status" value={status} onChange={setStatus} options={activeOptions}/></>}
        </div>
        {notice && <p className="inline-notice success" role="status">{notice}</p>}
        <QueryView query={query}>{data=>{
            const rows=data.filter(c=>c.customer_type===category && matches(c.name+' '+(c.mobile??'')+' '+(c.email??''),search) && (preference==='all'||(c.notification_channel??'')===preference)&&(!status||String(c.is_active)===status))
            const person=rows.find(c=>c.id===selected)??rows[0]
            return <div className="admin-split"><Card title="Customers"><DataTable caption="Customer directory"><thead><tr><th>Name</th><th>Mobile</th><th>Type</th><th>Preference</th><th>Action</th></tr></thead><tbody>
                {rows.map(c=><tr key={c.id}><td><strong>{c.name}</strong></td><td>{c.mobile??'—'}</td><td>{c.customer_type==='GUEST'?'Guest':'Walk-in'}</td><td>{preferences.find(p=>p.value===(c.notification_channel??''))?.label??'—'}</td><td><button className="plain-action table-action" onClick={()=>setSelected(c.id)}>View →</button></td></tr>)}
                {!rows.length&&<tr><td colSpan={5}>No matching customers.</td></tr>}</tbody></DataTable><footer className="table-footer">Showing {rows.length} records {!admin&&<><Button variant="secondary" disabled={offset===0} onClick={()=>setOffset(value=>Math.max(0,value-50))}>Previous</Button><Button variant="secondary" disabled={data.length<50} onClick={()=>setOffset(value=>value+50)}>Next</Button></>}</footer></Card>
                {person&&<Card title="Customer preference"><h3>{person.name}</h3><dl className="record-details"><div><dt>Mobile</dt><dd>{person.mobile??'—'}</dd></div><div><dt>Email</dt><dd>{person.email??'—'}</dd></div><div><dt>Preference</dt><dd>{preferences.find(p=>p.value===(person.notification_channel??''))?.label??'—'}</dd></div></dl>
                <dl className="record-details">{person.guest_stay?.[0]&&<div><dt>Latest stay</dt><dd>Room {person.guest_stay[0].room.room_no} · {person.guest_stay[0].checked_out_at?'Checked out':'Checked in'}</dd></div>}<div><dt>Latest order</dt><dd>{person.laundry_order?.[0]?<Link className="table-action" to={'/staff/'+(admin?'orders':'intake')+'/'+person.laundry_order[0].id}>{person.laundry_order[0].order_ref} →</Link>:'No orders'}</dd></div></dl>
                {admin && <><ActiveBadge active={person.is_active}/><Button className="full-width" onClick={()=>setEdit(person)}>Edit customer</Button></>}</Card>}</div>
        }}</QueryView>
        {edit&&<SaveDialog title="Edit customer" path={'/staff/orders/customers/'+edit.id} method="PATCH" payload={f=>({name:input(f,'name'),mobile:input(f,'mobile')||null,email:input(f,'email')||null,channel:input(f,'channel')||null})} onClose={()=>setEdit(undefined)} onSaved={()=>{setEdit(undefined);setNotice('Customer saved.');query.reload()}}>
            <TextField name="name" label="Name" defaultValue={edit.name} required maxLength={120}/><TextField name="mobile" label="Mobile" defaultValue={edit.mobile??''} required={edit.customer_type==='WALK_IN'}/><TextField name="email" label="Email" type="email" defaultValue={edit.email??''}/><SelectField label="Notification preference" name="channel" options={preferences} value={edit.notification_channel??''} required={false}/>
        </SaveDialog>}
    </section>
}
