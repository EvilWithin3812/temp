import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useCreateFlow } from '../../app/create/CreateFlowProvider';
import { ChipGroup, Sheet, Switch, TextField, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { useCreateLostItem } from '../explore/hooks';
import {
  checkLost, initialLostDraft, LOST_CHECK_MAX, LOST_PLACES, LOST_WHAT_MAX, LOST_WHENS, lostSummary, type LostDraft,
} from './lostDraft';
import { SheetFooter } from './SheetFooter';
import type { CreateSheetProps } from './types';
import s from './CreateSheet.module.css';
import x from './LostSheet.module.css';

const KINDS = [
  { value: 'lost', title: 'I lost something', hint: 'Ask campus to keep an eye out' },
  { value: 'found', title: 'I found something', hint: 'Help it get back home' },
] as const;

/** Lost or found (design: PNewLost). Anonymous by default (docs/PRODUCT.md → Privacy). */
export function LostSheet({ submitting, error, onClose }: CreateSheetProps) {
  const [now] = useState(() => new Date());
  const [draft, setDraft] = useState<LostDraft>(initialLostDraft);
  const { submit } = useCreateFlow();
  const createItem = useCreateLostItem();
  const toast = useToast();
  const navigate = useNavigate();

  const set = <K extends keyof LostDraft>(key: K, value: LostDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const check = checkLost(draft, now);
  const found = draft.kind === 'found';

  const onSubmit = async () => {
    if (!check.ok) return;
    const item = await submit(() => createItem.mutateAsync(check.input));
    if (!item) return;
    toast(found ? 'Found item posted' : 'Lost item posted');
    navigate('/explore/lost');
  };

  return (
    <Sheet
      open
      title="Lost or found"
      variant="full"
      onClose={onClose}
      footer={
        <SheetFooter
          summary={lostSummary(draft)}
          check={check}
          cta={found ? 'Post found item' : 'Post lost item'}
          submitting={submitting}
          error={error}
          onSubmit={onSubmit}
        />
      }
    >
      <div role="radiogroup" aria-label="Lost or found" className={x.kinds}>
        {KINDS.map((k) => (
          <button key={k.value} type="button" role="radio" aria-checked={draft.kind === k.value} className={x.kind} onClick={() => set('kind', k.value)}>
            <span className={x.kindTitle}>{k.title}</span>
            <span className={x.kindHint}>{k.hint}</span>
          </button>
        ))}
      </div>

      <div className={s.section}>
        <TextField
          label={found ? 'What did you find?' : 'What did you lose?'}
          value={draft.what}
          maxLength={LOST_WHAT_MAX}
          placeholder={found ? 'Black earbuds case' : 'Blue steel water bottle'}
          onChange={(e) => set('what', e.target.value)}
        />
      </div>

      <div className={s.section}>
        <div className={s.label}>{found ? 'Where did you find it?' : 'Where did you last have it?'}</div>
        <ChipGroup label="Where" options={LOST_PLACES} value={draft.where} onChange={(v) => set('where', v)} />
      </div>

      <div className={s.section}>
        <div className={s.label}>When</div>
        <ChipGroup label="When" options={LOST_WHENS} value={draft.when} onChange={(v) => set('when', v)} />
      </div>

      <div className={cx(s.section, x.photoRow)}>
        <button
          type="button"
          className={cx(x.photo, draft.photo && x.photoOn)}
          aria-pressed={draft.photo}
          aria-label={draft.photo ? 'Remove photo' : 'Add a photo'}
          onClick={() => set('photo', !draft.photo)}
        >
          {!draft.photo && (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
          )}
        </button>
        <span className={x.photoText}>
          <span className={x.photoTitle}>{draft.photo ? 'Photo added' : 'Add a photo'}</span>
          <span className={s.hint}>
            {draft.photo
              ? 'Tap to remove. Simulated in the prototype.'
              : found
                ? 'Optional. Blur anything personal like names on IDs.'
                : 'Optional. An old photo helps people recognise it.'}
          </span>
        </span>
      </div>

      {found && (
        <div className={cx(s.section, s.panel)}>
          <Switch
            label="Ask a check question"
            hint="Only the real owner should know the answer"
            checked={draft.askCheck}
            onChange={(v) => set('askCheck', v)}
          />
          {draft.askCheck && (
            <div className={x.checkField}>
              <TextField
                label="Check question"
                value={draft.checkQuestion}
                maxLength={LOST_CHECK_MAX}
                placeholder="What sticker is on the back?"
                className={x.onPanel}
                onChange={(e) => set('checkQuestion', e.target.value)}
              />
              <div className={s.hint}>Leave that detail out of your post. Claims go to you privately.</div>
            </div>
          )}
        </div>
      )}

      <div className={cx(found ? x.afterPanel : s.section, s.panel)}>
        <Switch
          label="Post anonymously"
          hint={draft.anonymous ? 'People reply to the post. Nobody sees who you are.' : 'Your enrollment number shows on the post.'}
          checked={draft.anonymous}
          onChange={(v) => set('anonymous', v)}
        />
      </div>
    </Sheet>
  );
}
