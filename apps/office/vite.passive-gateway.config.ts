import {fileURLToPath} from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import {defineConfig} from 'vite'

/** A test-only Vite process; deliberately has no Worker plugin or build output. */
export default defineConfig(({command})=>{
  if(command!=='serve')throw new Error('Passive gateway rehearsal supports the loopback dev server only')
  return {
    plugins:[react(),tailwindcss()],
    server:{host:'127.0.0.1',port:4376,strictPort:true,
      fs:{allow:[fileURLToPath(new URL('../..',import.meta.url))]}},
  }
})
