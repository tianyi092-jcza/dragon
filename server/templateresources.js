// Offline projections of the pinned source. Neither resource contains a playable chapter or people library.
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import mapSeed from './pinned/system-base-map.gz.b64.txt';
import blankSeed from './pinned/blank-game.gz.b64.txt';
import { addBlankChapter, renameChapter } from '../web/src/content/authoring/gamesource.js';

function unpack(encoded, expected) {
  const bytes = gunzipSync(Buffer.from(encoded, 'base64'));
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('Invalid system template resource');
  return JSON.parse(bytes.toString('utf8'));
}
export const loadInitialTemplate = () => unpack(mapSeed, '09b5d5fa5adea530ded12d1b71690c42d040600a86896b70fc9b54581b17021d');
const blankDigest = 'f956050cf58bc1729b6c4949ae18f2758dca059a45fbea7a66587fd5dee02d29';
export const loadBlankBaseline = Object.freeze({
  registryId: 'approved-builtin-28805f-entities7e7-1',
  registryRoot: 'c9b26619ab239ca7f6797f2accf43cab4a7195586e403658ba957e4f07621ba5',
  load({gameId, ownerId}) {
    const game = unpack(blankSeed, blankDigest);
    Object.assign(game, {gameId, localModel: {ownerId, draftRevision: '1'}});
    game.metadata.name = '新遊戲';
    renameChapter(game, addBlankChapter(game), '第一章');
    return {game, provenance: game.sourceRef};
  },
});
