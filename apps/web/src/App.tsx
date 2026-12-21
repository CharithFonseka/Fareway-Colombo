import {
  BrowserRouter,
  Route,
  Routes,
} from 'react-router-dom'

import { AuthProvider } from './auth/AuthProvider'
import {
  RequireStaff,
  RequireModule,
} from './auth/RequireStaff'
import { staffModules } from './auth/navigation'

import { MainLayout } from './layouts/MainLayout'
import { StaffLayout } from './layouts/StaffLayout'

import { HomePage } from './pages/HomePage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { LoginPage } from './pages/staff/LoginPage'
import { AccountPage } from './pages/staff/AccountPage'
import { StaffAccountsPage } from './pages/staff/StaffAccountsPage'
import { HotelManagementPage } from './pages/staff/HotelManagementPage'
import { QrManagementPage } from './pages/staff/QrManagementPage'
import { CustomersPage } from './pages/staff/CustomersPage'
import { CorporateAccountsPage } from './pages/staff/CorporateAccountsPage'
import { CatalogPage, TiersPage } from './pages/staff/CatalogPage'
import { PricingPage } from './pages/staff/PricingPage'
import { BillingConfigurationPage } from './pages/staff/BillingConfigurationPage'
import { ApprovalCentrePage } from './pages/staff/ApprovalCentrePage'
import { CorporateBillingPage } from './pages/staff/CorporateBillingPage'
import { FinancialRecordsPage } from './pages/staff/FinancialRecordsPage'
import { DayEndPage } from './pages/staff/DayEndPage'
import { ReportsPage } from './pages/staff/ReportsPage'
import { NotificationMonitorPage } from './pages/staff/NotificationMonitorPage'
import { AuditHistoryPage } from './pages/staff/AuditHistoryPage'
import { StaffNotificationsPage } from './pages/staff/StaffNotificationsPage'
import { CounterIntakePage, CounterHandoffPage } from './pages/staff/CounterQueuePage'
import { QrEntryPage } from './pages/QrEntryPage'
import { StaffHomePage } from './pages/staff/StaffHomePage'
import { StaffModulePage } from './pages/staff/StaffModulePage'

import './App.css'
import { Orders } from './pages/staff/Operations'
import {lazy,Suspense,type ComponentType} from 'react'

const CounterNewOrderPage=lazy(()=>import('./pages/staff/CounterNewOrderPage').then(module=>({default:module.CounterNewOrderPage})))
const InternalLaundryPage=lazy(()=>import('./pages/staff/CounterNewOrderPage').then(module=>({default:module.InternalLaundryPage})))
const GuestFolioPage=lazy(()=>import('./pages/staff/GuestFolioPage').then(module=>({default:module.GuestFolioPage})))
const ProcessingPage=lazy(()=>import('./pages/staff/ProcessingPage').then(module=>({default:module.ProcessingPage})))
const ReadyStagingPage=lazy(()=>import('./pages/staff/ProcessingPage').then(module=>({default:module.ReadyStagingPage})))
const RoomBoyNewOrderPage=lazy(()=>import('./pages/staff/CounterNewOrderPage').then(module=>({default:module.RoomBoyNewOrderPage})))
const CustomerOrderPage=lazy(()=>import('./pages/customer/CustomerOrderPage').then(module=>({default:module.CustomerOrderPage})))
const GuestHistoryPage=lazy(()=>import('./pages/customer/CustomerHistoryPages').then(module=>({default:module.GuestHistoryPage})))
const WalkInTrackingPage=lazy(()=>import('./pages/customer/CustomerHistoryPages').then(module=>({default:module.WalkInTrackingPage})))
const CorporateInvoicePage=lazy(()=>import('./pages/customer/CustomerHistoryPages').then(module=>({default:module.CorporateInvoicePage})))

const implementedModules: Record<string, ComponentType> = {
  orders: Orders, team: StaffAccountsPage, hotel: HotelManagementPage, qr: QrManagementPage,
  customers: CustomersPage, corporate: CorporateAccountsPage, catalog: CatalogPage, tiers: TiersPage, pricing: PricingPage, 'billing-config': BillingConfigurationPage,
  approvals: ApprovalCentrePage, 'corporate-billing': CorporateBillingPage,
  billing: FinancialRecordsPage, folios: GuestFolioPage, 'day-end': DayEndPage,
  reports: ReportsPage, 'notification-delivery': NotificationMonitorPage, audit: AuditHistoryPage, notifications: StaffNotificationsPage,
  intake: CounterIntakePage, 'new-order': CounterNewOrderPage, internal: InternalLaundryPage, handoff: CounterHandoffPage,
  processing: ProcessingPage, 'ready-staging': ReadyStagingPage, 'new-guest-request': RoomBoyNewOrderPage,
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="staff/login" element={<LoginPage />} />
          <Route path="order" element={<QrEntryPage />} />
          <Route path="guest/order" element={<Suspense fallback={<p role="status">Loading laundry service…</p>}><CustomerOrderPage key="guest" type="GUEST" /></Suspense>} />
          <Route path="walk-in/order" element={<Suspense fallback={<p role="status">Loading laundry service…</p>}><CustomerOrderPage key="walk" type="WALK_IN" /></Suspense>} />
          <Route path="corporate/order" element={<Suspense fallback={<p role="status">Loading laundry service…</p>}><CustomerOrderPage key="company" type="CORPORATE" /></Suspense>} />
          <Route path="guest/history" element={<Suspense fallback={<p role="status">Loading…</p>}><GuestHistoryPage /></Suspense>} />
          <Route path="walk-in/track" element={<Suspense fallback={<p role="status">Loading…</p>}><WalkInTrackingPage /></Suspense>} />
          <Route path="corporate/invoice" element={<Suspense fallback={<p role="status">Loading…</p>}><CorporateInvoicePage /></Suspense>} />
          <Route element={<MainLayout />}>
            <Route index element={<HomePage />} />

            <Route
              path="*"
              element={
                <PlaceholderPage
                  title="Page Not Found"
                  description="The requested page could not be found."
                />
              }
            />
          </Route>

          <Route
            path="staff"
            element={<RequireStaff />}
          >
            <Route element={<StaffLayout />}>
              <Route path="account" element={<AccountPage />} />
              <Route
                index
                element={<StaffHomePage />}
              />

              {staffModules.map((module) => {
                const Page = implementedModules[module.path]
                return (
                  <Route
                    key={module.path}
                    path={['orders','intake','handoff','processing'].includes(module.path) ? module.path+'/:id?' : module.path}
                    element={<RequireModule module={module}>
                      <Suspense fallback={<p role="status">Loading workspace…</p>}>
                        {Page ? <Page /> : <StaffModulePage title={module.title} />}
                      </Suspense>
                    </RequireModule>}
                  />
                )
              })}

              <Route
                path="*"
                element={
                  <StaffModulePage title="Page Not Found" />
                }
              />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
