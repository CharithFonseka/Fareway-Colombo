import {
  BrowserRouter,
  Route,
  Routes,
} from 'react-router-dom'

import { MainLayout } from './layouts/MainLayout'
import { HomePage } from './pages/HomePage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import './App.css'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<MainLayout />}>
          <Route index element={<HomePage />} />

          <Route
            path="staff/login"
            element={
              <PlaceholderPage
                title="Staff Login"
                description="Staff authentication is coming in Phase 2."
              />
            }
          />

          <Route
            path="guest/order"
            element={
              <PlaceholderPage
                title="Guest Laundry"
                description="Guest ordering through room QR codes will be available soon."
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
      </Routes>
    </BrowserRouter>
  )
}

export default App