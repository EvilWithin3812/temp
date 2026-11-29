import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { createApi } from './api';
import { Providers } from './app/Providers';
import { routes } from './app/routes';
import './styles/global.css';

const api = createApi();
const router = createBrowserRouter(routes);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers api={api}>
      <RouterProvider router={router} />
    </Providers>
  </StrictMode>,
);
