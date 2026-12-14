import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { useAuthStore } from './features/auth/authStore'
import { router } from './router'
import './style.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
// Restoring the session starts here, before the router's first navigation, so it is underway from
// the start and views don't first show a signed-out state while a stored session is restored.
useAuthStore(pinia)
app.use(router)
app.mount('#app')
