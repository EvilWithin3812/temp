import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { appApi } from './api';
import { Providers } from './app/Providers';
import { routes } from './app/routes';
import './styles/global.css';

const router = createBrowserRouter(routes);

void appApi().then((api) =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Providers api={api}>
        <RouterProvider router={router} />
      </Providers>
    </StrictMode>,
  ),
);
