import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { flairLabel, type Post } from '@circle/shared';
import { useMe, useSignOut, useSignOutEverywhere } from '../features/session/hooks';
import { useMyPosts, useSavedPosts, useUpdateVisibility } from '../features/me/hooks';
import { TestingAs } from '../features/me/TestingAs';
import { ordinalYear, planName, VISIBILITY_FIELDS, visibilityPreview } from '../features/me/visibility';
import { Icon, Screen, Switch, VerifiedCheck } from '../ui';
import { plural, timeAgo } from '../lib/format';
import s from './YouScreen.module.css';

/** "You": what plan members see, what's never shown, your posts, saved posts, sign out. */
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
        <div className={s.sub}>{me.kind === 'staff' ? 'Bennett staff' : [me.course, me.year && ordinalYear(me.year)].filter(Boolean).join(' · ')}</div>
        <div className={s.verified}><VerifiedCheck size={18} /> {me.kind === 'staff' ? 'Verified Bennett staff' : 'Verified Bennett student'}</div>
      </section>

      <h2 className={s.label}>Plan members see</h2>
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

      <h2 className={s.label}>Never shown</h2>
      <div className={s.group}>
        <div className={s.info}>
          <span className={s.infoMain}>Your Bennett email</span>
          <span className={s.infoHint}>Used only to sign you in. Never stored in full, never shown to anyone.</span>
        </div>
        {me.enrollment && (
          <div className={s.info}>
            <span className={s.infoMain}>{me.enrollment}</span>
            <span className={s.infoHint}>
              Shown only on posts where you choose it, and on Buy &amp; Sell. Anyone who sees it can work out your
              college email.
            </span>
          </div>
        )}
      </div>

      <h2 className={s.label}>Your posts</h2>
      <PostList
        posts={posts.data}
        summary={posts.data ? `${plural(posts.data.length, 'post')} · ${anonCount} anonymous` : 'Your posts'}
        hint="Only you can see which anonymous posts are yours"
        meta={(p) => (p.author.kind === 'anonymous' ? 'Anonymous' : 'As your enrollment number')}
      />

      <h2 className={s.label}>Saved</h2>
      <PostList
        posts={saved.data}
        summary={saved.data ? plural(saved.data.length, 'saved post') : 'Saved posts'}
        hint="Only you can see what you saved"
        empty="Nothing saved yet. Use ••• → Save on any post."
      />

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

interface PostListProps {
  posts: Post[] | undefined;
  summary: string;
  hint: string;
  /** Extra detail after flair · time. */
  meta?: (post: Post) => ReactNode;
  /** Shown when the list is open and has no posts. */
  empty?: string;
}

/** A row that opens a short list of posts, each linking to its thread. */
function PostList({ posts, summary, hint, meta, empty }: PostListProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className={s.group}>
      <button type="button" className={s.row} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className={s.info} style={{ padding: '14px 0' }}>
          <span className={s.infoMain} style={{ fontWeight: 600 }}>{summary}</span>
          <span className={s.infoHint}>{hint}</span>
        </span>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={16} strokeWidth={2} />
      </button>
      {open && posts?.length === 0 && empty && <p className={s.empty}>{empty}</p>}
      {open && posts && posts.length > 0 && (
        <ul className={s.posts}>
          {posts.map((p) => (
            <li key={p.id} className={s.post}>
              <Link to={`/post/${p.id}`} className={s.postLink}>
                {p.text}
                <span className={s.postMeta}>
                  {flairLabel(p.flair)} · {timeAgo(p.createdAt)}
                  {meta && <> · {meta(p)}</>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
