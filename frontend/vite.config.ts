/*
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
})

*/


import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Configuration de Vite pour React et FastAPI.
export default defineConfig({
  plugins: [react()],

  server: {
    // Port du frontend React.
    port: 5173,

    // Évite de changer automatiquement de port.
    strictPort: true,

    // Transmet les routes statistiques vers FastAPI.
    proxy: {
      '/statistics': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/activites': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/participants': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/inscriptions': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/presences': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },

      '/sessions': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },

      '/intervenants': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },

      '/activite-intervenants': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },

      // Redirige les requêtes d'importation vers FastAPI.
      '/imports': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
        /* page publication
      '/public': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },*/
      '/public-api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) =>
          path.replace(/^\/public-api/, '/public'),
      },

    },
  },
});

