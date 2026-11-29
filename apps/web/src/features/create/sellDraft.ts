import {
  createListingInput, LISTING_MAX_PHOTOS, type CreateListingInput, type LISTING_CATEGORIES, type LISTING_CONDITIONS,
} from '@circle/shared';
import { rupees } from '../../lib/format';
import { missing, validated, type DraftCheck } from './draft';

type Category = (typeof LISTING_CATEGORIES)[number];
type Condition = (typeof LISTING_CONDITIONS)[number];

export const SELL_TITLE_MAX = createListingInput.shape.title.maxLength ?? 80;
export const SELL_DETAILS_MAX = 500;
/** Up to ₹9,99,999: anything bigger is a typo on campus. */
export const SELL_PRICE_MAX_DIGITS = 6;

/** Chip labels where the stored value reads oddly on its own. */
export const CATEGORY_LABELS: Partial<Record<Category, string>> = { Hostel: 'Hostel stuff' };
export const categoryLabel = (c: Category) => CATEGORY_LABELS[c] ?? c;

export interface SellDraft {
  /** Simulated photo slots: each number is a stable id for a placeholder tint. */
  photos: number[];
  title: string;
  /** Digits only, in rupees. */
  price: string;
  category: Category | null;
  condition: Condition | null;
  details: string;
}

export const initialSellDraft: SellDraft = { photos: [], title: '', price: '', category: null, condition: null, details: '' };

/** Keep only digits, capped, so the price field can never hold anything but a number. */
export const cleanPrice = (raw: string) => raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, SELL_PRICE_MAX_DIGITS);

export const canAddPhoto = (d: SellDraft) => d.photos.length < LISTING_MAX_PHOTOS;

export function checkSell(d: SellDraft): DraftCheck<CreateListingInput> {
  const title = d.title.trim();
  if (!title) return missing('Add a title');
  if (title.length > SELL_TITLE_MAX) return missing('Shorten the title');
  if (!d.price) return missing('Set a price');
  if (!d.category) return missing('Pick a category');
  if (!d.condition) return missing('Pick the condition');
  const details = d.details.trim();
  if (details.length > SELL_DETAILS_MAX) return missing('Shorten the details');
  return validated(createListingInput, {
    title,
    pricePaise: Number(d.price) * 100,
    category: d.category,
    condition: d.condition,
    details: details || undefined,
    photoLabels: d.photos.map((_, i) => (i === 0 ? title : `${title}, photo ${i + 1}`)),
  });
}

/** Live footer line: "₹3,200 · Electronics · Like new · 2 photos". */
export function sellSummary(d: SellDraft): string {
  if (!d.title.trim() || !d.price) return 'Add a title and a price to list it';
  const photos = d.photos.length === 0 ? 'no photos' : `${d.photos.length} photo${d.photos.length === 1 ? '' : 's'}`;
  return [rupees(Number(d.price) * 100), d.category && categoryLabel(d.category), d.condition, photos].filter(Boolean).join(' · ');
}
