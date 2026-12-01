import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { Icon, type IconName } from '../../ui';
import type { CreateKind } from './createFlow';
import { useCreateFlow } from './CreateFlowProvider';
import s from './CreateMenu.module.css';

const TILES: Array<{ kind: CreateKind; name: string; hint: string; icon: IconName }> = [
  { kind: 'ride', name: 'Ride', hint: 'Share a cab', icon: 'car' },
  { kind: 'sell', name: 'Sell', hint: 'List something', icon: 'tag' },
  { kind: 'lost', name: 'Lost / Found', hint: 'Report an item', icon: 'pin' },
  { kind: 'match', name: 'Find players', hint: 'Fill a game', icon: 'ball' },
];

/** The menu behind the nav's + button. Post routes to Compose; the rest open create sheets. */
export function CreateMenu() {
  const { state, close, pick } = useCreateFlow();
  const navigate = useNavigate();
  const firstRef = useRef<HTMLButtonElement>(null);
  const open = state.status === 'menu_open';

  useEffect(() => {
    if (!open) return;
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  if (!open) return null;

  return (
    <div className={s.layer}>
      <button type="button" className={s.scrim} aria-label="Close create menu" tabIndex={-1} onClick={close} />
      <div className={s.menu} role="menu" aria-label="Create">
        <h2 className={s.title}>Create</h2>
        <button
          ref={firstRef}
          type="button"
          role="menuitem"
          className={s.post}
          onClick={() => {
            close();
            navigate('/compose');
          }}
        >
          <span className={s.postIcon}><Icon name="pencil" size={16} strokeWidth={1.6} /></span>
          <span className={s.text}>
            <span className={s.name}>Post</span>
            <span className={s.hint}>Say something or start a poll</span>
          </span>
          <Icon name="chevronRight" size={16} strokeWidth={1.8} className={s.chev} />
        </button>
        <div className={s.list}>
          {TILES.map((t) => (
            <button key={t.kind} type="button" role="menuitem" className={s.row} onClick={() => pick(t.kind)}>
              <span className={s.rowIcon}><Icon name={t.icon} size={17} strokeWidth={1.5} /></span>
              <span className={s.rowName}>{t.name}</span>
              <span className={s.rowHint}>{t.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
