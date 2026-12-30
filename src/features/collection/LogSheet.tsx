import {useNewUnlocks} from '../awards/use-new-unlocks';
import {trackCelebrations} from '../awards/celebration-queue';
import { useCountUp } from '@/features/ranking/count-up';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { invalidateAfterCollectionChange, invalidateRankingsBesides } from './invalidate';
import { asRankingCategory, CATEGORY_NAME } from './use-collection';
import { diagnose } from '@/lib/diagnose';
import { queryKeys } from '@/lib/query';
import { mediaKindFor, track, type Surface } from '@/lib/analytics';
import { compactName } from '@/lib/titles';
import { useCurrentProfile } from '@/features/auth';
import {
  DEFAULT_NEW_NOTE_VISIBILITY,
  readNewNoteVisibility,
  rememberShareChoice,
} from './note-visibility-pref';
import { theme, createThemedStyles } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';
import {
  BucketChoices,
  EDIT_ICON_NAME,
  Button,
  Poster,
  ScoreBadge,
  Sheet,
  SheetRow,
  Text,
  ToggleChip,
  type BucketId,
} from '@/ui/components';

import { LogPageHead } from './LogPageHead';
import { saveWriting, type Writing } from './watch-writing';
import { WatchWriting } from './WatchWriting';
import { RankReceipt } from './RankReceipt';
import { NoteClaims, NoteInput, NoteShareRow } from './NoteComposer';
import { CompanionPicker } from './CompanionPicker';
import { formatWatchDate, today } from './dates';
import {
  taggableWith,
  useCompanions,
  useSetCompanions,
  useTaggablePeople,
} from './use-companions';
import { emptyLogState, useLogState, type LogState } from './use-log-state';
import { WatchDatePicker } from './WatchDatePicker';
import { carriedWhen, keepWhenAlive, rememberWhen } from './when-session';
import {
  clearWatchDate,
  logWatched,
  mustReconcile,
  newOperationId,
  saveNote,
  type NoteVisibility,
  type WriteResult,
} from './writes';
// The watch-history writers (T1, 20261003000100). `logTitle` replaces the `set_bucket`
// + read-back + stamp trio this sheet used to perform, and `setWatchDate` carries the
// basis that `log_watched` structurally cannot (§D.5).
import { logTitle, setWatchDate } from '@/features/watch-history/writes';
import { useWatchCount } from '@/features/watch-history/use-watch-history';
import { watchCountLabel } from '@/features/watch-history/watch-history';
import { holdUntilRankingOpens } from '@/features/ranking/open-first';
import { keepShow } from '@/features/ranking/session';
import {
  KEEP_SHOW_RANKING,
  UPDATE_SHOW_RANKING,
} from '@/features/ranking/show-decision-labels';
import type { ShowDecision, UpdateShowLink } from '@/features/ranking/RankingSheet';

export type LoggableTitle = {
  id: string;
  title: string;
  year: number | null;
  posterUri: string | null;
  /**
   * The landscape still for the new layout's artwork head (BI3), where the caller has it.
   * Absent, the poster is cropped into the same frame; neither, the title fallback colour.
   */
  backdropUri?: string | null;
  /**
   * Decides the category line. A whole show is loggable and rankable in its own pool since
   * 20261114000200; its seasons are separate titles with separate rankings.
   */
  kind: 'movie' | 'season' | 'series';
  /** For a season, the series it belongs to, so the header is not just "Season 3". */
  seriesTitle?: string | null;
  /** For a season, its number, so the header reads "The Last of Us, S1". */
  seasonNumber?: number | null;
};

export type LogSheetProps = {
  /**
   * **The parent-show decision a season's ranking left open** (WS-TVC, founder spec t168u
   * §3B). Present only on the post-rank sheet a season's *Add details* opened while Update
   * Show was on offer: the completion area is then `Update Show Ranking` and `Keep Show
   * Ranking` instead of Done, and both wait for the details to land first. Dismissing the sheet
   * records nothing.
   */
  showDecision?: ShowDecision | null;
  /** Update Show, after the details barrier: the show's ordinary correction, linked. */
  onUpdateShow?: (link: UpdateShowLink) => void;
  title: LoggableTitle | null;
  onClose: () => void;
  /**
   * What the reader came here to write, which decides only the *starting* state of
   * the visibility control on a note that does not exist yet.
   *
   * `note` — the default, and what every logging entry point means. Opens private.
   * `review` — the Reviews tab's "Write a review", which is a request to publish and
   * would be a broken promise if it quietly saved something only the author can read.
   *
   * It never overrides a stored value: a note that already exists always opens on the
   * visibility it was saved with, whichever door the reader came through.
   */
  noteIntent?: 'note' | 'review';
  /**
   * Called once a bucket is settled and the title can be ranked.
   *
   * Fired automatically — there is no longer a "Find where it lands" button. The
   * founder reversed the separate-acts rule on 2026-08-15; the reasoning is in
   * `choose` below.
   *
   * `mode` decides which RPC opens the session. `start` is a first ranking and the
   * bucket has already been saved by then. `rebucket` is a *ranked* title changing
   * bands: `rank_rebucket` does the unrank, the bucket change and the fresh session
   * in one server call. `rerank` is a ranked title keeping its band, which
   * `rank_rebucket` refuses — `rankAgain` unranks and re-opens instead.
   *
   * For both ranked modes the bucket must **not** be written here first: on a rebucket
   * the server owns the change, and on a rerank there is no change to write — either
   * way `set_bucket` answers with its 55000 refusal.
   */
  onRank?: (
    bucket: BucketId,
    mode: 'start' | 'rebucket' | 'rerank',
    context?: RankContext,
  ) => void;
  /**
   * Which screen opened this, for `title_logged` alone. Two screens mount this sheet
   * and the route underneath it is not the same question as where somebody decided to
   * log something.
   */
  surface: Surface;
  /**
   * Set when this sheet is being shown as the state *after* a ranking rather than
   * before one — the score the title just landed on, and where it landed.
   *
   * **This is the answer to the founder's central complaint**, which was that ranking
   * threw you out of the log. Tap a bucket, answer four comparisons, see a number, and
   * the flow was over: the review you might have written and the people you watched it
   * with were behind a second visit to a sheet you had just left, and nothing on the
   * reveal said so.
   *
   * So ranking becomes a subflow of logging and this sheet is what it returns to. It
   * is deliberately *this* sheet and not a new one: the rows below are the canonical
   * implementation of "the rest of your log", and a dedicated Finish screen would be a
   * second copy of them that could drift. What `postRank` changes is only the top of
   * the sheet — the bucket question is answered, so its place is taken by the answer —
   * and the addition of a Done at the foot.
   *
   * Null in the ordinary case, which is every entry point that is not a ranking that
   * just finished.
   */
  postRank?: PostRank | null;
  /**
   * Open the writing composer as soon as the sheet appears.
   *
   * The Ranked menu's writing row is what uses it: a row that names a piece of
   * writing should land the reader in it rather than in a sheet where they have to
   * find the row again.
   *
   * **It cannot publish anything by itself.** With one Note row the value only ever
   * opens the composer; which visibility the writing carries still resolves the way
   * it always has — a note that already exists opens on the value it was *saved*
   * with, whichever door was used, and only the named value can seed a note that
   * does not exist yet. That ordering is the whole privacy property of this sheet
   * and this prop is deliberately too weak to break it.
   *
   * **The title page's "Write a review" uses it too** (title/reviews-everywhere,
   * 2026-11-22), with `public` and `noteIntent: 'review'`, and the field is focused as it
   * opens. On a ranked title that is the composer on the log that is already there; after a
   * first ranking "Write a review" began, it is the post-rank sheet — the one place the
   * post-rank rule below gives way, because the reader asked to write before they ranked.
   */
  openWriting?: NoteVisibility | null;
  /**
   * Open one of the stacked rows as soon as the sheet appears.
   *
   * Added for the Ranked menu's *Who I watched with* row (founder, 2026-08-29), which
   * names a field and so should land the reader in it rather than in a sheet where they
   * have to find it. `openWriting` is the same idea for the note, and the two are
   * separate props because they mean different things: one also carries a visibility.
   *
   * **It opens a row and nothing else.** No write, no ranking, no new log — the row it
   * expands is the one the reader would have tapped, editing the log occurrence the
   * sheet is already about.
   */
  openSection?: Exclude<Expanded, 'notes'>;
  /**
   * Finishing from the post-rank state, which is a different act from dismissing.
   *
   * The caller usually wants both to close the sheet, and the reason they are two
   * props is that the ranking flow has more to unwind than a dismissal does — the
   * ranking sheet behind this one is still mounted. Falls back to `onClose`.
   */
  onDone?: () => void;
  /**
   * Set by Watch History, which opens this sheet for its **Edit ranking** (UI consistency
   * sprint, 2026-11-10). From the second viewing the sheet's date row becomes `Watched N
   * times ›`, a push to Watch History — which, opened from Watch History, would stack the
   * same screen on itself. The row is simply not drawn there: the reader is already on it.
   * Nothing else about the sheet changes.
   */
  inWatchHistory?: boolean;
  /**
   * **Share a watch's note as a review** (B5): the composer opens on this text, which is a
   * watch's own private note (`watch_events.note`) offered by Watch History.
   *
   * It is a *draft*, held rather than written, and the rule that keeps it safe is that
   * nothing about it reaches the server until the reader takes the composer's own explicit
   * act — *Share as a review*:
   *
   *   - Opening writes nothing. The text is an overlay, not a dirty edit, so closing the
   *     sheet, collapsing the row, blurring the field and backgrounding the app all leave
   *     the title's note exactly as it was.
   *   - Typing and the Spoilers chip are held too. The autosave is the composer's contract
   *     for writing the reader has already committed to; this text has not been, and
   *     autosaving it would rewrite — and, over a published review, republish — the title's
   *     note before anybody pressed Share.
   *   - It opens **private**, whatever is stored and whatever the remembered choice says.
   *     The watch note is writing that already exists, and `NoteClaims`' rule is that no
   *     caller pre-sets *Share as a review* on for such writing: the reader turns it on.
   *   - That tap is the commit. It writes the draft as it then reads, with the spoiler
   *     choice beside it, through `saveDetails`' ordinary `save_note` path — the title's
   *     review pathway, and never `set_watch_details`. From then on the composer is the
   *     ordinary one: further typing autosaves into the review it just published.
   *
   * Replacing an existing note is the caller's question to ask before it seeds this
   * (Watch History confirms *Replace your review?*). Ignored in the post-rank state, which
   * is a ranking returning to the sheet rather than the reader opening it to write.
   * The watch note itself is never read or written here.
   */
  seedNote?: string | null;
};

/**
 * What the act that led to a ranking was, for the completion screen to know.
 *
 * `freshLog` is true only when this sheet's tap created the title's seen row and its first
 * watch, which is the same fact `watch_logged` is counted on (`log_title` answered
 * `created`, or this sheet's own detail write did a moment earlier). It is what makes a
 * season's placement "tied to a new watch" for **Update Show**: a re-rating of something
 * already in the collection, or an import being ranked, is not. No timestamp is read.
 */
export type RankContext = { freshLog: boolean };

/**
 * What a ranking just decided, as this sheet needs to restate it.
 *
 * Passed in rather than read: the ranking session already had all three from
 * `rank_answer`'s reply, and re-querying for a number the previous screen was
 * holding would put a spinner in the middle of a finished act.
 */
function PlacementHeader({result}:{result:PostRank}){
  const category=asRankingCategory(result.category);
  const score=useCountUp(result.score,0,1000);
  return <RankReceipt score={result.score} shown={score} placement={result.position > 0 ? (result.movementLabel || '#'+result.position)+' in '+CATEGORY_NAME[category] : ''}/>;
}
export type PostRank = {
  movementLabel?:string;
  score: number;
  position: number;
  /** The server's own word — `movies`, `tv_seasons` or `tv_shows`. */
  category: string;
};

/**
 * The log sheet (screens.md §4).
 *
 * A compact bottom sheet of stacked modules, not a full-height page. Beli 224 is the
 * structure: a header, the bucket prompt, then rows that state their value and spend
 * space only when opened. What is borrowed is density and hierarchy; the palette,
 * the serif and the poster treatment stay Bingd's (PRD §5).
 */
export function LogSheet({
  title,
  onClose,
  onRank,
  surface,
  noteIntent,
  postRank,
  openWriting,
  openSection,
  onDone,
  inWatchHistory,
  showDecision,
  onUpdateShow,
  seedNote,
}: LogSheetProps) {
  if (!title) return null;

  // Keyed by the title, and unmounted entirely when there is none. Both matter: a sheet
  // that stays mounted between titles inherits the last one's bucket, its message and —
  // worst of all — its note overlay, which would then be filed against whatever is on
  // screen now. The unmount is also what makes the autosave's last-net flush safe: the
  // flush armed by the old body still holds the old title.
  return (
    <Body
      key={title.id}
      title={title}
      onClose={onClose}
      onRank={onRank}
      surface={surface}
      noteIntent={noteIntent}
      postRank={postRank}
      openWriting={openWriting}
      openSection={openSection}
      onDone={onDone}
      inWatchHistory={inWatchHistory}
      showDecision={showDecision}
      onUpdateShow={onUpdateShow}
      seedNote={seedNote}
    />
  );
}

type Expanded = 'notes' | 'date' | 'who' | null;

/**
 * How long typing may rest before the note is persisted.
 *
 * Long enough that a sentence in progress is not a write per word; short enough that
 * "I typed it, then the app was killed" has a saved note behind it in almost every
 * real sequence. Every path that leaves the field — blur, collapsing the row, the
 * sheet closing, the app backgrounding, unmount — flushes immediately rather than
 * waiting this out.
 */
const AUTOSAVE_DELAY = 1200;

/**
 * The ceiling on how long typing may stay unsaved, however continuous.
 *
 * A trailing debounce alone re-arms on every keystroke, so a sentence typed
 * without a 1.2s pause could ride unsaved for its whole length — review 66b's
 * correction of this file's own claim. Once dirty text has waited this long, the
 * next keystroke saves instead of re-arming, so the exposure of any crash,
 * force-quit or conflict is bounded by this number rather than by typing stamina.
 */
const AUTOSAVE_MAX_WAIT = 4000;

/**
 * Whichever of two `note_updated_at` readings is newer, by instant rather than by
 * string: both come from the same server, but one arrives through PostgREST's row
 * serialisation and the other through a jsonb reply, and assuming their text forms
 * sort identically is a bet this comparison does not need to make.
 */
const newerVersion = (a: string | null, b: string | null): string | null => {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
};

/** PRD §14. Mirrors `watch_tags.max_per_watch`, which is what actually enforces it. */
const MAX_COMPANIONS = 10;

/**
 * What a row says while it cannot be opened.
 *
 * `undefined` for `ready`, which is what makes the row live — `SheetRow` treats any
 * reason at all as a disable. "Unavailable" rather than "Failed": the row is not
 * broken, it is unusable right now, and the retry beneath says what to do about it.
 */
const GATE_REASON: Record<'loading' | 'ready' | 'unavailable', string | undefined> = {
  loading: 'Loading',
  ready: undefined,
  unavailable: 'Unavailable',
};

function Body({
  title,
  onClose,
  onRank,
  surface,
  noteIntent = 'note',
  postRank = null,
  openWriting = null,
  openSection = null,
  onDone,
  inWatchHistory = false,
  showDecision = null,
  onUpdateShow,
  seedNote = null,
}: LogSheetProps & { title: LoggableTitle }) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const profile = useCurrentProfile();
  const detectBeforeRank = useNewUnlocks(profile.id);
  function captureLogAwards(){
    trackCelebrations(detectBeforeRank().then(rows=>rows.map(row=>({kind:'award' as const,...row}))));
  }
  const logState = useLogState(profile.id, title.id);
  /**
   * What a new note opens on for this reader: their last explicit *Share as a review*
   * tap on a new note, or private if they have never made one (`note-visibility-pref`).
   *
   * Null until the local store answers, and the Note row stays shut until it has — see
   * `notesReady`. A composer that opened private and turned shared a frame later, under
   * somebody already typing, is exactly the publication this rule exists to prevent.
   */
  const [rememberedVisibility, setRememberedVisibility] = useState<NoteVisibility | null>(null);
  useEffect(() => {
    let cancelled = false;
    void readNewNoteVisibility(profile.id).then((stored) => {
      if (!cancelled) setRememberedVisibility(stored);
    });
    return () => {
      cancelled = true;
    };
  }, [profile.id]);
  const { data: existing } = logState;
  const state = existing ?? emptyLogState;
  /**
   * Whether the server has said what is already stored about this title.
   *
   * The note editor is gated on it, and that gate is load-bearing rather than
   * cosmetic. Before this read lands the sheet is showing `emptyLogState` — no
   * text, and the forward-facing `public` — for a title that may already carry a
   * note written back when notes were private. Independent review, 2026-08-16,
   * found two ways that published one:
   *
   *   - type into the empty field and blur. `state.exists` is still false, so the
   *     write goes through `log_watched` carrying `public`, and the server applies
   *     it to the row that was there all along.
   *   - flip a claim while the field is empty. Nothing is written, correctly — but
   *     the edit is retained, and when the historical text arrives underneath it
   *     the next save carries a visibility chosen against a blank field.
   *
   * Both are the same defect: the editor was letting someone decide about a note
   * they had not been shown. The overlay pattern below is right for an editor whose
   * baseline is known; it cannot be right for one whose baseline is still in
   * flight. `isPending` is not used, because a background refetch after a save
   * leaves `existing` defined and must not close the editor under the user.
   */
  const loaded = existing !== undefined;
  /** The note can be opened: what is stored has been read, and so has the share preference. */
  const notesReady = loaded && rememberedVisibility !== null;

  /**
   * Three states, not two.
   *
   * The gate above was written as "loaded or not", and on the founder's device that
   * turned a backend one migration behind the client into a row that said `Loading`
   * for ever: `useLogState` selects `note_visibility`, the column was not there, the
   * query failed, and `existing` stayed undefined — which the sheet could not tell
   * apart from a slow network.
   *
   * So a failed read is now its own state, and it keeps the privacy property rather
   * than trading it away. The editor stays shut, because the reason it is shut has
   * not changed: with no answer about what is stored, we cannot know whether this
   * title carries a note written when notes were private, and opening on the
   * forward-facing `public` is exactly the publication the gate exists to prevent.
   * What changes is that the row now says so, and offers the retry.
   */
  const fieldState: 'loading' | 'ready' | 'unavailable' = loaded
    ? 'ready'
    : logState.isError
      ? 'unavailable'
      : 'loading';

  /**
   * Edits overlay what the server said, rather than being copied out of it.
   *
   * `null` means "not touched here yet", so each field falls through to the stored
   * value until the user changes it. The obvious alternative — seeding local state
   * from the query in an effect — needs a "have I hydrated" flag, races the first
   * render (the query resolves *after* it, so the fields flash empty), and discards
   * whatever is half-typed the next time an invalidation returns. An empty string is
   * a real edit and `??` passes it through, which is what makes clearing a note work.
   */
  const [bucketEdit, setBucketEdit] = useState<BucketId | null>(null);
  /**
   * A watch's note offered as a review (`seedNote`), read once as the sheet mounts — it is
   * keyed by the title, so the initial value is the answer. The draft is the note overlay
   * and the visibility opens private; `holdingSeed` is what keeps either from being
   * written until *Share as a review* (see the prop). A ref, because the autosave's
   * timers and `saveDetails` read it outside render; `holding` is the same fact for render.
   */
  const [seeded] = useState(() => seedNote !== null && !postRank);
  const holdingSeed = useRef(seeded);
  const [holding, setHolding] = useState(seeded);
  const [noteEdit, setNoteEdit] = useState<string | null>(seeded ? seedNote : null);
  const [visibilityEdit, setVisibilityEdit] = useState<NoteVisibility | null>(
    seeded ? 'private' : null,
  );
  const [spoilersEdit, setSpoilersEdit] = useState<boolean | null>(null);
  const [dateEdit, setDateEdit] = useState<string | null>(null);
  /**
   * "I watched this, I do not remember when", held separately from `dateEdit`.
   *
   * Not folded into `dateEdit` as a third value, because that field follows this
   * sheet's overlay convention exactly — null means *untouched* — and a null that
   * sometimes meant "untouched" and sometimes meant "cleared" is the ambiguity the
   * server side of this feature exists to remove (20260824000100). A separate flag
   * says which of the two happened.
   */
  const [dateCleared, setDateCleared] = useState(false);
  /**
   * The reader's last explicit *Today* or *Earlier* from this logging sitting
   * (`when-session.ts`, founder decision R4), read once as the sheet mounts.
   *
   * It only ever speaks for a title this sheet is logging for the first time — see
   * `startsEarlier` — and never in the post-rank state, which is a title that has just
   * been ranked rather than one being logged. Seeded rather than read in an effect for
   * the reason every other seed here gives: the sheet mounts fresh per title.
   */
  const [carried] = useState(() => (postRank ? null : carriedWhen(profile.id)));
  /**
   * Whether the date row may still open by itself for a carried *Earlier*.
   *
   * True until the reader touches any row. After that the rows are theirs: collapsing
   * the note must not pop the calendar back open underneath it.
   */
  const [dateAutoOpen, setDateAutoOpen] = useState(true);
  // Seeded rather than set in an effect: the sheet is keyed by the title and mounts
  // fresh for each one, so the initial value *is* the answer and an effect would only
  // be a second render saying the same thing.
  /**
   * **Nothing is open in the post-rank state, and that is the founder's correction of
   * 2026-08-30.**
   *
   * "Add more details" means *the whole log*: who I watched with, the note and its two
   * claims, and the watch date. All three rows have always been rendered here — but a
   * sheet that arrives with the note composer already expanded, under a keyboard, on a
   * phone, puts the other two below the fold. The founder read that off the device as
   * "Add more details only opens the Note", and they were describing what they could
   * see.
   *
   * So `openWriting` is honoured only when the sheet was opened *to write something* —
   * which is what that prop is for, and what the Ranked menu's writing row means by it.
   * A ranking that has just finished is not that: it is the reader being handed the rest
   * of their log, and the rest of their log is a list they should be looking at.
   *
   * Stated here rather than by clearing the prop at the call site, because "the post-rank
   * sheet opens on nothing" is a property of this sheet and there are two callers.
   *
   * Seeded rather than set in an effect: the sheet is keyed by the title and mounts
   * fresh for each one, so the initial value *is* the answer and an effect would only be
   * a second render saying the same thing.
   */
  /**
   * The exception, and the only one: a ranking that "Write a review" began returns to the
   * composer it was begun for. The reader asked to write before they ranked, so the sheet
   * they finish into is the writing — the other rows are still one tap away under it.
   */
  const writeAfterRank = Boolean(postRank && openWriting && noteIntent === 'review');
  const [expanded, setExpanded] = useState<Expanded>(
    // `postRank` wins over both, for the reason recorded above the `openWriting` prop:
    // a reveal that arrives with a row already open under the keyboard is not the sheet
    // the reader just finished ranking into — unless it was ranked to be written about.
    writeAfterRank
      ? 'notes'
      : postRank
        ? null
        : openSection
          ? openSection
          : openWriting || seeded
            ? 'notes'
            : null,
  );
  /**
   * Whether the field takes focus as it first appears: only when the sheet was opened *to
   * write* (`openWriting`), never for a seeded watch note or a row the reader opened.
   */
  const [focusOnOpen] = useState(
    () => Boolean(openWriting) && !seeded && (writeAfterRank || !postRank),
  );
  /**
   * A bucket tap is being handled, so a second one is ignored rather than raced.
   *
   * This replaced the `saving` flag and its depth counter (Option A, 2026-11-04). That
   * flag counted *every* write in flight and `choose` refused while it was set, which
   * was a guard against a bucket racing a date write. The race is now closed by waiting
   * for the write lanes instead (see `choose`), so the only thing left to refuse is the
   * bucket's own double tap — and a ref says that without a render per write.
   */
  const choosing = useRef(false);
  const [committingRating,setCommittingRating]=useState(false);
  /**
   * Set when a detail write here — a note, a date or a companion — is what created the
   * `user_media` row, so `choose` can still count the title's first watch when
   * `log_title` then finds the row already there. See `watch_logged` in `commitBucket`.
   */
  const detailsCreatedRow = useRef(false);
  /**
   * The same fact for render. The row this sheet's own detail write created is still the
   * title being logged for the first time, so the date row keeps showing what the reader
   * chose (the pending Today, or a carried Earlier) rather than reading the brand-new
   * dateless row as a deliberate "Earlier". See `existedBefore`.
   */
  const [detailsCreated, setDetailsCreated] = useState(false);
  /**
   * How many detail writes have been refused, so a bucket tap that waited on one can tell
   * that it failed while it waited (Codex review, 2026-11-04). See `choose`.
   */
  const detailFailures = useRef(0);
  /** Whether a bucket tap has already been held once for a failure the reader is shown. */
  const heldForFailure = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);

  const people = useTaggablePeople(profile.id, expanded === 'who');
  const companions = useCompanions(profile.id, title.id);
  const saveCompanions = useSetCompanions(profile.id);
  // Same overlay rule as the note: null means untouched, so the stored list shows
  // until the user changes it and an empty selection is a real edit.
  const [companionEdit, setCompanionEdit] = useState<string[] | null>(null);
  const companionRequest = useRef(0);
  const companionQueue = useRef<Promise<void>>(Promise.resolve());
  // Set once this sheet has created the `user_media` row itself — by the companion
  // path or by `saveDetails`' log_watched branch. The query's answer lags that write
  // by an invalidation, so without it two quick taps would both read `exists: false`
  // and both try to log the watch — and, review 66's finding, chained note saves
  // would keep using the coalescing writer against a row that already exists. Only
  // ever written from inside an async callback, never during render.
  const createdRow = useRef(false);
  // A first-watch draft is local until log_title confirms the watch. Subsequent
  // retries use the same acknowledgement and never create another watch.
  const draftWriting = useRef<Writing | null>(null);
  const [memoryEdit, setMemoryEdit] = useState<string | null>(null);
  const knownMemory = useRef<string | null>(null);
  const memory = memoryEdit ?? state.memory ?? '';
  const savingWriting=useRef<Promise<void>|null>(null);
  const [writingBusy,setWritingBusy]=useState(false);
  const resumeRank=useRef<(()=>Promise<void>)|null>(null);
  /**
   * One lane for every write that touches `watched_on`.
   *
   * The same machinery, and the same reason, as `companionQueue` below. Two date
   * writes target one column, neither carries a version the server could reject a
   * stale one by, and the one that *lands* last decides what is stored — so
   * overlapping them makes the result a function of network timing rather than of the
   * order the reader tapped. Independent review 36 found the concrete pair: tap
   * "Don't remember", then "Today" before the first reply arrives, and whichever
   * response wins the race decides whether the date is stored, while the sheet goes on
   * displaying the second tap either way.
   *
   * Chaining is enough here. It does not need the sequence number the companion picker
   * carries, because no reply is applied to state — the local overlay already shows the
   * tap, and the queue is only deciding what reaches the server.
   *
   * A ref rather than state: it is machinery, and re-rendering on it would be a render
   * per tap for nothing on screen.
   */
  const dateQueue = useRef<Promise<void>>(Promise.resolve());
  const queueDateWrite = (run: () => Promise<void>) => {
    // Both arms, so one rejected write does not poison the lane for every later one.
    const next = dateQueue.current.then(run, run);
    dateQueue.current = next.catch(() => {});
    return next;
  };

  /**
   * The newest `note_updated_at` this sheet has seen, from either writer's reply.
   *
   * `state.noteVersion` lags every save by an invalidation round trip, so a second
   * autosave inside that window would carry the *pre-save* base version and earn the
   * 55000 conflict against this sheet's own write. The ref carries the version the
   * server just returned; `saveDetails` sends whichever of the two is newer, and a
   * real conflict — another device moved the note — still refuses, because neither
   * source knows that version.
   */
  const knownNoteVersion = useRef<string | null>(null);
  /**
   * The claims the server last acknowledged from this sheet, for the same reason:
   * `state.noteVisibility` trails a save by a refetch, and a second toggle inside
   * that window must be judged against what was actually stored, not against the
   * pre-save read. Null means "trust the query" — the reset after a conflict.
   */
  const knownClaims = useRef<{ visibility: NoteVisibility; spoilers: boolean } | null>(null);
  /**
   * And the text itself, completing the set (review 66 follow-through): "did the
   * note change" judged against `state.note` alone misses the write whose target
   * happens to equal the stale read — the named case being a clear. Type, let the
   * autosave land, clear the field: the server holds the text, the query still says
   * empty, `'' === ''` says nothing changed, and the clear never leaves the device —
   * the old text resurrects on reopen. Null means "trust the query".
   */
  const knownNote = useRef<string | null>(null);
  const stored = companions.data?.map((c) => c.id) ?? [];
  const chosen = companionEdit ?? stored;
  // Mutual follows plus whoever is already on this watch. See `taggableWith`.
  const taggable = taggableWith(people.data ?? [], companions.data ?? []);

  const bucket = bucketEdit ?? state.bucket;
  const note = noteEdit ?? state.note;
  /**
   * Three sources, in priority order: what the reader just chose, then what the note
   * was saved as, then what they came here to write.
   *
   * The middle term is the promise — a note that exists opens on its stored value and
   * nothing else, so arriving through "Write a review" can never republish something
   * the author kept private. The last term only ever decides a note that has no stored
   * value to contradict.
   */
  /**
   * **A new note opens private** (founder, 2026-11-04; `note-visibility-pref.ts`).
   *
   * It becomes a public review only when the reader turns *Share as a review* on for it.
   * There is no remembered habit any more: a past "shared" would publish the next note
   * without that note's own act. `noteIntent === 'review'` — the title's "Write a review"
   * — is that act made before writing, so it still opens shared. Writing that already
   * exists opens on its stored value whatever happens here.
   */
  const visibility =
    visibilityEdit ??
    (state.note
      ? state.noteVisibility
      : (openWriting ??
        (noteIntent === 'review'
          ? 'public'
          : (rememberedVisibility ?? DEFAULT_NEW_NOTE_VISIBILITY))));
  const spoilers = spoilersEdit ?? state.noteSpoilers;
  const effectiveDate = dateEdit ?? state.watchedOn ?? today();
  /**
   * A title being logged for the first time, opening on the *Earlier* the reader chose
   * for the previous one (R4).
   *
   * Three conditions, each load-bearing. `loaded`, because "first time" is a fact only
   * the read can state. `!state.exists`, because the carry is about logging a new title
   * and says nothing about one already in the collection — that title's own stored date
   * (or its absence) is what the row shows. And `dateEdit === null`, so a *Today* or a
   * picked date tapped here wins at once.
   */
  /**
   * Whether the title was in the collection before this sheet touched it.
   *
   * `state.exists` alone stops meaning that once a note, a date or a companion saved
   * before the bucket (Option A) has created the row: the refetch then reports a row
   * that exists, has no date, and was made a moment ago by this sheet. Read as
   * "already logged", it flipped the date row from Today to Earlier under the reader
   * and made the bucket log the title as undated. It is still a first log.
   */
  const existedBefore = state.exists && !detailsCreated;
  const startsEarlier = carried === 'earlier' && loaded && !existedBefore && dateEdit === null;
  /**
   * Whether the row is deliberately dateless, which is a different thing from having
   * no date *yet*.
   *
   * Today is a pending default and the sheet is allowed to display it as one — that is
   * what `choose`'s stamp below makes true. It stops being honest once the row exists
   * and still has no date, because by then the stamp has either run or been declined:
   * a title that has been logged and carries no date is one nobody recorded a date for,
   * and "Today" over it is the sheet claiming something it did not save.
   *
   * `dateEdit` overrides it, so a date picked in this session shows immediately rather
   * than waiting for the write and the refetch.
   */
  const datelessOnPurpose =
    dateCleared || startsEarlier || (existedBefore && !state.watchedOn && !dateEdit);
  /**
   * The date a write that *creates* the row should carry: none at all when the reader
   * has said Earlier, however they said it. `effectiveDate` alone falls back to today,
   * which is right for display and wrong for a title somebody has just told us they
   * saw at some unknown point.
   */
  const creatingDate = datelessOnPurpose ? null : effectiveDate;
  // Open by itself only for a carried Earlier, and only until the reader touches a row.
  const dateOpen = expanded === 'date' || (expanded === null && dateAutoOpen && startsEarlier);

  /**
   * How many viewings this title has, which decides whether the date row is a date row
   * at all (§J.2).
   *
   * A count rather than the history: this sheet draws one label from one integer, and
   * reading a twenty-row diary to decide whether to say "Watch date" would be a list on
   * the wire for a string.
   */
  const watchCount = useWatchCount(profile.id, title.id);
  const watchLabel = watchCountLabel(watchCount.data ?? 0);
  const multipleWatches = watchLabel !== null;

  // Logging is a collection change like any other: it writes a feed event, moves the
  // watchlist, and changes what this reader has watched. The same set as ranking.
  const refresh = () => invalidateAfterCollectionChange(queryClient, profile.id, title.id);

  /**
   * What is stored about this title, answered only once the read is at rest.
   *
   * `choose` needs "is there a date already" as a fact, and the render closure
   * cannot supply one: the buckets are live before `useLogState` resolves, and a
   * reopened sheet shows cached data while `staleTime: 0` refetches behind it — a
   * date recorded on another device is exactly what that refetch carries
   * (independent reviews 33, 33b). A fetch still in flight is therefore *waited
   * out* rather than guessed at, so the decision is made against the truth in both
   * directions: a stored date is never overwritten, and a genuinely dateless title
   * still gets its stamp even when the tap raced an invalidation's refetch. The
   * wait is bounded by the fetch itself, which always settles; a read left
   * `paused` (offline) or `error` resolves to no answer, and no answer stamps
   * nothing.
   */
  const settledLogState = (): Promise<LogState | undefined> => {
    const key = queryKeys.logState(profile.id, title.id);
    const atRest = (): LogState | undefined | null => {
      const read = queryClient.getQueryState<LogState>(key);
      if (read?.fetchStatus === 'fetching') return null;
      return read?.status === 'success' ? read.data : undefined;
    };

    const now = atRest();
    if (now !== null) return Promise.resolve(now);
    return new Promise((resolve) => {
      const unsubscribe = queryClient.getQueryCache().subscribe(() => {
        const later = atRest();
        if (later !== null) {
          unsubscribe();
          resolve(later);
        }
      });
    });
  };

  const report = (result: WriteResult) => {
    if (result.outcome === 'ranked') {
      detailFailures.current += 1;
      setProblem('Ranking owns this one. Change the bucket to re-rank it.');
      return false;
    }
    if (result.outcome === 'failed') {
      detailFailures.current += 1;
      setProblem(result.message);
      return false;
    }
    return true;
  };

  /**
   * Save the bucket, then go straight into ranking.
   *
   * The button that used to sit between these two steps is gone (founder decision,
   * 2026-08-15, reversing PRD §11). Three cases have to stay distinct:
   *
   *   - not ranked yet: save, then hand off to the ranking sheet;
   *   - ranked, same bucket: **re-rank inside that same bucket.** This used to return
   *     without doing anything, on the reading that re-selecting what is already chosen
   *     is not a change. The founder found what that reading costs on the device: a
   *     Loved title, Change your rating, Loved — and the app does nothing at all, with
   *     no message saying why. The bucket is indeed not the change being asked for. The
   *     *position* is, and re-opening a rating already given is the only way anybody has
   *     to say so. No `set_bucket` call is made, which is what the old 55000 note was
   *     really about;
   *   - ranked, different bucket: move the band, and re-run the comparisons in it.
   *
   * **Both ranked branches are reached from one row.** Since 2026-09-08 the Ranked menu
   * offers *Edit ranking*, which lands here, and *Log another watch*, which does
   * not — the second and third cases above are the two halves of that one correction, and
   * the chooser is where the reader says which they meant.
   *
   * ---------------------------------------------------------------------------
   * **NO CONFIRMATION, AND IT MUST NOT COME BACK** (founder QA, 2026-09-21)
   *
   * Both ranked branches used to stop on a card — "Rank <title> again? You will compare it
   * again. Nothing changes until you finish. [Re-rank] [Cancel]" — before handing off.
   * The approved contract is that *Edit ranking* goes **straight into the
   * comparisons**: the band tap is the decision, and a second question about the same
   * decision is a step the reader has already answered.
   *
   * The card was also protecting nothing. `20260826000500` runs the session *over* the
   * position the title holds, so the score, band and place survive until a new placement
   * completes: cancelling the comparisons — Close, back, a dropped connection — leaves the
   * ranking exactly as it was. That is the only thing "Nothing changes until you finish"
   * ever promised, and the comparison sheet keeps that promise by itself.
   *
   * No watch is recorded on either path: `rank_again(p_new_watch: false)` and
   * `rank_rebucket` are corrections of the current watch. The rewatch is *Log another
   * watch*, a different row with a different sheet (§J.3).
   */
  const choose = async (chosen: BucketId) => {
    // One bucket tap at a time. This used to be `if (saving) return`, which also refused
    // the tap while a *detail* was being written — invisible while the buckets sat above
    // the rows, and the common case once the rows come first (Option A, 2026-11-04): type
    // a note, pause long enough for the autosave, tap I liked it, and nothing happened.
    if (choosing.current) return;
    choosing.current = true;
    if(HONEY)setCommittingRating(true);
    try {
      // **Whatever the reader filled in above the buckets lands before the bucket.**
      // Typed text still waiting out its debounce is handed over now, then both lanes
      // are waited out, so a note, date or companion that creates the row has done so
      // before `log_title` asks whether it exists. Resolved lanes cost a microtask.
      if(resumeRank.current) return await resumeRank.current();
      const failuresBefore = detailFailures.current;
      flushNote();
      await Promise.all([dateQueue.current, companionQueue.current]);
      /**
       * **A detail that failed while the tap waited holds the hand-off, once** (Codex
       * review, 2026-11-04). Going on would clear its message and open the comparisons
       * over it — and the failure that matters most is a visibility change: turn Share
       * off, tap a bucket while that save is in flight, have it refused, and the note
       * stays public with nothing on screen saying so. So the first such tap stops here
       * with the message showing. The next tap goes on whatever happens, because nothing
       * above the buckets is required: a note the server keeps refusing must never be
       * what stops somebody ranking.
       */
      if (detailFailures.current !== failuresBefore && !heldForFailure.current) {
        heldForFailure.current = true;
        return;
      }
      await commitBucket(chosen);
    } finally {
      choosing.current = false;
      if(HONEY)setCommittingRating(false);
    }
  };

  const commitBucket = async (chosen: BucketId) => {
    // Read after the lanes settled, so a detail write that landed during the wait counts.
    const createdByDetails = detailsCreatedRow.current;
    if (state.ranked) {
      setBucketEdit(chosen);
      // One server call, made by the ranking sheet when it opens: `rank_rebucket` for a
      // band change, `rank_again` with `p_new_watch: false` for the same band. Nothing is
      // written here — writing the bucket first would only earn a 55000.
      onRank?.(chosen, chosen === state.bucket ? 'rerank' : 'rebucket');
      return;
    }

    setBucketEdit(chosen);
    setProblem(null);

    /**
     * What this title was **before this tap wrote anything** — asked now, ahead of
     * `set_bucket`, and answered by the same at-rest read the stamp below always used.
     *
     * The stamp used to ask *after* `set_bucket`, and asked only "is there a date?".
     * That cannot tell a title being logged for the first time from one that has been
     * in the collection for months with no date — an imported film, an onboarding pick,
     * an earlier "I don't know when" — and it stamped today onto all of them the moment
     * they were ranked, while this very sheet displayed them as dateless. Ranking now
     * is not watching now (T0b, 2026-09-19): only a title this sheet is logging for the
     * first time gets the default date.
     */
    const before = settledLogState();
    // Captured at the tap: what the reader was looking at when they chose.
    const undated = datelessOnPurpose || (carried === 'earlier' && dateEdit === null);

    // One operation id per intent. If this call is retried it must carry the same one, or
    // the ledger cannot tell a retry from a second opinion.
    const operationId = newOperationId();

    /**
     * ---------------------------------------------------------------------------
     * **ONE CALL, AND THE CONDITION IS EVALUATED IN THE SERVER** (§D.5, T3b)
     *
     * This was `set_bucket`, then a read-back, then `log_watched(today)` if the settled
     * row had no date — three round trips with a race in the middle that this file's own
     * comment named as accepted: *"the instant between that answer and the write — a
     * date recorded on another device in that gap needs a server-side conditional write,
     * which the beta accepts as a residual risk"*. `log_title` is that conditional
     * write. The bucket and the event are one statement pair under one lock, and the
     * condition — **only when this call creates the seen row** — is evaluated inside it.
     *
     * It also puts T0b's rule in the server rather than in this closure. A title that is
     * already seen gets its bucket set and **no date at all**, whatever this sheet
     * believes: ranking a title says it was seen, not when (§D.6 path 3). The client
     * half of that fix is still here and still correct; it is no longer the only thing
     * standing between an imported film and a false "watched today".
     *
     * **The basis is the reader's tap, never an inference.** `none` for *Earlier*,
     * `reader` when they chose a specific date, `today_default` when the sheet offered
     * Today and they kept it. That third value is the one §C.3.8 was missing, and it is
     * what lets §M.7's later cleanup find a fabricated date at all.
     */
    const basis: 'today_default' | 'reader' | 'none' = undated
      ? 'none'
      : dateEdit !== null
        ? 'reader'
        : 'today_default';

    const result = await logTitle({
      operationId,
      mediaItemId: title.id,
      bucket: chosen,
      watchedOn: undated ? null : effectiveDate,
      basis,
    });

    if (!report(result)) {
      setBucketEdit(null);
      // **The revert above is a guess, so it is checked rather than trusted.**
      // `set_bucket` creates the `user_media` row, and an unknown outcome means it may
      // have. Putting the control back and refreshing means the sheet redraws from
      // whatever is actually stored instead of from what this client assumed
      // (`lib/write-outcome.ts`). Independent review 21e.
      if (mustReconcile(result)) refresh();
      return;
    }

    /**
     * `title_logged`, on `ok` and **not** on `already_applied`.
     *
     * `already_applied` is `_claim_operation` answering that this exact operation id has
     * been seen before — a replay of one intent, not a second log. Counting it would
     * turn one tap on a bad connection into two titles in the funnel.
     *
     * A `failed` outcome never reaches here at all: `report` returned false above and
     * the function returned. That includes the unknown-outcome case, which is the
     * deliberate undercount written up in `lib/analytics.ts`.
     */
    if (result.outcome === 'ok') {
      track({
        name: 'title_logged',
        props: {
          media_kind: mediaKindFor(title.kind),
          surface,
          bucket: chosen === 'notForMe' ? 'not_for_me' : chosen,
        },
      });

      /**
       * `watch_logged`, and **only when this call created the seen row** (epic §P).
       *
       * The server answers `created`, which is the same fact it used to decide whether
       * to write an event at all — so the two cannot disagree. Re-rating a title that
       * was already in the collection emits nothing here, because no viewing was
       * recorded: that is §D.6 path 3, and reporting it as a watch is precisely the
       * confusion the epic exists to end.
       *
       * `basis` is the reader's own tap, never an inference, and it is the property
       * that makes §C.3.8's defect visible at all.
       */
      /**
       * Or when **this sheet's own detail write** created it a moment earlier. With the
       * details above the buckets (Option A), a note, a date or a companion is often the
       * first thing saved, and its `log_watched` is what creates the row — so `log_title`
       * answers `created: false` for what is, to the reader, the same first log. Without
       * this the funnel would lose every title logged details-first. Still once per
       * sheet: the flag is cleared as it is counted.
       */
      if (result.created || createdByDetails) {
        track({ name: 'watch_logged', props: { kind: 'first', basis, surface } });
      }
    }
    // This call may have created the row, and every later write from this sheet must
    // treat it as existing rather than wait for the refetch to say so.
    createdRow.current = true;
    detailsCreatedRow.current = false;

    /**
     * ---------------------------------------------------------------------------
     * **THE ONE STAMP LEFT, AND WHY IT IS GUARDED THE WAY IT IS** (Option A)
     *
     * A note written before the bucket creates the row through `log_watched`, which
     * carries no date when the reader left the row on Today — deliberately: it upserts,
     * and a date sent on an upsert would overwrite one another device recorded in the
     * meantime (Codex review, 2026-11-04). `log_title` then finds the row and, rightly,
     * dates nothing. So the title would end up undated under a row that said Today.
     *
     * The fill below dates it the way `log_title` would have, with the basis the reader's
     * tap earned (`today_default`), and only when all of these hold: this sheet's own
     * detail write created the row, `log_title` did not, the reader neither chose a date
     * nor said Earlier, and a fresh read shows the row is **still** undated. The last
     * check is what keeps a date recorded elsewhere from being replaced; the window
     * between that read and the write is the residual, the same shape the old stamp's
     * comment accepted. It runs off the hand-off: the comparisons do not wait for it.
     *
     * A date the reader picked before the bucket was already written by that pick, and a
     * companion tagged first sends the date the row shows — both through `log_watched`,
     * whose basis is `unattributed`. That is unchanged from before Option A.
     */
    if (createdByDetails && !result.created && !undated && dateEdit === null) {
      const date = effectiveDate;
      const key = queryKeys.logState(profile.id, title.id);
      void (async () => {
        // Only a read that actually completed after this point may authorise the write.
        // `refetchQueries` resolves even when the fetch fails or is paused offline, and the
        // cache then still holds the undated row this sheet saw before — which says nothing
        // about a date recorded elsewhere since (Codex re-check, 2026-11-04).
        const askedAt = Date.now();
        await queryClient.refetchQueries({ queryKey: key, exact: true });
        const read = queryClient.getQueryState<LogState>(key);
        if (
          !read ||
          read.status !== 'success' ||
          read.fetchStatus !== 'idle' ||
          read.dataUpdatedAt < askedAt
        ) {
          return;
        }
        const fresh = read.data;
        if (!fresh || fresh.watchedOn) return;
        const stamped = await setWatchDate({
          operationId: newOperationId(),
          mediaItemId: title.id,
          watchedOn: date,
          basis: 'today_default',
        });
        if (stamped.outcome !== 'failed' || mustReconcile(stamped)) refresh();
      })();
    }

    /**
     * ---------------------------------------------------------------------------
     * **THE SEPARATE STAMP IS GONE** (T3b, 20261003000100).
     *
     * A long block lived here: read the settled row back, decide whether this sheet
     * created it, and if so write a date in a floating promise. It existed because
     * the bucket writer could not carry a date, and it carried three defects of its
     * own that the tree spent two tranches closing --- C.3.7’s stamp on an
     * already-seen row (T0b), the acknowledged race between the read-back and the
     * write, and a second round trip on the critical path of the ranking hand-off.
     *
     * The single call above does all of it, and does the one part this could not: the
     * "did this call create the row" test is evaluated inside the lock rather than
     * against an answer that was true a moment ago.
     *
     * The read-back survives only for the carry below, which asks a different
     * question --- whether the row existed --- and is not a write.
     */
    // A new title logged under the carried mode is logging activity, so the sitting
    // stays open (`when-session.ts`). Re-rating something already collected is not.
    if (carried) {
      void before.then((prior) => {
        if (prior && !prior.exists) keepWhenAlive(profile.id);
      });
    }

    /**
     * **The refresh waits for the comparison it would otherwise delay** (perf, 2026-11-24).
     *
     * Asked for here, it went out ahead of the ranking sheet's `rank_start` and — on
     * Android, where OkHttp sends five requests per host at a time — held the first
     * comparison back by 1.7–2.7 s on the founder's Preview. Handed to
     * `holdUntilRankingOpens`, it waits out the session that ranking opens (perf P4,
     * 2026-11-25), or a ceiling if no session takes it. Without `onRank` there is no
     * comparison to wait for.
     *
     * **A placement stands in for it.** The ranking sheet's own refresh on `placed` is this
     * same call over this same title with the placed category, made after both writes, so
     * all it leaves out is the other two ranked pools — which is what `supersededBy` runs.
     * Every other end of the session (Close, back, a failure, an unmount) runs this in full.
     */
    const continueRank=async()=>{
      if(draftWriting.current){
        const writing=draftWriting.current;
        const failures=detailFailures.current;
        dirtyNote.current=false;
        await saveDetailsRef.current(writing);
        if(failures!==detailFailures.current || dirtyNote.current) return;
        draftWriting.current=null;
      }
      resumeRank.current=null;
    if (onRank) {
      holdUntilRankingOpens(refresh, {
        mediaItemId: title.id,
        supersededBy: (category) =>
          invalidateRankingsBesides(queryClient, profile.id, category),
      });
    } else refresh();
    if(onRank) captureLogAwards();
    onRank?.(chosen, 'start', {
      freshLog: result.outcome === 'ok' && (Boolean(result.created) || createdByDetails),
    });
    };
    resumeRank.current=continueRank;
    await continueRank();
  };

  /**
   * The note and the watch date, saved together.
   *
   * They travel together because they are one act of logging, but the date no longer
   * depends on the note. It used to: `log_watched` was called only when a non-empty
   * note was written, so a user could not record "I watched this last night" without
   * also typing something (screens.md §4 recorded the gap). Now the date is sent
   * whenever it has been touched or a note exists.
   */
  const saveDetails = async (next: {
    memory?: string;
    note?: string;
    date?: string | null;
    visibility?: NoteVisibility;
    spoilers?: boolean;
  }) => {
    const trimmed = (next.note ?? note).trim();
    const nextDate = next.date ?? dateEdit;
    const nextVisibility = next.visibility ?? visibility;
    const nextSpoilers = next.spoilers ?? spoilers;

    // The structural half of the gate above. The rows are not rendered before the
    // read lands, so this should be unreachable; it is here because "unreachable"
    // is a claim about the current layout, and what it guards against is writing a
    // note, or a decision about one, against a baseline nobody has seen.
    if (!loaded) return;

    // The note and its claims also wait for the remembered Share choice, which decides
    // the visibility a new note is written with. The date does not: it carries no
    // visibility, and holding it behind a note preference dropped a date picked in the
    // instant before that local read landed (Codex review of the combined candidate).
    // A held seed is not the reader's writing yet (`seedNote`): a date written meanwhile
    // goes on its own, and the draft and its claims wait for *Share as a review*.
    const held = holdingSeed.current || (draftWriting.current!==null && next.note===undefined);
    const beforeMemory = knownMemory.current ?? state.memory ?? '';
    const nextMemory = next.memory ?? memory;
    const paired = !seeded && Boolean(beforeMemory || nextMemory);
    const noteChanged = !held && notesReady &&
      (trimmed !== (knownNote.current ?? state.note) || nextMemory !== beforeMemory);
    const dateChanged = nextDate != null && nextDate !== state.watchedOn;
    // The two claims travel with the note and are meaningless without one, so a
    // toggle flipped against an empty field is held locally and written by the
    // save that first stores the text.
    //
    // Judged against the freshest known stored value, not the query alone — the
    // same lag `knownNoteVersion` covers for the version. The query trails every
    // save by a refetch, so share-then-unshare inside that window used to compute
    // "private, same as stored" from a read that predated the share, write nothing,
    // and leave the sheet showing private over a server that kept public.
    const storedVisibility = knownClaims.current?.visibility ?? state.noteVisibility;
    const storedSpoilers = knownClaims.current?.spoilers ?? state.noteSpoilers;
    const claimsChanged =
      !held &&
      notesReady &&
      Boolean(trimmed) &&
      (nextVisibility !== storedVisibility || nextSpoilers !== storedSpoilers);

    if (!noteChanged && !dateChanged && !claimsChanged) return;

    setProblem(null);

    /**
     * The date always goes through log_watched, which upserts — and this may be the
     * call that creates the row a note then needs.
     *
     * **Two writes with a middle, tracked separately from whether they succeeded.**
     * `ok` decides what the person is told; `touched` decides what gets refetched, and
     * they are not the same question. `log_watched` landing and `save_note` then being
     * refused left `ok` false and skipped the refresh, so the sheet went on showing the
     * old date over a row that had already moved. The same shape independent review 21c
     * found in `removeFromCollection` and 21e found in four more places.
     */
    let ok = true;
    let touched = false;
    /**
     * Whether the `user_media` row exists, answered by the freshest source — the
     * query, or this sheet's own acknowledged writes (`createdRow`, the companions
     * path's flag, now set by every acknowledged `log_watched` here too).
     *
     * Review 66's two Majors were both this staleness: after the first autosave
     * created the row, `state.exists` stayed false until the refetch, so every
     * chained save kept going through `log_watched` — which coalesces, so a
     * cleared note silently resurrected, and which checks no version, so another
     * device's edit could be overwritten inside the window. On the freshest
     * answer, the second save and everything after it goes through `save_note`,
     * which can clear and which carries the base version.
     */
    const rowExists = state.exists || createdRow.current;
    const createForPair = paired && noteChanged && !rowExists;
    const writesNoteHere = !paired && (noteChanged || claimsChanged) && !rowExists;

    // On the shared lane, so a date written here cannot overtake — or be overtaken by —
    // a clear the reader tapped a moment earlier. See `queueDateWrite`.
    await queueDateWrite(async () => {
      /**
       * ---------------------------------------------------------------------------
       * **THE DATE GOES THROUGH `set_watch_date` WHEN THE ROW IS ALREADY THERE** (§D.5)
       *
       * `log_watched` still works and still means what it always did — it sets the most
       * recently recorded viewing's date — but it records the basis as `unattributed`,
       * because the server cannot tell a date an old client defaulted from one the
       * reader chose. This client knows, so it says: `reader` when they picked a date,
       * `none` when they chose *Earlier*.
       *
       * It refuses `multiple_watches` on a title with several viewings, and that refusal
       * is the product decision made structural (§J.2): one date control cannot honestly
       * represent six viewings, and silently editing "the latest one" is a write nobody
       * could predict from the screen they were looking at. The sheet shows
       * `Watched N times ›` instead, and this branch is not reached.
       *
       * A note being written on a row that does not exist still goes through
       * `log_watched`, which upserts — that is the call that creates the row, and
       * `set_watch_date` deliberately cannot.
       */
      if (dateChanged && !writesNoteHere && rowExists) {
        const result = await setWatchDate({
          operationId: newOperationId(),
          mediaItemId: title.id,
          watchedOn: nextDate,
          basis: nextDate === null ? 'none' : 'reader',
        });
        if (result.multiple) {
          // Not an error the reader caused, and not one they can act on from here.
          detailFailures.current += 1;
          setProblem('This title has more than one watch. Edit them from its watch history.');
          ok = false;
        } else {
          ok = report(result);
        }
        touched = touched || mustReconcile(result);
      } else if (dateChanged || writesNoteHere || createForPair) {
        const result = await logWatched({
          operationId: newOperationId(),
          mediaItemId: title.id,
          // Omitting a field leaves the stored value alone — the server coalesces — so
          // an untouched date is not resent and cannot overwrite one already recorded.
          // A note written before the bucket (Option A) therefore creates an undated row;
          // the bucket fills in the default afterwards, guarded. See `commitBucket`.
          watchedOn: dateChanged ? nextDate : null,
          note: writesNoteHere ? trimmed : null,
          // Sent only alongside the text they describe. Passing them on a
          // date-only call would republish a note the user was not editing.
          noteVisibility: writesNoteHere ? nextVisibility : null,
          noteSpoilers: writesNoteHere ? nextSpoilers : null,
        });
        if (result.outcome !== 'failed') {
          // Only an acknowledged success proves the row is there — the companions
          // path's rule, applied to this writer too. An unknown outcome leaves the
          // flag alone, and `log_watched` upserts, so asking again stores it once.
          createdRow.current = true;
          detailsCreatedRow.current = true;
          setDetailsCreated(true);
          if (result.noteVersion) knownNoteVersion.current = result.noteVersion;
          if (writesNoteHere) {
            knownNote.current = trimmed;
            knownClaims.current = { visibility: nextVisibility, spoilers: nextSpoilers };
          }
        }
        ok = report(result);
        touched = touched || mustReconcile(result);
        // A first note that failed to land is still unsaved writing — the same
        // re-arm the save_note branch below carries. Without it, only a note on an
        // already-existing row ever retried.
        if (!ok && (writesNoteHere || createForPair) && noteChanged) dirtyNote.current = true;
      }

      // An existing note goes through save_note, which assigns rather than coalesces.
      // log_watched cannot clear one: it treats an empty string as "no change", so a
      // deleted note would reappear on the next read.
      if (ok && (noteChanged || claimsChanged) && (rowExists || createForPair)) {
        const result = paired ? await saveWriting({ mediaItemId: title.id }, {
          before: { note: knownNote.current ?? state.note, visibility: storedVisibility,
            spoilers: storedSpoilers, memory: beforeMemory },
          after: { note: trimmed, visibility: nextVisibility, spoilers: nextSpoilers, memory: nextMemory },
        }) : await saveNote({
          operationId: newOperationId(),
          mediaItemId: title.id,
          note: trimmed,
          // Whichever is newer of the query's answer and the last reply this sheet
          // received — see `knownNoteVersion`. An autosave chained behind its own
          // predecessor must not present the pre-save version as its base.
          baseVersion: newerVersion(knownNoteVersion.current, state.noteVersion ?? null),
          // Always the value the sheet is displaying, so what the user can see is
          // what gets stored — including for a note written before notes were
          // social, which opens on `private` and stays there unless they change it.
          noteVisibility: nextVisibility,
          noteSpoilers: nextSpoilers,
        });
        if (result.outcome !== 'failed') {
          if (result.noteVersion) knownNoteVersion.current = result.noteVersion;
          knownMemory.current = nextMemory;
          knownNote.current = trimmed;
          knownClaims.current = { visibility: nextVisibility, spoilers: nextSpoilers };
        }
        if (result.outcome === 'failed' && result.conflict) {
          // The stored note moved under this edit. Forget the remembered version,
          // text and claims and refetch, so the *next* save is judged against what
          // is really there. The typed text stays in the overlay — the problem line
          // says what happened, and silently discarding writing is the one thing
          // this sheet must never do.
          if (!paired) {
            knownNoteVersion.current = null;
            knownNote.current = null;
            knownClaims.current = null;
          }
          touched = true;
        }
        ok = report(result);
        touched = touched || mustReconcile(result);
        // A failed note write is still unsaved writing: re-arm the dirty flag so the
        // next flush — the next keystroke, blur or close — retries rather than
        // treating the failure as the end of the story.
        // A stale pair requires an explicit review. Never retry it automatically
        // against a newer baseline during blur, close or a date update.
        if (!ok && (noteChanged || claimsChanged)) {
          dirtyNote.current = !(paired && result.outcome === 'failed' && result.conflict);
        }
      }
    });

    if (touched) refresh();
  };
  /**
   * **The autosave lane (founder correctness pass, 2026-08-27).**
   *
   * Before this, the only thing that persisted typed text was `TextInput.onBlur` —
   * and React Native does not fire blur on unmount, so the backdrop, the hardware
   * back, the header Close, the post-rank Done and a collapsed row all discarded
   * whatever was typed. The founder met it as "my review didn't save".
   *
   * Three refs, no state: this is machinery, and a render per keystroke-adjacent
   * event is exactly what it must not cost.
   *
   * - `saveDetailsRef` — the latest render's `saveDetails`, re-pointed after every
   *   commit, so a timer or unmount cleanup armed several renders ago saves what is
   *   *now* in the field rather than what was there when the closure was made. Its
   *   updating effect is declared before the effects that read it, which is the
   *   ordering `react-hooks/immutability` requires.
   * - `dirtyNote` — there is typed text the server has not been offered yet. Set on
   *   change, cleared when a flush hands the text to `saveDetails`, re-set by
   *   `saveDetails` when the note write itself fails so the next flush retries.
   * - `autosaveTimer` — the debounce. One timer, re-armed per change; typing is not
   *   a write per keystroke, resting for `AUTOSAVE_DELAY` is one write.
   *
   * `flushNote` is safe to call from anywhere, any number of times: it does nothing
   * unless text is dirty, and `saveDetails` itself refuses no-op writes. The write
   * lands on `queueDateWrite`'s lane like every other save here, so a flush racing
   * a date tap cannot interleave.
   *
   * **The accepted residuals (reviews 66 Major 3 and 66b, disposition:
   * documented).** Two windows remain, both needing a network or cross-device
   * event inside seconds of a close:
   *
   * - A conflict on the *final* flush — another device saved a newer note during
   *   this session, and this sheet closed with unsaved tail — re-arms the dirty
   *   flag on a component that has already unmounted, so the tail (bounded by
   *   `AUTOSAVE_MAX_WAIT`, since the cap keeps continuous typing saved) is lost
   *   without a visible message. The alternative — retrying without a base
   *   version — would silently overwrite the other device's newer note, which
   *   offline-sync.md §5 forbids by name.
   * - A first note whose reply was *lost* may have committed. A changed retry
   *   converges — `log_watched` assigns the new text over the old via
   *   `coalesce(excluded.note, …)` — but a **clear** in that window is judged
   *   against the stale empty read, writes nothing, and the maybe-committed text
   *   survives on the server until the refetch (already triggered by the unknown
   *   outcome) resolves the truth for the next edit.
   */
  const saveDetailsRef = useRef(saveDetails);
  useEffect(() => {
    saveDetailsRef.current = saveDetails;
  });
  const dirtyNote = useRef(false);
  const dirtySince = useRef<number | null>(null);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushNote = () => {
    if (autosaveTimer.current) {
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }
    if (!dirtyNote.current) return;
    // Event-time machinery: this runs from handlers, timers and effect cleanups,
    // never during render; the rule flags it only transitively, because the unmount
    // effect closes over this function.
    // eslint-disable-next-line react-hooks/immutability
    dirtyNote.current = false;
    dirtySince.current = null;
    void saveDetailsRef.current({});
  };
  const scheduleAutosave = () => {
    const fire = () => {
      autosaveTimer.current = null;
      if (!dirtyNote.current) return;
      dirtyNote.current = false;
      dirtySince.current = null;
      void saveDetailsRef.current({});
    };
    if (dirtySince.current == null) dirtySince.current = Date.now();
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    // The max-wait cap: dirty text that has already waited its ceiling saves now
    // rather than re-arming — a trailing debounce alone never fires under
    // continuous typing (review 66b). "Now" is a zero-delay timer, not a direct
    // call: this runs inside the keystroke's own handler, and `saveDetailsRef` is
    // re-pointed in an effect after the commit, so a synchronous save would carry
    // the field as it was one character ago.
    const waited = Date.now() - dirtySince.current;
    autosaveTimer.current = setTimeout(fire, waited >= AUTOSAVE_MAX_WAIT ? 0 : AUTOSAVE_DELAY);
  };

  // Backgrounding is a leave-the-field event like any other. `flushNote` reads only
  // refs, so the first render's closure is never stale.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') flushNote();
    });
    return () => subscription.remove();
  }, []);

  // The last net: unmount for any reason — title change, parent deciding the sheet
  // is gone — flushes. The async write outlives the component; it captured the
  // right title and the right text from the render that armed it.
  useEffect(() => {
    return () => flushNote();
  }, []);

  /**
   * "I don't remember", which is a save and not a cancel.
   *
   * Separate from `saveDetails` because it is a different call for a structural
   * reason: `log_watched` coalesces its date, so there is no argument to it that means
   * *remove*. `clear_watch_date` is the one writer that can, and it does nothing else —
   * the bucket, the note and the companions on the row are untouched, and the title
   * stays logged, because a bucket is a watch signal in its own right.
   *
   * The optimistic flag is set first and kept even if the write fails, alongside the
   * problem message. The alternative — reverting on failure — would put the date the
   * reader just said they did not remember back under their thumb while an error sat
   * above it, and the sheet's other writers all take this shape.
   *
   * **It queues rather than refusing while another date write is in flight, and it
   * does not try to decide whether there is anything to clear.** Both of those were
   * wrong in the same way, and independent review 36 found the first of them.
   *
   * Refusing on `saving` silently dropped the clear when it followed a date the reader
   * had only just picked — the one sequence where dropping it is most obviously wrong.
   * `queueDateWrite` makes the server see the taps in the order they happened instead.
   *
   * Skipping the call when `state` shows no row and no date was the same mistake one
   * step further in: `state` is a read that lags every write this sheet makes, so it
   * says "no date" for the whole window after a bucket stamp or a picked date has been
   * sent and not yet refetched — exactly the window in which somebody changes their
   * mind. The clear would be skipped and the date it was meant to remove would land a
   * moment later, with the row reading "Not recorded" over it.
   *
   * So it always calls, and the server is specified for the empty cases: a row that is
   * absent or already dateless answers `ok` and creates nothing (20260824000100). One
   * request on a rare path is the cost of not reasoning about a stale read.
   */
  const clearDate = async () => {
    setDateEdit(null);
    setDateCleared(true);
    setProblem(null);
    // An explicit Earlier while logging a new title carries to the next one (R4). Not
    // on a title already in the collection: forgetting an old film's date is an edit,
    // and says nothing about what the reader is logging next.
    if (!state.exists || createdRow.current) rememberWhen(profile.id, 'earlier');
    await queueDateWrite(async () => {
      const result = await clearWatchDate({
        operationId: newOperationId(),
        mediaItemId: title.id,
      });
      report(result);
      if (mustReconcile(result)) refresh();
    });
  };

  /**
   * Companions are saved as they are ticked, not on close.
   *
   * The sheet has no Done button — it never has — so "on close" would mean saving
   * from an unmount, which is where writes go to be lost. Each tap is one call that
   * sends the whole list, so a failed one leaves the previous list intact rather
   * than half of a new one.
   *
   * Ticking two people quickly puts two saves in play, and each sends a complete
   * list, so their order decides the result. Independent review found both halves of
   * that: a late reply must not overwrite newer state, *and* a late request must not
   * overwrite a newer list on the server. The first is a sequence number; the second
   * needs the calls not to overlap at all, since nothing in the RPC carries a version
   * for the server to reject a stale one by.
   *
   * So each save is chained onto the last. The queue is a ref rather than state
   * because it is machinery, not something to render, and re-rendering on it would
   * be a render per keystroke-equivalent tap.
   */
  const toggleCompanion = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id];
    if (next.length > MAX_COMPANIONS) return;

    const ticket = companionRequest.current + 1;
    companionRequest.current = ticket;
    // Only the newest reply may touch state. An older one that returns late is a
    // fact about a list nobody is looking at any more.
    const stale = () => companionRequest.current !== ticket;

    setCompanionEdit(next);
    setProblem(null);

    companionQueue.current = companionQueue.current
      .then(async () => {
        // A tag hangs off a watch, so the row has to exist. Bucketing or a date will
        // usually have created it already; this covers tagging as the first thing
        // done. `createdRow` covers the second tap arriving before the first
        // write's invalidation has refreshed `state.exists`.
        if (!state.exists && !createdRow.current) {
          const created = await logWatched({
            operationId: newOperationId(),
            mediaItemId: title.id,
            // Not `effectiveDate`, which falls back to today: a reader who has said
            // Earlier and then ticks a friend must not have today written for them.
            watchedOn: creatingDate,
          });
          // Only an acknowledged success proves the row is there. An unknown outcome
          // leaves the flag false so the next tap asks again — `log_watched` upserts,
          // so asking twice about the same watch stores it once.
          if (created.outcome !== 'failed') {
            createdRow.current = true;
            detailsCreatedRow.current = true;
            setDetailsCreated(true);
          }

          /**
           * **Reconciled before the staleness check, not after it.**
           *
           * Independent review 21e: logging succeeds, the follow lapses, `set_watch_tags`
           * returns 42501 — and the sheet reverted the companion and never refreshed, so
           * the collection went on showing the title as unlogged while the database held
           * the watch. Whether a *newer* tap has superseded this one is a question about
           * the picker; whether this request moved the database is a question about the
           * cache, and the second does not depend on the first.
           */
          if (mustReconcile(created)) refresh();
          if (stale()) return;
          if (!report(created)) {
            setCompanionEdit(null);
            return;
          }
        }

        const result = await saveCompanions(title.id, next);
        // The tag list itself is reconciled inside `useSetCompanions`, on an unknown
        // outcome as well as on a commit, so it happens whether or not this reply is
        // still the newest one.
        if (stale()) return;

        if (!result.ok) {
          detailFailures.current += 1;
          // Back to whatever the server last confirmed, rather than to the optimistic
          // list that was just refused — and when the outcome is unknown, "what the
          // server last confirmed" is being refetched underneath this, so the sentence
          // says so rather than implying nothing was saved.
          setProblem(
            result.changed
              ? 'We could not confirm that. This list has been refreshed to whatever was saved.'
              : result.message,
          );
          setCompanionEdit(null);
          return;
        }
        refresh();
      })
      // One failed save must not break the chain for every later one.
      .catch(() => {});
  };

  const companionValue = chosen.length
    ? chosen.length === 1
      ? (taggable.find((person) => person.id === chosen[0])?.name ?? '1 person')
      : `${chosen.length} people`
    : 'Add';

  /**
   * The bucket in the database's own spelling, which is what `ScoreBadge` reads.
   *
   * The chips speak camelCase — `notForMe` — and `user_media.bucket` is `not_for_me`.
   * The badge only uses it for the spoken label ("8.7, I didn't like it"), so a null
   * here costs a clause and not a colour; it is mapped rather than cast because the two
   * vocabularies genuinely differ in one of the three values and a cast would be right
   * two thirds of the time.
   */
  const storedBucket = bucket === 'notForMe' ? 'not_for_me' : bucket;

  const category =
    title.kind === 'movie' ? 'Movies' : title.kind === 'series' ? 'TV show' : 'TV season';
  // The new layout's compact metadata line names the one title, not its pool (BI3).
  const kindLabel = title.kind === 'movie' ? 'Movie' : category;
  const kindNoun = title.kind === 'movie' ? 'movie' : title.kind === 'series' ? 'show' : 'season';
  // The compact identity, which is what a sheet heading is: one line, series and
  // season joined the way every other row in the app joins them (`lib/titles.ts`).
  const heading = HONEY && title.kind==='season' && title.seriesTitle && title.seasonNumber!=null ?
    title.seriesTitle+' · Season '+title.seasonNumber : compactName(title) ?? title.title;
  const written = note.trim();
  const wordCount = written ? `${written.split(/\s+/).length} words` : null;
  /**
   * **One field, one row (founder simplification, 2026-08-27).**
   *
   * `user_media` holds exactly one `note` and one `note_visibility`. A review and a
   * private note are the same text under two different answers to "who may read
   * this" — which is what `20260817001100`'s "one object, two names" established.
   *
   * The previous pass drew that one field as *two* rows — Review and Private note,
   * each converting to the other — and the founder's device verdict was that it made
   * the sheet conceptually complicated: a reader had to decide which of two names
   * their writing would go under before writing anything. So it is one row now, one
   * word, private by default; "Share as a review" is a chip beside the text, an
   * explicit act on writing that already exists rather than a fork in front of it.
   * The row's value carries the shared state, so a published note says so before
   * the composer is even opened.
   */
  const noteValue = notesReady
    ? wordCount
      ? visibility === 'public'
        ? `Shared · ${wordCount}`
        : wordCount
      : 'Add'
    : undefined;

  const toggleNotes = () => {
    setDateAutoOpen(false);
    if (expanded === 'notes') {
      // Leaving the field, so the field's contract applies: what was typed is
      // already on its way to the server before the composer is gone.
      flushNote();
      setExpanded(null);
      return;
    }
    setExpanded('notes');
  };

  // The Watch History route, for the `Watched N times ›` row (§J.2).
  const router = useRouter();

  // Every deliberate way out of the sheet flushes first. The unmount effect would
  // catch these too, but a flush that waits for an unmount is a flush that runs
  // while the modal is animating away — doing it on the tap is free and earlier.
  const close = () => {
    if(HONEY && choosing.current) return;
    if(HONEY && draftWriting.current?.note.trim()){
      Alert.alert('Discard your writing?',resumeRank.current?'Your watch was saved. Your writing has not been confirmed.':'Your writing has not been saved.',[
        {text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>{dirtyNote.current=false;draftWriting.current=null;onClose()}}]);
      return;
    }
    if(HONEY && !seeded && !postRank && (savingWriting.current || dirtyNote.current)){
      if(deciding.current)return;
      deciding.current=true;
      void (async()=>{
        try{
          const pending=savingWriting.current;
          if(pending)await pending;
          if(!decisionAlive.current)return;
          if(dirtyNote.current){
            Alert.alert('Writing not confirmed','Keep editing to retry, or leave without retrying.',[
              {text:'Keep editing',style:'cancel'},
              {text:'Leave',style:'destructive',onPress:()=>{dirtyNote.current=false;onClose();}},
            ]);
            return;
          }
          if(await detailsSettled() && decisionAlive.current) onClose();
        }finally{deciding.current=false;}
      })();
      return;
    }
    if (HONEY && postRank) {
      void finishDetails();
      return;
    }
    flushNote();
    onClose();
  };
  const finish = () => {
    flushNote();
    if(postRank) captureLogAwards();
    (onDone ?? onClose)();
  };

  /**
   * **The details land before the show is decided** (WS-TVC §3B), by the barrier `choose`
   * uses: the note's debounce handed over, the date and companion lanes waited out, and
   * the first decision held once if a detail failed meanwhile, with its message showing.
   * Resolves whether to go on.
   */
  const detailsSettled = async () => {
    const failuresBefore = detailFailures.current;
    flushNote();
    await Promise.all([dateQueue.current, companionQueue.current]);
    if (HONEY && (detailFailures.current !== failuresBefore || dirtyNote.current)) return false;
    if (detailFailures.current !== failuresBefore && !heldForFailure.current) {
      heldForFailure.current = true;
      return false;
    }
    return true;
  };

  /** One decision at a time, synchronously: a double tap is one Update or one Keep. */
  async function finishDetails() {
    if (!HONEY) return finish();
    if (deciding.current) return;
    deciding.current = true;
    let finished = false;
    try {
      if (await detailsSettled() && decisionAlive.current) {
        finished = true;
        finish();
      }
    } finally {
      if (!finished) deciding.current = false;
    }
  }

  const deciding = useRef(false);
  /** A Keep Show reply that lands after the sheet closed must not finish a later one. */
  const decisionAlive = useRef(true);
  useEffect(() => {
    decisionAlive.current = true;
    return () => {
      decisionAlive.current = false;
    };
  }, []);
  const [keepingShow, setKeepingShow] = useState(false);
  const [keepShowError, setKeepShowError] = useState<string | null>(null);

  const updateShowFromDetails = async () => {
    if (!showDecision || !onUpdateShow || deciding.current) return;
    deciding.current = true;
    try {
      if (!(await detailsSettled())) return;
      if (!decisionAlive.current) return;
      onUpdateShow({
        showId: showDecision.showId,
        bucket: showDecision.bucket,
        linkedPlacementId: showDecision.linkedPlacementId,
      });
    } finally {
      deciding.current = false;
    }
  };

  const keepShowFromDetails = async () => {
    if (!showDecision || deciding.current) return;
    deciding.current = true;
    setKeepShowError(null);
    try {
      if (!(await detailsSettled())) return;
      if (!decisionAlive.current) return;
      setKeepingShow(true);
      const result = await keepShow(showDecision.linkedPlacementId);
      if (!decisionAlive.current) return;
      setKeepingShow(false);
      // No optimistic "kept": the sheet leaves only once the server has recorded it.
      if (result.outcome === 'kept') finish();
      else setKeepShowError(result.message);
    } finally {
      deciding.current = false;
    }
  };

  /**
   * **Nothing is drawn while a save is succeeding** (founder, 2026-08-29).
   *
   * There was a "Saving…" line here, and then a reserved blank slot holding its
   * height so the rows below did not jump when it mounted. The founder's device
   * pass says the reservation solved the jump and left the real problem: the label
   * still appeared and disappeared several times per sentence — the autosave lane
   * fires on a 1.2s trailing debounce with a 4s cap, so an ordinary paragraph arms
   * it repeatedly — and a status that flickers while somebody is typing is noise
   * whether or not it moves the page.
   *
   * So the successful path says nothing at all. **The autosave itself is
   * untouched**: same debounce, same max-wait, same flush on blur, on collapse, on
   * close, on background and on unmount. (The depth counter behind `saving` that this
   * once mentioned is gone since Option A: `choose` now waits for the write lanes
   * rather than refusing while they run.) What has gone is one `Text` and the empty
   * box that reserved room for it.
   *
   * **A failure is still drawn, and it is the only thing this slot can now say.**
   * Hiding an unresolved save would be the one change this must not make: the
   * message names what could not be written and what to do about it, and it is
   * mounted by a real event rather than by a keystroke, so the movement it causes
   * is information. There is no reserved height any more precisely because nothing
   * transient competes for it.
   */
  /** The note's spoiler claim, from the claims under the note or the share row (P17). */
  const onNoteSpoilers = (next: boolean) => {
    setSpoilersEdit(next);
    // Held with the draft, and written with it by Share (`seedNote`).
    if (holdingSeed.current) return;
    void saveDetails({ spoilers: next });
  };
  /** The reader's explicit Share tap: the claims chip, or the new layout's share row. */
  const onNoteVisibility = (next: NoteVisibility) => {
    if (holdingSeed.current) {
      // The held draft opens private, so the one tap it can take is Share,
      // and that tap is its commit. An emptied draft is not shared: it would
      // be `save_note` clearing the title's note behind a button that says
      // it publishes one.
      if (next !== 'public') return;
      if (!note.trim()) {
        setProblem('Write something to share as a review.');
        return;
      }
      holdingSeed.current = false;
      setHolding(false);
    }
    setVisibilityEdit(next);
    // The reader's explicit act, and the only thing that moves the remembered
    // choice. It decides how the next *new* note opens; this note's own
    // visibility is the value just chosen, and stored notes open on theirs.
    void rememberShareChoice(profile.id, next);
    void saveDetails({ visibility: next });
  };

  const peopleRow = (<>
          <SheetRow
            divided={HONEY}
            icon="people-outline"
            // P17: "Watched with" on the page; the spoken name keeps the whole phrase.
            label={HONEY ? 'Watched with' : 'Who I watched with'}
            accessibilityLabel="Who I watched with"
            value={loaded ? companionValue : undefined}
            expanded={expanded === 'who'}
            onPress={
              loaded
                ? () => {
                    setDateAutoOpen(false);
                    setExpanded(expanded === 'who' ? null : 'who');
                  }
                : undefined
            }
            disabledReason={GATE_REASON[fieldState]}
          />
          {loaded && expanded === 'who' ? (
            <View style={styles.expanded}>
              <CompanionPicker
                people={taggable}
                selected={chosen}
                onToggle={toggleCompanion}
                max={MAX_COMPANIONS}
                loading={people.isPending}
              />
            </View>
          ) : null}

  </>);

  const status = problem ? (
    <View testID="log-status-slot">
      <Text variant="footnote" tone="action" style={styles.status}>
        {problem}
      </Text>
    </View>
  ) : null;

  return (
    // P17 (owner review): a full page in the new layout, the same frame as Log another
    // watch; the head's back chevron and Android Back close it, nothing else does.
    <Sheet visible onClose={close} label={`Log ${heading}`} fullPage={HONEY} immersiveArtwork={HONEY}>
      <ScrollView
        testID="log-sheet-scroll" style={HONEY ? {flex:1} : undefined}
        contentContainerStyle={[styles.content, !postRank && styles.contentBucketFoot, HONEY && {flexGrow:1,paddingBottom:postRank?8:10}]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        {HONEY ? (<>
          <LogPageHead
            backdropUri={title.backdropUri}
            posterUri={title.posterUri}
            posterTitle={title.title}
            heading={heading}
            meta={[title.year, kindLabel].filter(Boolean).join(' · ')}
            label={postRank ? 'Ranked' : `Rank ${kindNoun}`}
            onClose={close}
          />
          {postRank && <PlacementHeader result={postRank}/>}
          </>
        ) : (
          <View style={styles.header}>
            <Poster uri={title.posterUri} title={title.title} size="xs" />
            <View style={styles.headerText}>
              <Text variant="headline" numberOfLines={2}>
                {heading}
              </Text>
              <Text variant="footnote" tone="tertiary">
                {[title.year, category].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={close}
              hitSlop={theme.space[3]}
            >
              <Text variant="callout" tone="secondary">
                Close
              </Text>
            </Pressable>
          </View>
        )}

        {postRank && !HONEY ? (
          /**
           * **The question, answered.**
           *
           * The reader has just come out of the comparisons, so re-asking "How was it?"
           * with a bucket already selected would be the sheet pretending the last minute
           * did not happen — and worse, offering a control whose next tap discards the
           * position they just earned. The bucket chooser is what `Change your rating`
           * is for, and it is one row away in the Ranked menu.
           *
           * The score is restated compactly rather than animated again: the reveal has
           * already had its moment, and this is a receipt at the top of a form. It is the
           * same `ScoreBadge` that appears in every list and on every title page, so the
           * number the reader meets a second later is visibly the same number.
           */
          <View style={styles.ranked} accessibilityRole="summary">
            <ScoreBadge score={postRank.score} bucket={storedBucket} size="md" />
            <View style={styles.rankedText}>
              <Text variant="headline">Ranked</Text>
              <Text variant="footnote" tone="secondary">
                {`#${postRank.position} in ${CATEGORY_NAME[asRankingCategory(postRank.category)]}`}
              </Text>
            </View>
          </View>
        ) : null}

        {/* There was a "Rank <title> again? / [Re-rank] [Cancel]" card here. It is gone on
            the founder's contract (2026-09-21): a band tap on a ranked title goes straight
            into the comparisons, and cancelling *those* is what leaves the ranking alone.
            See `choose`. */}

        {postRank ? status : null}

        <View style={styles.rows}>
          {/* One line for all three rows, because they share one read and would
              otherwise repeat the same sentence three times. Bucket selection and
              ranking are deliberately *not* gated on this: they go through
              `set_bucket`, which needs none of what failed here. */}
          {fieldState === 'unavailable' ? (
            <View style={styles.unavailable}>
              <Text variant="footnote" tone="secondary" style={styles.unavailableText}>
                {diagnose(logState.error) ??
                  'Your writing, companions and the watch date are unavailable.'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading what you wrote and your watch date"
                onPress={() => void logState.refetch()}
                hitSlop={theme.space[2]}
              >
                <Text variant="callout" tone="action">
                  Try again
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* A "Photos — Coming soon" row used to sit here. It was the last dead
              control in the app: permanently disabled, in the middle of the primary
              logging flow, for a feature nothing in the schema, the API or the PRD
              plans for V1. A row that can never be tapped is worse than no row —
              it is an invitation with nothing behind it, and it had been read as a
              promise for long enough. */}

          {!HONEY && peopleRow}
          {/* Gated like the other two rows, and for a reason of its own: `log_watched`
              assigns the watch date rather than coalescing it, so a date picked
              against the default would overwrite a real one already recorded. */}
          {/**
           * ---------------------------------------------------------------------------
           * **`Watched N times ›` REPLACES THE DATE ROW FROM THE SECOND VIEWING** (§J.2)
           *
           * A single date control cannot honestly represent six viewings, and the server
           * says so too: `set_watch_date` refuses `multiple_watches` rather than
           * silently editing "the latest one". So the row stops pretending and becomes
           * the route to the screen that can.
           *
           * **Never `Watched 1 time`.** One viewing keeps the row it always had — the
           * date, or *Earlier*. The plural count appears from the second watch onward,
           * which is also the first moment it says anything the date alone did not.
           */}
          {multipleWatches ? (
            inWatchHistory || (HONEY && postRank) ? null : (
              <SheetRow
                divided={HONEY}
                icon="repeat-outline"
                label={watchLabel ?? 'Watch history'}
                onPress={() => {
                  // The sheet closes BEFORE the push, which is the iOS two-modal rule this
                  // codebase has paid for: navigating out from under a presented sheet
                  // leaves a screen that is mounted, visible and dead to touch.
                  close();
                  router.push(`/title/${title.id}/history` as never);
                }}
              />
            )
          ) : (
            <SheetRow
                divided={HONEY}
              icon="calendar-outline"
              label="Watch date"
              // "Earlier", the same word as the choice that produces it (T0b): seen, at a
              // time nobody recorded. It was "Not recorded", which read as the sheet having
              // failed at something rather than as an answer the reader gave.
              value={
                loaded
                  ? datelessOnPurpose
                    ? 'Earlier'
                    : formatWatchDate(effectiveDate)
                  : undefined
              }
              expanded={dateOpen}
              onPress={
                loaded
                  ? () => {
                      setDateAutoOpen(false);
                      setExpanded(dateOpen ? null : 'date');
                    }
                  : undefined
              }
              disabledReason={GATE_REASON[fieldState]}
            />
          )}
          {/**
           * Open by itself when a carried *Earlier* is in force (R4), so the choice the
           * sheet made on the reader's behalf is on screen with *Today* one tap away —
           * never a default hidden inside a collapsed row.
           */}
          {loaded && dateOpen ? (
            <View style={styles.expanded}>
              <WatchDatePicker
                value={datelessOnPurpose ? null : effectiveDate}
                // The grid still has to open on *some* month, and today is the only
                // sensible one for a title with no date to anchor it.
                anchor={effectiveDate}
                onChange={(iso, source) => {
                  setExpanded('date');
                  setDateCleared(false);
                  setDateEdit(iso);
                  // An explicit Today while logging a new title switches the sitting
                  // back (R4). A specific date — Yesterday, or one from the calendar —
                  // does not move the mode either way: it is a fact about this title
                  // and says nothing about when the next one was watched.
                  if (source === 'today' && (!state.exists || createdRow.current)) {
                    rememberWhen(profile.id, 'today');
                  }
                  void saveDetails({ date: iso });
                }}
                onClear={() => {
                  setExpanded('date');
                  void clearDate();
                }}
              />
            </View>
          ) : null}

          {HONEY && peopleRow}

          {/* Inert until the read lands, rather than absent: the rows are the
              sheet's shape, and having them appear a beat after the buckets would
              make the sheet resize under the thumb that just tapped one. What is
              withheld is the ability to act on a baseline that is not there yet. */}
          {(HONEY || memory || state.memory) && !seeded ? <>
            {notesReady ? <WatchWriting key="loaded" memory={memory} initialTarget={openWriting} disabledReason={committingRating||writingBusy?"Saving":undefined} note={note} visibility={visibility} spoilers={spoilers}
              start={expanded==='notes'} context={multipleWatches?'This watch':'First watch'}
              hint={draftWriting.current?.note.trim()?'Draft · Saved when you choose a rating.':undefined}
              onSave={draft=>{
                setMemoryEdit(draft.memory ?? '');
                setNoteEdit(draft.note);setVisibilityEdit(draft.visibility);setSpoilersEdit(draft.spoilers);
                setExpanded(null);
                void rememberShareChoice(profile.id,draft.visibility);
                if (draftWriting.current || (!existedBefore && !postRank && !state.ranked && !openWriting && !!onRank)) draftWriting.current=draft;
                else {
                  dirtyNote.current=false;
                  setWritingBusy(true);
                  const pending=saveDetails(draft);
                  savingWriting.current=pending;
                  void pending.finally(()=>{
                    if(savingWriting.current===pending){
                      savingWriting.current=null;
                      setWritingBusy(false);
                    }
                  });
                }
              }}/> : <WatchWriting note="" visibility="private" spoilers={false} disabledReason={GATE_REASON[fieldState]??'Loading'} onSave={()=>{}}/>}

          </> : <>
          <SheetRow
                divided={HONEY}
            // The shared Edit glyph: the note is the reader's own words (FU1113-B).
            icon={EDIT_ICON_NAME}
            label="Note"
            value={noteValue}
            expanded={expanded === 'notes'}
            onPress={notesReady ? toggleNotes : undefined}
            disabledReason={loaded && !notesReady ? 'Loading' : GATE_REASON[fieldState]}
          />
          {notesReady && expanded === 'notes' ? (
            <View style={[styles.expanded, styles.noteBox]}>
              <NoteInput
                value={note}
                label="Note"
                autoFocus={focusOnOpen}
                onChangeText={(next) => {
                  setNoteEdit(next);
                  // A held seed is edited, not saved: Share is its commit (`seedNote`).
                  if (holdingSeed.current) return;
                  // Typing is what saves — see the autosave block. The dirty flag
                  // and the timer are refs, so this costs no render beyond the
                  // overlay's own. (Disabled rule: an event handler, not render;
                  // flagged transitively via the unmount effect.)
                  // eslint-disable-next-line react-hooks/immutability
                  dirtyNote.current = true;
                  scheduleAutosave();
                }}
                onBlur={flushNote}
              />
              {HONEY ? null : (
                <NoteClaims
                  visibility={visibility}
                  spoilers={spoilers}
                  onSpoilers={onNoteSpoilers}
                  onVisibility={onNoteVisibility}
                />
              )}
              {holding ? (
                // Said once, under the chip that commits it: the composer's usual promise
                // is that typing saves, and for this draft it does not.
                <Text variant="caption" tone="tertiary" testID="log-note-seed-hint">
                  From this watch’s note. Tap Review to publish.
                </Text>
              ) : null}
            </View>
          ) : null}
          {HONEY ? (
            <NoteShareRow
              logOnly={!holding && visibility==='private' && expanded!=='notes' && !note.trim()}
              canLogOnly={!note.trim()}
              onLogOnly={()=>{if(visibility==='public')onNoteVisibility('private');setExpanded(null);}}
              preparingReview={holding}
              visibility={visibility}
              spoilers={spoilers}
              onSpoilers={onNoteSpoilers}
              onVisibility={next=>{setExpanded('notes');onNoteVisibility(next);}}
              disabledReason={
                notesReady ? undefined : loaded ? 'Loading' : GATE_REASON[fieldState]
              }
            />
          ) : null}
          </>}
        </View>

        {/**
         * **The end of the flow, said out loud.**
         *
         * Only in the post-rank state, and it is the whole reason that state is not a
         * dead end: everything above it is optional, and without a control that says so
         * a form of Add rows reads as things you have to do. Done commits nothing —
         * every row above writes on its own, and the flush it carries is only the
         * autosave's leave-the-field contract applied to leaving the sheet, so text
         * typed a moment ago is not waiting out a debounce when the sheet unmounts.
         *
         * The ordinary sheet does not get one. It has a Close in its header and a
         * backdrop, and a title that has not been ranked yet has no moment this would
         * be the end of.
         */}
        {postRank && showDecision ? (
          /**
           * **Update Show Ranking or Keep Show Ranking, in place of Done** (WS-TVC, founder
           * spec t168u §3B; labels FU1113-D): the filled primary across the form, the quiet
           * grey Keep centred under it on its own, across the full width. No score in either
           * label. The header's Close and Back still leave, recording no decision.
           */
          <View style={styles.done} testID="log-show-decision">
            <Button
              label={UPDATE_SHOW_RANKING}
              onPress={() => void updateShowFromDetails()}
              disabled={keepingShow}
              disabledReason={keepingShow ? 'Keeping your show score' : undefined}
              accessibilityHint="Saves your details, then re-ranks the show"
              testID="log-update-show"
            />
            <View style={styles.keepShow} testID="log-keep-row">
              <Button
                label={keepingShow ? 'Keeping…' : KEEP_SHOW_RANKING}
                kind="tertiary"
                tone="secondary"
                size="sm"
                hitSlop={KEEP_SLOP}
                onPress={() => void keepShowFromDetails()}
                disabled={keepingShow}
                disabledReason={keepingShow ? 'Keeping your show score' : undefined}
                accessibilityHint="Saves your details and keeps your show's ranking as it is"
                testID="log-keep-show"
              />
              {keepShowError ? (
                <Text
                  variant="footnote"
                  tone="action"
                  style={styles.status}
                  accessibilityRole="alert"
                  testID="log-keep-error"
                >
                  {keepShowError}
                </Text>
              ) : null}
            </View>
          </View>
        ) : postRank ? HONEY ? status : (
          <View style={styles.done}>
            <Button label="Done" onPress={finishDetails} />
          </View>
        ) : (
          <>
            {status}
            {/**
             * **The three buckets come last** (founder, Option A, 2026-11-04).
             *
             * The optional details sit above them so the screen reads top to bottom:
             * with whom, when, what you thought, then how it was. The tap that starts
             * the comparisons is the last thing on it, and it still goes straight into
             * them: no Done, no extra step, nothing required.
             *
             * "How was it?" is no longer drawn: three labelled choices at the foot of a
             * log are the question. It is still what a screen reader hears for the
             * group, because a radiogroup with no name is three answers to nothing.
             *
             * The row itself is `BucketChoices`, which is also what the onboarding
             * sheet shows, so the two surfaces cannot drift apart in layout.
             */}
            <View style={styles.buckets}>
              {HONEY ? (
                // The question, said as the owner's layout says it (BI3). The group keeps its
                // own spoken name below, so a screen reader hears it once, on the choices.
                <Text
                  variant="title2"
                  heading="section"
                  style={styles.ask}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  testID="log-how-was-it"
                >
                  How was it?
                </Text>
              ) : null}
              <BucketChoices
                selected={bucket}
                onSelect={(option) => void choose(option)}
                accessibilityLabel="How was it?"
                testID="bucket-choices"
              />
            </View>
          </>
        )}
      </ScrollView>
      {HONEY && postRank && !showDecision && <View style={styles.done}><Button label="Done" onPress={finishDetails}/></View>}
    </Sheet>
  );
}

/** Re-exported: the log pages' head moved to `LogPageHead`, its importers did not. */
export { fadeInto } from './LogPageHead';

/**
 * Separate so the sheet's own layout stays readable, and because the note is the one
 * control here that is a text field rather than a row.
 */

/** Re-exported: the field moved to `NoteComposer`, its importers did not. */
export { NoteInput };

/** `Button sm` is drawn at the compact action height; this returns it to 44pt. */
const KEEP_SLOP = {
  top: (theme.layout.minTapTarget - theme.layout.control.compactAction.visibleHeight) / 2,
  bottom: (theme.layout.minTapTarget - theme.layout.control.compactAction.visibleHeight) / 2,
} as const;

const useStyles = createThemedStyles((theme) => ({
  content: { paddingBottom: theme.space[4], gap: theme.space[4] },
  /**
   * **The sheet ends just under the bucket labels** (UI cohesion pass, 2026-11-06). The
   * sheet already adds the navigation inset and 16pt of its own below everything, so
   * the content's own 16pt on top of that was a second margin under the last row. 4pt
   * is left, which keeps the chips' 8pt slop inside the scroll view.
   */
  contentBucketFoot: { paddingBottom: theme.space[1] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
  },
  headerText: { flex: 1, gap: 2 },
  /**
   * The buckets as the sheet's foot (post-QA sprint 2, 2026-11-05): a hairline on the
   * gutters closes the optional details above, and the three answers sit 12pt under it,
   * so the decision reads as its own group rather than a fourth row of the form.
   */
  buckets: HONEY
    ? // BI3: the rows above already end on their own rules, so the question opens the foot.
      { marginHorizontal: theme.layout.gutter, paddingTop: theme.space[2], gap: theme.space[3] }
    : {
        marginHorizontal: theme.layout.gutter,
        paddingTop: theme.space[3],
        borderTopWidth: StyleSheet.hairlineWidth * 2,
        borderTopColor: theme.border.hairline,
      },
  ask: { color: theme.text.primary },
  /**
   * The post-rank receipt: badge left, two lines beside it.
   *
   * A row rather than the reveal's centred stack, and that is the density decision. The
   * reveal is a moment and gets the whole width; this is the header of a form and has
   * three more rows and a Done underneath it, so it takes one line's worth of height.
   */
  ranked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
  },
  rankedText: { flex: 1, gap: 2 },
  done: { paddingHorizontal: theme.layout.gutter, paddingTop: theme.space[3] },
  // Keep Show: quiet, centred across the whole form, under Update Show (WS-TVC).
  keepShow: { alignItems: 'center', paddingTop: theme.space[2], gap: theme.space[1] },
  status: { paddingHorizontal: theme.layout.gutter, textAlign: 'center' },
  unavailable: {
    paddingHorizontal: theme.layout.gutter,
    paddingBottom: theme.space[2],
    gap: theme.space[1],
  },
  unavailableText: {},
  rows: HONEY
    ? {}
    : {
        borderTopWidth: StyleSheet.hairlineWidth * 2,
        borderTopColor: theme.border.hairline,
        paddingTop: theme.space[2],
      },
  expanded: { paddingBottom: theme.space[2] },
  noteBox: { paddingHorizontal: theme.layout.gutter, gap: theme.space[2] },
}));
