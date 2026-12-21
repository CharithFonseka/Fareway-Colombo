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
import { StaffHomePage } from './pages/staff/StaffHomePage'
import { StaffModulePage } from './pages/staff/StaffModulePage'

import './App.css'
import { Orders } from './pages/staff/Operations'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="staff/login" element={<LoginPage />} />
          <Route element={<MainLayout />}>
            <Route index element={<HomePage />} />

            <Route
              path="guest/order"
              element={
                <PlaceholderPage
                  title="Guest Laundry"
                  description="Guest ordering will be available soon."
                />
              }
            />

            <Route
              path="walk-in/order"
              element={
                <PlaceholderPage
                  title="Walk-in Laundry"
                  description="Walk-in ordering will be available soon."
                />
              }
            />

            <Route
              path="corporate/order"
              element={
                <PlaceholderPage
                  title="Corporate Laundry"
                  description="Corporate ordering will be available soon."
                />
              }
            />

            <Route
              path="walk-in/track"
              element={
                <PlaceholderPage
                  title="Track Your Order"
                  description="Order tracking will be available soon."
                />
              }
            />

            <Route
              path="corporate/invoice"
              element={
                <PlaceholderPage
                  title="Corporate Invoice"
                  description="Secure invoice viewing will be available soon."
                />
              }
            />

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

              {staffModules.map((module) => (
                <Route
                  key={module.path}
                  path={module.path === 'orders' ? 'orders/:id?' : module.path}
                  element={
                    <RequireModule module={module}>
                      {module.path === 'orders'
                        ? <Orders />
                        : <StaffModulePage title={module.title} />}
                    </RequireModule>
                  }
                />
              ))}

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
