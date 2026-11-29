import { Router } from 'express';
import type { AccountsService } from '../accounts';

/** Dev-only helpers. Mounted at `/api/dev` only when AUTH_MODE=dev. */
export function devRouter(accounts: AccountsService): Router {
  const router = Router();
  // The "Testing as" picker: students only, since X-Dev-User names an enrollment number.
  router.get('/accounts', async (_req, res) => {
    const profiles = await accounts.listPublicProfiles();
    res.json(profiles.flatMap(({ enrollment, name }) => (enrollment ? [{ enrollment, name }] : [])));
  });
  return router;
}
