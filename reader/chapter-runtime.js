// Reader-only transport. Production issuance remains gated on inventory and deletion.
import {isChapterId, parseJSON, requireValue, sameIdentity, validateIndex, validateRuntimeReference, validateChapterCatalog} from './runtimecontract.js';

export async function readRuntimeRoot(identity, reference, readChecked, chapters) {
  validateRuntimeReference(identity, reference);
  return validateRuntimeRoot(parseJSON(await readChecked(reference)), identity, chapters);
}
export function validateRuntimeRoot(root, identity, chapters) {
  requireValue(sameIdentity(root, identity));
  if (chapters) requireValue(JSON.stringify(root.chapters) === JSON.stringify(chapters));
  if (root.version === 1) return validateIndex(root);
  requireValue(root.version === 2 && Array.isArray(root.chapters) && root.chapters.length > 0 &&
    new Set(root.chapters).size === root.chapters.length && Array.isArray(root.indexes) && root.indexes.length === root.chapters.length);
  root.chapters.forEach((id, i) => {
    requireValue(isChapterId(id, identity.gameId));
    validateRuntimeReference(identity, root.indexes[i]);
  });
  validateChapterCatalog(root);
  return root;
}
export async function chapterIndexFromRoot(root, chapterId, readChecked) {
  const position = root.chapters.indexOf(chapterId);
  requireValue(position >= 0);
  if (root.version === 1) return root;
  const child = parseJSON(await readChecked(root.indexes[position]));
  requireValue(sameIdentity(child, root));
  return validateIndex(child, chapterId);
}
export async function selectChapterRuntime(identity, reference, chapterId, readChecked) {
  return chapterIndexFromRoot(await readRuntimeRoot(identity, reference, readChecked), chapterId, readChecked);
}
