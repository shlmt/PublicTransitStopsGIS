import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@esri/calcite-components/main.css'
import '@arcgis/core/assets/esri/themes/light/main.css'
import './index.css'

import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
