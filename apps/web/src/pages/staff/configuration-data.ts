export interface CatalogEntry { id: string; name: string; is_active: boolean; handling_note?: string | null }
export interface Tier extends CatalogEntry { turnaround_hours: number; surcharge_percent: string }
export interface Catalog { items: CatalogEntry[]; services: CatalogEntry[]; tiers: Tier[] }
export interface Rate { id: string; customer_type: string; corporate_account_id: string | null; item_type_id: string; service_type_id: string; unit_price_lkr: string; effective_from: string; effective_until: string | null }
export interface Company { id: string; customer_id: string; registered_email: string; billing_cycle: 'DAILY' | 'MONTHLY'; credit_days: number; is_active: boolean; outstandingLkr: string; recentInvoices: {invoice_no:string;status:string;total_lkr:string}[]; customer: { name: string; mobile: string | null; notification_channel: string | null; laundry_order: {id:string;order_ref:string;status:string}[] } }
export interface Customer { id:string; name:string; customer_type:string; mobile:string|null; email:string|null; notification_channel:string|null; is_active:boolean; guest_stay?: { id:string; checked_out_at:string|null; room:{room_no:string} }[]; laundry_order?: {id:string;order_ref:string}[] }
export function rateStatus(rate: Rate, time = Date.now()) {
    return Date.parse(rate.effective_from)>time ? 'Future' : rate.effective_until && Date.parse(rate.effective_until)<=time ? 'Historical' : 'Active'
}
