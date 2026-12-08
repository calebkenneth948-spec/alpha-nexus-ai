import {defineConfig} from 'vite'

export default defineConfig({
  build:{
    rolldownOptions:{
      output:{
        codeSplitting:{
          groups:[{name:'financial-charts',test:/node_modules.*(?:lightweight-charts|fancy-canvas)/,priority:10}],
        },
      },
    },
  },
  server:{
    proxy:{
      '/api':{target:'http://127.0.0.1:3000',ws:true},
      '/downloads':{target:'http://127.0.0.1:3000'},
    },
  },
})
