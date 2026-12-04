import { Link, useNavigate } from 'react-router';
import { NOTIFICATION_TTL_DAYS } from '@circle/shared';
import { useMe, useSignOut, useSignOutEverywhere } from '../features/session/hooks';
import {
  useMyPosts, useNotificationSettings, useSavedPosts, useUpdateNotificationSettings, useUpdateVisibility,
} from '../features/me/hooks';
import { NOTIFICATION_SWITCHES } from '../features/me/notificationSettings';
import { TestingAs } from '../features/me/TestingAs';
import { ordinalYear, planName, VISIBILITY_FIELDS, visibilityPreview } from '../features/me/visibility';
import { Icon, Screen, Switch, useToast, VerifiedCheck } from '../ui';
import { plural } from '../lib/format';
import s from './YouScreen.module.css';

/** "You": what plan members see, what's never shown, your posts, saved posts, notifications, sign out. */
export function YouScreen() {
  const { data: me } = useMe();
  const posts = useMyPosts();
  const saved = useSavedPosts();
  const updateVisibility = useUpdateVisibility();
  const signOut = useSignOut();
  const signOutEverywhere = useSignOutEverywhere();
  const navigate = useNavigate();

  if (!me) return null;
  const initials = me.fullName.split(/\s+/).map((w) => w[0]).slice(0, 2).join('');
  const sub = [me.course, me.year && ordinalYear(me.year)].filter(Boolean).join(' · ');
  const anonCount = posts.data?.filter((p) => p.author.kind === 'anonymous').length ?? 0;
  const signingOut = signOut.isPending || signOutEverywhere.isPending;
  const endSession = async (end: () => Promise<void>) => {
    await end();
    navigate('/sign-in', { replace: true });
  };

  return (
    <Screen>
      <section className={s.hero}>
        <div className={s.avatar} role="img" aria-label="Profile photo">{initials}</div>
        <h1 className={s.name}>{me.fullName}</h1>
        {sub && <div className={s.sub}>{sub}</div>}
        <div className={s.verified}><VerifiedCheck size={18} /> {me.kind === 'student' ? 'Verified Bennett student' : 'Verified Bennett account'}</div>
      </section>

      {me.kind === 'student' ? (
        <>
        <h2 className={s.label}>Shown with your name</h2>
        <div className={s.group}>
          {VISIBILITY_FIELDS.map((f) => (
            <div key={f.key} className={s.switchRow}>
              <Switch
                label={<span style={{ fontWeight: 400 }}>{f.label}</span>}
                checked={me.visibility[f.key]}
                onChange={(on) => updateVisibility.mutate({ [f.key]: on })}
              />
            </div>
          ))}
          <div className={s.preview} aria-live="polite">
            As <span className={s.previewName}>{planName(me)}</span> · {visibilityPreview(me)}
          </div>
        </div>
        </>
      ) : (
        <>
          <h2 className={s.label}>Shown with your name</h2>
          <div className={s.group}>
            <div className={s.info}>
              <span className={s.infoHint}>Your posts, replies and Lost &amp; Found items are always anonymous.</span>
            </div>
          </div>
        </>
      )}

      <h2 className={s.label}>Kept private</h2>
      <div className={s.group}>
        <div className={s.info}>
          <span className={s.infoMain}>Your Bennett email</span>
          <span className={s.infoHint}>Used only to sign you in. Never stored in full, never shown to anyone.</span>
        </div>
        {me.enrollment && (
          <div className={s.info}>
            <span className={s.infoMain}>{me.enrollment}</span>
            <span className={s.infoHint}>
              Shown only on Buy &amp; Sell. Posts you sign show your first name instead, because anyone who sees
              this number can work out your college email.
            </span>
          </div>
        )}
      </div>

      <h2 className={s.label}>Your posts</h2>
      <div className={s.group}>
        <LinkRow
          to="/you/posts"
          summary={posts.data ? `${plural(posts.data.length, 'post')} · ${anonCount} anonymous` : 'Your posts'}
          hint="Only you can see which anonymous posts are yours"
        />
      </div>

      <h2 className={s.label}>Saved</h2>
      <div className={s.group}>
        <LinkRow
          to="/you/saved"
          summary={saved.data ? plural(saved.data.length, 'saved post') : 'Saved posts'}
          hint="Only you can see what you saved"
        />
      </div>

      <h2 className={s.label}>Notifications</h2>
      <NotificationSwitches />

      <TestingAs />

      <div className={s.group} style={{ marginTop: 28 }}>
        <button
          type="button"
          className={`${s.row} ${s.danger}`}
          disabled={signingOut}
          onClick={() => endSession(signOut.mutateAsync)}
        >
          Sign out
        </button>
        <button
          type="button"
          className={`${s.row} ${s.danger}`}
          disabled={signingOut}
          onClick={() => endSession(signOutEverywhere.mutateAsync)}
        >
          Sign out from all devices
        </button>
      </div>
    </Screen>
  );
}

/** A row on You that opens a page of its own. */
function LinkRow({ to, summary, hint }: { to: string; summary: string; hint: string }) {
  return (
    <Link to={to} className={s.row}>
      <span className={s.info} style={{ padding: '14px 0' }}>
        <span className={s.infoMain} style={{ fontWeight: 600 }}>{summary}</span>
        <span className={s.infoHint}>{hint}</span>
      </span>
      <Icon name="chevronRight" size={16} strokeWidth={2} />
    </Link>
  );
}

/** One switch per kind of bell item. Flips at once; goes back with a toast if the server says no. */
function NotificationSwitches() {
  const settings = useNotificationSettings();
  const update = useUpdateNotificationSettings();
  const toast = useToast();
  return (
    <div className={s.group}>
      {settings.data
        ? NOTIFICATION_SWITCHES.map((f) => (
            <div key={f.key} className={s.switchRow}>
              <Switch
                label={<span style={{ fontWeight: 400 }}>{f.label}</span>}
                checked={settings.data[f.key]}
                onChange={(on) =>
                  update.mutate({ [f.key]: on }, { onError: () => toast("Couldn't change that. Try again.") })
                }
              />
            </div>
          ))
        : settings.isError && <div className={s.info}><span className={s.infoHint}>Couldn't load your notification settings.</span></div>}
      <div className={s.preview}>Notifications are cleared after {NOTIFICATION_TTL_DAYS} days.</div>
    </div>
  );
}
