// Read-only full traversal. The caller owns byte/MIME verification and I/O budgets.
import {validateRuntimeRoot} from '../reader/chapter-runtime.js';
import {parseJSON, requireValue, sameIdentity, validateIndex, validateRuntimeReference} from '../reader/runtimecontract.js';

export async function* runtimeInventory(reference, read, {selection, gameId, chapterRoots, strict}) {
  const decode = async (ref, child = false) => {
    const bytes = await read(ref), node = parseJSON(bytes);
    if (strict) {
      const keys = ['version','gameId','releaseId','ordinal','revision','sourceDigest','chapters',node.version === 2 && !child ? 'indexes' : 'resources'];
      if (Object.hasOwn(node,'chapterIndex')) keys.push('chapterIndex');
      requireValue(Buffer.from(JSON.stringify(node)).equals(bytes) && keys.length === Object.keys(node).length && keys.every(k=>Object.hasOwn(node,k)));
    }
    return node;
  };
  const root = await decode(reference);
  requireValue(root.gameId === gameId && (root.version === 1 || chapterRoots));
  validateRuntimeReference(root,reference);
  validateRuntimeRoot(root,selection ?? root,selection?.chapters);
  yield {index:root, ref:reference, parent:null};
  if (root.version === 2) for (const [i,ref] of root.indexes.entries()) {
    const child = await decode(ref,true);
    requireValue(sameIdentity(child,root));
    validateIndex(child, root.chapters[i]);
    if (root.chapterIndex) requireValue(JSON.stringify(root.chapterIndex[i]) === JSON.stringify(child.chapterIndex?.[0]));
    yield {index:child, ref, parent:reference.key};
  }
}
