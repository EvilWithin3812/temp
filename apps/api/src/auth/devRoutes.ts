import { Router } from 'express';
import type { AccountsService } from '../modules/accounts';

/** Dev-only helpers. Mounted at `/api/dev` only when AUTH_MODE=dev. */
export function devRouter(accounts: AccountsService): Router {
  const router = Router();
  router.get('/accounts', async (_req, res) => {
    const profiles = await accounts.listPublicProfiles();
    res.json(profiles.map(({ enrollment, name }) => ({ enrollment, name })));
  });
  return router;
}
