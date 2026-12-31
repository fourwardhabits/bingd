import { fontFile } from '@/test-utils/font-files';
import { theme } from '@/ui/tokens';

import {
  FOLLOWER_LABEL_EM,
  followerActionFitsInline,
  followerActionWidth,
} from './follower-action-layout';
import { followerActionFor, relationshipActionFor, type Notification } from './use-notifications';

/**
 * The follower row's control as data: what it says for each answer `follow_state_with`
 * can give, and where it sits for a window width and text scale. The screen suite
 * (`NotificationsInbox.test.tsx`) drives the same paths through the rendered inbox.
 */

const row = (overrides: Partial<Notification> = {}) =>
  ({
    id: 'n1',
    kind: 'follow',
    actorId: 'ada-id',
    actorUsername: 'ada',
    actorName: 'Ada',
    ...overrides,
  }) as Notification;

describe('followerActionFor', () => {
  it('states the reader’s outgoing edge once it has been answered', () => {
    expect(followerActionFor(row(), 'me', { following: null }, false)).toBe('follow');
    expect(followerActionFor(row(), 'me', { following: 'approved' }, false)).toBe('following');
    expect(followerActionFor(row(), 'me', { following: 'pending' }, false)).toBe('requested');
  });

  it('reads an absent entry as not yet asked, never as no edge', () => {
    expect(followerActionFor(row(), 'me', undefined, false)).toBe('checking');
    // No answer and a failed read: the row draws nothing; the inbox's one notice speaks.
    expect(followerActionFor(row(), 'me', undefined, true)).toBe('unloaded');
  });

  it('says a follow with an unknown outcome is unconfirmed, whatever an older read says', () => {
    for (const edge of [undefined, { following: null }, { following: 'approved' as const }]) {
      for (const failed of [false, true]) {
        expect(followerActionFor(row(), 'me', edge, failed, true)).toBe('unconfirmed');
      }
    }
    // A block still draws nothing, and so does every row that never draws a control.
    expect(followerActionFor(row(), 'me', { blocked: true }, false, true)).toBeNull();
    expect(followerActionFor(row({ actorId: 'me' }), 'me', undefined, false, true)).toBeNull();
    expect(
      followerActionFor(row({ kind: 'friendship' } as Partial<Notification>), 'me', undefined, false, true),
    ).toBeNull();
  });

  it('keeps a settled answer when a later read fails', () => {
    expect(followerActionFor(row(), 'me', { following: 'approved' }, true)).toBe('following');
  });

  it('draws nothing for a missing actor, a gone account, the reader, or a block', () => {
    expect(followerActionFor(row({ actorId: null }), 'me', { following: null }, false)).toBeNull();
    expect(
      followerActionFor(row({ actorUsername: null }), 'me', { following: null }, false),
    ).toBeNull();
    expect(followerActionFor(row({ actorId: 'me' }), 'me', { following: null }, false)).toBeNull();
    expect(
      followerActionFor(row(), 'me', { following: 'approved', blocked: true }, false),
    ).toBeNull();
  });

  it('answers only the follow row; every other kind keeps its own rule', () => {
    for (const kind of ['friendship', 'invite_welcome', 'invite_joined', 'follow_request']) {
      expect(
        followerActionFor(row({ kind } as Partial<Notification>), 'me', { following: null }, false),
      ).toBeNull();
    }
    // And the old offer no longer answers `follow`, so the two cannot both draw.
    expect(relationshipActionFor(row(), { following: null }, true)).toBeNull();
    expect(
      relationshipActionFor(row({ kind: 'friendship' } as Partial<Notification>), {}, true),
    ).toEqual({ label: 'Follow back', actionable: true });
  });
});

describe('where the follower control sits', () => {
  it('sits beside the sentence on ordinary and wide phones at the default size', () => {
    expect(followerActionFitsInline(360, 1)).toBe(true);
    expect(followerActionFitsInline(390, 1)).toBe(true);
    expect(followerActionFitsInline(430, 1)).toBe(true);
    expect(followerActionFitsInline(430, 1.3)).toBe(true);
  });

  it('moves under the sentence on the narrowest phone and at large text', () => {
    expect(followerActionFitsInline(320, 1)).toBe(false);
    expect(followerActionFitsInline(390, 1.5)).toBe(false);
    expect(followerActionFitsInline(430, 1.5)).toBe(false);
    for (const width of [320, 360, 390, 430]) expect(followerActionFitsInline(width, 2)).toBe(false);
  });

  /** Growing the text can only move the control down, never back up beside the text. */
  it('never returns beside the sentence as the text grows', () => {
    for (let width = 320; width <= 440; width += 10) {
      let wasInline = true;
      for (let scale = 1; scale <= 2.01; scale += 0.05) {
        const inline = followerActionFitsInline(width, scale);
        if (!wasInline) expect(inline).toBe(false);
        wasInline = inline;
      }
    }
  });

  /**
   * **Against the fonts themselves**, as `ActionPair.test.tsx` does it: every label the
   * control draws, in both layouts' faces, fits the fixed width at every scale.
   */
  it('is never narrower than either face draws its widest label', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs') as typeof import('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path') as typeof import('path');
    const ems = (family: string, label: string) => {
      const font = fs.readFileSync(path.join(process.cwd(), fontFile(family)));
      const u16 = (o: number) => font.readUInt16BE(o);
      const tables: Record<string, number> = {};
      for (let i = 0; i < u16(4); i++) {
        tables[font.toString('latin1', 12 + 16 * i, 16 + 16 * i)] = font.readUInt32BE(
          20 + 16 * i,
        );
      }
      const unitsPerEm = u16(tables.head! + 18);
      const metrics = u16(tables.hhea! + 34);
      const advance = (glyph: number) => u16(tables.hmtx! + 4 * Math.min(glyph, metrics - 1));
      const cmap = tables.cmap!;
      let format4 = -1;
      for (let i = 0; i < u16(cmap + 2) && format4 < 0; i++) {
        const sub = cmap + font.readUInt32BE(cmap + 8 + 8 * i);
        if (u16(sub) === 4) format4 = sub;
      }
      const segments = u16(format4 + 6) / 2;
      const glyphOf = (code: number) => {
        for (let k = 0; k < segments; k++) {
          const end = u16(format4 + 14 + 2 * k);
          if (code > end) continue;
          const start = u16(format4 + 16 + 2 * segments + 2 * k);
          if (code < start) return 0;
          const delta = font.readInt16BE(format4 + 16 + 4 * segments + 2 * k);
          const rangeAt = format4 + 16 + 6 * segments + 2 * k;
          const range = u16(rangeAt);
          if (range === 0) return (code + delta) & 0xffff;
          const glyph = u16(rangeAt + range + 2 * (code - start));
          return glyph ? (glyph + delta) & 0xffff : 0;
        }
        return 0;
      };
      return (
        [...label].reduce((sum, ch) => sum + advance(glyphOf(ch.charCodeAt(0))), 0) / unitsPerEm
      );
    };

    for (const family of ['Inter_500Medium', 'Figtree_500Medium']) {
      for (const label of ['Follow', 'Following', 'Requested', 'Retry']) {
        expect(ems(family, label)).toBeLessThanOrEqual(FOLLOWER_LABEL_EM);
        for (const scale of [1, 1.3, 1.5, 2]) {
          const drawn =
            ems(family, label) * theme.typography.callout.fontSize * scale + 2 * theme.space[4] + 4;
          expect(followerActionWidth(scale)).toBeGreaterThanOrEqual(drawn);
        }
      }
    }
  });
});
