import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { useAuthStore } from './features/auth/authStore'
import { router } from './router'
import './style.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
// Before the router, whose first guard waits for the stored session.
useAuthStore(pinia)
app.use(router)
app.mount('#app')
