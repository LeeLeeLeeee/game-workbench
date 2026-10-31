import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Base tokens and primitives first, so component stylesheets (imported by App's tree) win at equal specificity.
import './styles.css'
import { App } from './App'

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
