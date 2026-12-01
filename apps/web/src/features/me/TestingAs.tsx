import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { devAccounts, getDevUser, liveApiUrl, setDevUser } from '../../api';
import { ActionList, EmptyState, VerifiedCheck } from '../../ui';
import { qk } from '../queryKeys';
import s from './TestingAs.module.css';

const DEFAULT_HINT = 'Per browser tab. Open another tab to be the other side of a Buy & Sell, Sports or Rides chat.';

interface TestingAsProps {
  label?: string;
  hint?: string;
  /**
   * Render nothing until the dev accounts load, and nothing if they fail (the API isn't in
   * AUTH_MODE=dev, so `/dev/accounts` 404s). Used on sign-in, so real users never see it.
   */
  onlyWhenAvailable?: boolean;
}

/**
 * Dev only (VITE_API_URL set): pick which seeded student the local backend treats as you, per
 * browser tab. Lets one tab be the seller and another the buyer. Renders nothing on mocks.
 * Picking refetches everything, including the session, so on sign-in the app goes straight in.
 */
export function TestingAs(props: TestingAsProps) {
  const url = liveApiUrl();
  // Never in a production build: the live site has no dev accounts.
  if (!url || !import.meta.env.DEV) return null;
  return <TestingAsPicker url={url} {...props} />;
}

function TestingAsPicker({
  url,
  label = 'Testing as · dev only',
  hint = DEFAULT_HINT,
  onlyWhenAvailable = false,
}: TestingAsProps & { url: string }) {
  const qc = useQueryClient();
  const [current, setCurrent] = useState(getDevUser);
  const accounts = useQuery({ queryKey: qk.devAccounts, queryFn: () => devAccounts(url), staleTime: Infinity, retry: false });

  if (onlyWhenAvailable && !accounts.data) return null;

  const pick = (enrollment: string) => {
    if (enrollment === current) return;
    setDevUser(enrollment);
    setCurrent(enrollment);
    // Everything cached belonged to the previous account (or to nobody); this refetches the session too.
    void qc.invalidateQueries();
  };

  return (
    <>
      <h2 className={s.label}>{label}</h2>
      <div className={s.group}>
        {accounts.isPending && <EmptyState>Loading dev accounts…</EmptyState>}
        {accounts.isError && <EmptyState>Couldn't reach the local API at {url}. Is it running with AUTH_MODE=dev?</EmptyState>}
        {accounts.data && (
          <ActionList
            items={accounts.data.map((a) => ({
              key: a.enrollment,
              label: a.name,
              hint: (
                <span className={s.enrollment}>
                  <VerifiedCheck size={12} />
                  {a.enrollment}
                </span>
              ),
              selected: a.enrollment === current,
              onSelect: () => pick(a.enrollment),
            }))}
          />
        )}
        <p className={s.hint}>{hint}</p>
      </div>
    </>
  );
}
