import { backdrop } from './backdrop.ts'
import { createApp } from 'vue'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/bricolage-grotesque'
import App from './App.vue'
import './style.css'

createApp(App).directive('backdrop', backdrop).mount('#app')
