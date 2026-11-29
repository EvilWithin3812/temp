import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { LISTING_CATEGORIES, LISTING_CONDITIONS, LISTING_MAX_PHOTOS } from '@circle/shared';
import { useCreateFlow } from '../../app/create/CreateFlowProvider';
import { ChipGroup, Sheet, TextAreaField, TextField, useToast, VerifiedCheck } from '../../ui';
import { useCreateListing } from '../explore/hooks';
import { useMe } from '../session/hooks';
import {
  canAddPhoto, categoryLabel, checkSell, cleanPrice, initialSellDraft, SELL_DETAILS_MAX, SELL_PRICE_MAX_DIGITS,
  SELL_TITLE_MAX, sellSummary, type SellDraft,
} from './sellDraft';
import { missing } from './draft';
import { SheetFooter } from './SheetFooter';
import type { CreateSheetProps } from './types';
import s from './CreateSheet.module.css';
import x from './SellSheet.module.css';

const CATEGORY_OPTIONS = LISTING_CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) }));
/** Placeholder tints for simulated photos. */
const TINTS = ['#E3E1DC', '#D9D6CF', '#E8E5DF', '#DCD9D2', '#E5E2DB'];

/** Sell something (design: PNewSell). Never anonymous: listings show the seller's enrollment number. */
export function SellSheet({ submitting, error, onClose }: CreateSheetProps) {
  const [draft, setDraft] = useState<SellDraft>(initialSellDraft);
  const [nextPhotoId, setNextPhotoId] = useState(0);
  const priceId = useId();
  const me = useMe().data;
  const enrollment = me?.enrollment;
  // Buy & Sell always shows an enrollment number; staff and faculty have none.
  const isStaff = me?.kind === 'staff';
  const { submit } = useCreateFlow();
  const createListing = useCreateListing();
  const toast = useToast();
  const navigate = useNavigate();

  const set = <K extends keyof SellDraft>(key: K, value: SellDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const check = isStaff ? missing('Students only for now') : checkSell(draft);

  const addPhoto = () => {
    if (!canAddPhoto(draft)) return;
    set('photos', [...draft.photos, nextPhotoId]);
    setNextPhotoId((n) => n + 1);
  };

  const onSubmit = async () => {
    if (!check.ok) return;
    const listing = await submit(() => createListing.mutateAsync(check.input));
    if (!listing) return;
    toast('Listed. Buyers can message you.');
    navigate('/explore/sell');
  };

  return (
    <Sheet
      open
      title="Sell something"
      variant="full"
      onClose={onClose}
      footer={
        <SheetFooter
          summary={sellSummary(draft)}
          check={check}
          cta="List item"
          submitting={submitting}
          error={error}
          onSubmit={onSubmit}
          note="Meet on campus, pay in person. We never handle money."
        />
      }
    >
      <div className={x.photos} role="group" aria-label={`Photos, ${draft.photos.length} of ${LISTING_MAX_PHOTOS}`}>
        <button type="button" className={x.addPhoto} disabled={!canAddPhoto(draft)} onClick={addPhoto}>
          <CameraIcon />
          <span>{draft.photos.length ? 'Add more' : 'Add photos'}</span>
        </button>
        {draft.photos.map((id, i) => (
          <div key={id} className={x.photo} style={{ background: TINTS[id % TINTS.length] }}>
            {i === 0 && <span className={x.cover} aria-hidden="true">COVER</span>}
            <button
              type="button"
              className={x.remove}
              aria-label={`Remove photo ${i + 1}`}
              onClick={() => set('photos', draft.photos.filter((p) => p !== id))}
            >
              <span aria-hidden="true" className={x.removeDot}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </span>
            </button>
          </div>
        ))}
      </div>
      <div className={s.hint}>Real photos sell faster. Up to {LISTING_MAX_PHOTOS}. Simulated in the prototype.</div>

      <div className={s.section}>
        <TextField
          label="What are you selling?"
          value={draft.title}
          maxLength={SELL_TITLE_MAX}
          placeholder="Keychron K2 keyboard, brown switches"
          onChange={(e) => set('title', e.target.value)}
        />
      </div>

      <div className={s.section}>
        <label htmlFor={priceId} className={s.label}>Price</label>
        <div className={x.price}>
          <span className={x.rupee} aria-hidden="true">₹</span>
          <input
            id={priceId}
            className={x.priceInput}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            maxLength={SELL_PRICE_MAX_DIGITS}
            value={draft.price}
            aria-describedby={`${priceId}-unit`}
            onChange={(e) => set('price', cleanPrice(e.target.value))}
          />
          <span id={`${priceId}-unit`} className="visually-hidden">in rupees</span>
        </div>
      </div>

      <div className={s.section}>
        <div className={s.label}>Category</div>
        <ChipGroup label="Category" options={CATEGORY_OPTIONS} value={draft.category} onChange={(v) => set('category', v)} />
      </div>

      <div className={s.section}>
        <div className={s.label}>Condition</div>
        <ChipGroup label="Condition" options={LISTING_CONDITIONS} value={draft.condition} onChange={(v) => set('condition', v)} />
      </div>

      <div className={s.section}>
        <TextAreaField
          label="Details"
          optional
          rows={2}
          max={SELL_DETAILS_MAX}
          value={draft.details}
          placeholder="Bought in August, comes with the box and cable."
          onChange={(e) => set('details', e.target.value)}
        />
      </div>

      <div className={x.identity}>
        <span className={x.identityCheck}><VerifiedCheck size={28} /></span>
        {isStaff ? (
          <span>
            Buy &amp; Sell always shows the seller's enrollment number, and staff and faculty accounts don't have one,
            so you can't list items yet.
          </span>
        ) : (
          <span>
            Listed as <strong>{enrollment ?? 'your enrollment number'}</strong>. Buy &amp; Sell is never anonymous, so
            buyers know who they're dealing with. Your email stays hidden.
          </span>
        )}
      </div>
    </Sheet>
  );
}

function CameraIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}
