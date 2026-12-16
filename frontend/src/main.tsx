import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import PublicPortal from './pages/PublicPortal'

const path = window.location.pathname.replace(/\/$/, '') || '/'
const isAdmin = path === '/admin' || path.startsWith('/admin/')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAdmin ? <App /> : <PublicPortal />}
  </StrictMode>,
)
