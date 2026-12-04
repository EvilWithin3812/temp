import { useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { POLL_DAYS, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POST_MAX_LENGTH, POST_PHOTOS_MAX, FLAIRS, type FlairId } from '@circle/shared';
import { Button, ChipGroup, Icon, IconButton, Screen, Segmented, Sheet, useToast } from '../ui';
import { cx } from '../lib/cx';
import { plural } from '../lib/format';
import {
  addPollOption, checkDraft, emptyDraft, removePollOption, setPollOption, toggleAttachment, withPhotos, withVideo, type ComposeDraft,
} from '../features/feed/composeDraft';
import { PhotoFileInput, PhotoStrip } from '../features/media/PhotoPicker';
import { usePhotoUploads } from '../features/media/usePhotoUploads';
import { VideoFileInput, VideoTile } from '../features/media/VideoPicker';
import { useVideoUpload } from '../features/media/useVideoUpload';
import { feedErrorText } from '../features/feed/feedErrors';
import { useCreatePost } from '../features/feed/hooks';
import { useMe } from '../features/session/hooks';
import s from '../features/feed/Compose.module.css';
import { signedName } from '../features/me/visibility';

const FLAIR_OPTIONS = FLAIRS.map((t) => ({ value: t.id, label: t.label }));
/** Chip values are strings: "1", "3", "7". */
const POLL_LENGTH_OPTIONS = POLL_DAYS.map((d) => ({ value: String(d), label: plural(d, 'day') }));

/**
 * New post, Threads style: an avatar and a small "Anonymous ⌄" chip beside the text (the chip opens
 * Post as: Anonymous or my first name, and what stays private), flair, and up to 5 photos, one
 * video or a poll. Photos upload as soon as they're picked; a video is first made into a 720p copy
 * on the phone, then uploads with its cover. Post waits until all of it is ready.
 */
export function ComposeScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const me = useMe();
  const create = useCreatePost();
  const [draft, setDraft] = useState<ComposeDraft>(emptyDraft);
  const [whoOpen, setWhoOpen] = useState(false);
  const textId = useId();
  const photos = usePhotoUploads('post', POST_PHOTOS_MAX);
  const photoInput = useRef<HTMLInputElement>(null);
  const video = useVideoUpload();
  const videoInput = useRef<HTMLInputElement>(null);

  // Only students can sign a post (staff and faculty always post anonymously); it shows the first name, never the enrollment number.
  const signed = me.data?.enrollment ? signedName(me.data) : null;
  const firstName = me.data?.firstName ?? null;
  const check = checkDraft(draft, photos.gate, video.gate);
  const length = draft.text.length;
  const leave = () => (location.key !== 'default' ? navigate(-1) : navigate('/'));
  const update = (patch: Partial<ComposeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const pickPhotos = (files: File[]) => {
    if (draft.attachment === 'video') video.remove();
    setDraft(withPhotos);
    photos.add(files);
  };
  const pickVideo = (file: File) => {
    if (draft.attachment === 'photo') photos.clear();
    setDraft(withVideo);
    video.pick(file);
  };
  const removeVideo = () => {
    video.remove();
    setDraft((d) => toggleAttachment(d, 'video'));
  };
  const togglePoll = () => {
    if (draft.attachment === 'photo') photos.clear();
    if (draft.attachment === 'video') video.remove();
    setDraft((d) => toggleAttachment(d, 'poll'));
  };

  const submit = () => {
    if (!check.ok || create.isPending) return;
    create.mutate(check.input, {
      onSuccess: () => {
        toast('Posted');
        navigate('/', { replace: true });
      },
      onError: (err) => toast(feedErrorText(err, "Couldn't post. Try again.")),
    });
  };

  const facts = draft.anonymous
    ? [
        { shown: false, text: 'Hidden: your name, course and year' },
        { shown: false, text: "Nobody can look up who wrote it" },
        { shown: false, text: 'Removing a harmful post never shows who wrote it' },
      ]
    : [
        { shown: true, text: `Shown: ${signed} and a verified check` },
        { shown: false, text: 'Hidden: your enrollment number and surname' },
      ];

  return (
    <Screen nav={false}>
      <form
        className={s.page}
        aria-label="New post"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <header className={s.header}>
          <button type="button" className={s.cancel} onClick={leave}>Cancel</button>
          <Button type="submit" size="sm" className={s.post} disabled={!check.ok || create.isPending}>
            {create.isPending ? 'Posting…' : check.ok ? 'Post' : check.missing}
          </Button>
        </header>

        <div className={s.main}>
          <h1 className="visually-hidden">New post</h1>
          <div className={s.compose}>
            <span className={s.avatar} aria-hidden="true">
              <Icon name={draft.anonymous ? 'mask' : 'user'} size={18} />
            </span>
            <div className={s.body}>
              <button
                type="button"
                className={s.who}
                aria-haspopup="dialog"
                aria-label={`Posting as ${draft.anonymous ? 'Anonymous' : firstName}`}
                onClick={() => setWhoOpen(true)}
              >
                {draft.anonymous ? 'Anonymous' : firstName}
                <Icon name="chevronDown" size={14} strokeWidth={2} />
              </button>
              <label htmlFor={textId} className="visually-hidden">Post text</label>
              <textarea
                id={textId}
                className={s.text}
                rows={5}
                value={draft.text}
                onChange={(e) => update({ text: e.target.value })}
                placeholder={draft.attachment === 'poll' ? 'Ask campus a question' : "What's happening on campus?"}
              />
            </div>
          </div>

          {draft.attachment === 'poll' && (
            <>
              <div className={s.poll} role="group" aria-label="Poll options">
                {draft.pollOptions.map((value, i) => (
                  <div key={i} className={s.option}>
                    <input
                      className={s.optionInput}
                      aria-label={`Option ${i + 1}`}
                      placeholder={`Option ${i + 1}`}
                      value={value}
                      maxLength={60}
                      onChange={(e) => setDraft((d) => setPollOption(d, i, e.target.value))}
                    />
                    {draft.pollOptions.length > POLL_MIN_OPTIONS && (
                      <IconButton icon="close" label={`Remove option ${i + 1}`} iconSize={16} className={s.remove} onClick={() => setDraft((d) => removePollOption(d, i))} />
                    )}
                  </div>
                ))}
              </div>
              <div className={s.pollFoot}>
                <button
                  type="button"
                  className={s.addOption}
                  disabled={draft.pollOptions.length >= POLL_MAX_OPTIONS}
                  onClick={() => setDraft(addPollOption)}
                >
                  Add option
                </button>
                <span className={s.pollNote}>Ends in {plural(draft.pollDays, 'day')} · votes are private</span>
              </div>
              <p className={s.pollLengthLabel}>Poll length</p>
              <ChipGroup
                label="Poll length"
                options={POLL_LENGTH_OPTIONS}
                value={String(draft.pollDays)}
                onChange={(v) => update({ pollDays: POLL_DAYS.find((d) => String(d) === v) ?? 1 })}
              />
            </>
          )}

          {draft.attachment === 'photo' && (
            <PhotoStrip
              uploads={photos}
              label={`Photos, ${photos.items.length} of ${POST_PHOTOS_MAX}`}
              onRemoved={(left) => left === 0 && setDraft((d) => toggleAttachment(d, 'photo'))}
            />
          )}

          {draft.attachment === 'video' && <VideoTile upload={video} onRemove={removeVideo} />}
        </div>

        <footer className={s.footer}>
          <ChipGroup<FlairId> label="Flair" options={FLAIR_OPTIONS} value={draft.flair} onChange={(flair) => update({ flair })} scroll />
          <div className={s.tools}>
            <PhotoFileInput ref={photoInput} onPick={pickPhotos} />
            <IconButton
              icon="image"
              label="Add photos"
              className={s.tool}
              aria-pressed={draft.attachment === 'photo'}
              disabled={!photos.canAdd}
              onClick={() => photoInput.current?.click()}
            />
            <VideoFileInput ref={videoInput} onPick={pickVideo} />
            <IconButton
              icon="video"
              label="Add video"
              className={s.tool}
              aria-pressed={draft.attachment === 'video'}
              onClick={() => videoInput.current?.click()}
            />
            <IconButton
              icon="poll"
              label="Create a poll"
              className={s.tool}
              aria-pressed={draft.attachment === 'poll'}
              onClick={togglePoll}
            />
            <span className={cx(s.count, length > POST_MAX_LENGTH && s.over)}>
              <span className="visually-hidden">Characters left: </span>
              {POST_MAX_LENGTH - length}
            </span>
          </div>
        </footer>
      </form>

      <Sheet open={whoOpen} title="Post as" showTitle onClose={() => setWhoOpen(false)}>
        {signed && firstName && (
          <Segmented
            label="Post as"
            options={[
              { value: 'anon', label: 'Anonymous' },
              { value: 'named', label: firstName },
            ]}
            value={draft.anonymous ? 'anon' : 'named'}
            onChange={(v) => update({ anonymous: v === 'anon' })}
          />
        )}
        {!signed && <p className={s.reader}>Your posts are always anonymous.</p>}
        <p className={s.reader}>
          {draft.anonymous ? 'Readers see “Anonymous”. Nothing else.' : 'Readers see your first name with a check (and your course and year, if you show them on You).'}
        </p>
        <ul className={s.facts}>
          {[...facts, { shown: false, text: 'Your sign-in email is never shown, to anyone' }].map((f) => (
            <li key={f.text} className={s.fact}>
              <span className={cx(s.factDot, f.shown && s.factShown)} aria-hidden="true" />
              {f.text}
            </li>
          ))}
        </ul>
        <Button block className={s.done} onClick={() => setWhoOpen(false)}>Done</Button>
      </Sheet>
    </Screen>
  );
}
