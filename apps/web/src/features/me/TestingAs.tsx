import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { devAccounts, getDevUser, liveApiUrl, setDevUser } from '../../api';
import { ActionList, EmptyState, VerifiedCheck } from '../../ui';
import { qk } from '../queryKeys';
import s from './TestingAs.module.css';

/**
 * Dev only (VITE_API_URL set): pick which seeded student the local backend treats as you, per
 * browser tab. Lets one tab be the seller and another the buyer. Renders nothing on mocks.
 * Picking refetches everything, including the session.
 */
export function TestingAs() {
  const url = liveApiUrl();
  if (!url) return null;
  return <TestingAsPicker url={url} />;
}

function TestingAsPicker({ url }: { url: string }) {
  const qc = useQueryClient();
  const [current, setCurrent] = useState(getDevUser);
  const accounts = useQuery({ queryKey: qk.devAccounts, queryFn: () => devAccounts(url), staleTime: Infinity, retry: false });

  const pick = (enrollment: string) => {
    if (enrollment === current) return;
    setDevUser(enrollment);
    setCurrent(enrollment);
    // Everything cached belonged to the previous account (or to nobody); this refetches the session too.
    void qc.invalidateQueries();
  };

  return (
    <>
      <h2 className={s.label}>Testing as · dev only</h2>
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
        <p className={s.hint}>Per browser tab. Open another tab to be the other side of a Buy &amp; Sell or Sports chat.</p>
      </div>
    </>
  );
}
