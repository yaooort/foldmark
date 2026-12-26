import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import { initLanguage } from './i18n'

initLanguage()
createApp(App).mount('#app')
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}
