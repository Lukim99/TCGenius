import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({base:'/balance/',plugins:[react()],build:{target:'es2022',outDir:'../web',emptyOutDir:true}})
