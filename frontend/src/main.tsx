import { createRoot } from 'react-dom/client'
import { App } from './app'
import './main.css'

const media = matchMedia('(prefers-color-scheme: dark)')
const matchTheme = () => document.documentElement.classList.toggle('dark', media.matches)
media.addEventListener('change', matchTheme)
matchTheme()

createRoot(document.querySelector('#root')!).render(<App />)

if (location.hostname === 'acde.local' || location.protocol === 'acde:') {
  void import('./official-actions').then(({ registerOfficialActions }) => registerOfficialActions())
    .catch(error => {
      document.documentElement.dataset.officialActions = 'unavailable'
      console.info('Jan action registration:', error)
    })
}
