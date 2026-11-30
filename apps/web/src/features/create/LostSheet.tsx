import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCreateFlow } from '../../app/create/CreateFlowProvider';
import { ChipGroup, Sheet, Switch, TextField, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { useCreateLostItem } from '../lostfound/hooks';
import { PhotoError, preparePhoto } from '../lostfound/photo';
import { useMe } from '../session/hooks';
import {
  checkLost, initialLostDraft, LOST_CHECK_MAX, LOST_WHAT_MAX, LOST_WHERE_MAX, LOST_WHENS, lostSummary, type LostDraft,
} from './lostDraft';
import { SheetFooter } from './SheetFooter';
import type { CreateSheetProps } from './types';
import s from './CreateSheet.module.css';
import x from './LostSheet.module.css';

const KINDS = [
  { value: 'lost', title: 'I lost something', hint: 'Ask campus to keep an eye out' },
  { value: 'found', title: 'I found something', hint: 'Help it get back home' },
] as const;

interface Photo {
  blob: Blob;
  preview: string;
}

/** Lost or found (design: PNewLost). Anonymous by default (docs/PRODUCT.md → Privacy). */
export function LostSheet({ submitting, error, onClose }: CreateSheetProps) {
  const [now] = useState(() => new Date());
  const [draft, setDraft] = useState<LostDraft>(initialLostDraft);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [preparing, setPreparing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { submit } = useCreateFlow();
  const createItem = useCreateLostItem();
  const toast = useToast();
  const navigate = useNavigate();
  // Staff and faculty have no enrollment number to show, so they always post anonymously.
  const isStaff = useMe().data?.kind === 'staff';

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.preview); }, [photo]);

  const set = <K extends keyof LostDraft>(key: K, value: LostDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const check = checkLost({ ...draft, anonymous: draft.anonymous || isStaff }, now);
  const found = draft.kind === 'found';

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPreparing(true);
    try {
      const blob = await preparePhoto(file);
      setPhoto({ blob, preview: URL.createObjectURL(blob) });
    } catch (err) {
      toast(err instanceof PhotoError ? err.message : "Couldn't use that photo.");
    } finally {
      setPreparing(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const onSubmit = async () => {
    if (!check.ok || preparing) return;
    const item = await submit(() => createItem.mutateAsync({ input: check.input, photo: photo?.blob }));
    if (!item) return;
    toast(found ? 'Found item posted' : 'Lost item posted');
    navigate(`/lost/${item.id}`);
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
          submitting={submitting || preparing}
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
        <TextField
          label={found ? 'Where did you find it?' : 'Where did you last have it?'}
          value={draft.where}
          maxLength={LOST_WHERE_MAX}
          placeholder={found ? 'Library, 2nd floor stairs' : 'Block C, room 104'}
          onChange={(e) => set('where', e.target.value)}
        />
      </div>

      <div className={s.section}>
        <div className={s.label}>When</div>
        <ChipGroup label="When" options={LOST_WHENS} value={draft.when} onChange={(v) => set('when', v)} />
      </div>

      <div className={cx(s.section, x.photoRow)}>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          aria-hidden="true"
          tabIndex={-1}
          data-testid="lost-photo-input"
          onChange={(e) => void pickPhoto(e.target.files?.[0])}
        />
        <button
          type="button"
          className={cx(x.photo, photo && x.photoOn)}
          aria-label={photo ? 'Remove photo' : 'Add a photo'}
          aria-busy={preparing}
          onClick={() => (photo ? setPhoto(null) : fileInput.current?.click())}
        >
          {photo ? (
            <img src={photo.preview} alt="" className={x.photoPreview} />
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
          )}
        </button>
        <span className={x.photoText}>
          <span className={x.photoTitle}>{preparing ? 'Adding photo…' : photo ? 'Photo added' : 'Add a photo'}</span>
          <span className={s.hint}>
            {photo
              ? 'Tap to remove. Location and camera details are removed.'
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
              <div className={s.hint}>Leave that detail out of your post. Answers come to you privately.</div>
            </div>
          )}
        </div>
      )}

      <div className={cx(found ? x.afterPanel : s.section, s.panel)}>
        {isStaff ? (
          <div className={s.hint}>Staff and faculty posts are always anonymous. People reply to you privately.</div>
        ) : (
          <Switch
            label="Post anonymously"
            hint={draft.anonymous ? 'People reply to you privately. Nobody sees who you are.' : 'Your enrollment number shows on the post.'}
            checked={draft.anonymous}
            onChange={(v) => set('anonymous', v)}
          />
        )}
      </div>
    </Sheet>
  );
}
