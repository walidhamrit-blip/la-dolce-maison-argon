import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { getInitialTheme } from './lib/theme.ts'

// Apply the saved or system theme before mounting to avoid a flash of the wrong palette.
document.documentElement.dataset.theme = getInitialTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
