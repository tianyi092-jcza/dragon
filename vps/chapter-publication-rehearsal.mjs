// Internal only. No approval, publication pointer, version allocation or live stager.
import {createHash} from 'node:crypto';
import {prepareSavedChapterCandidates} from '../server/chapterworldcandidate.js';
import {createChapterCandidateStager} from './runtime-stage.mjs';

export async function rehearseChapterPublication({store,packs,token,candidate,bucket}) {
  const {gameId,sourceDigest,draftRevision,ordinal,releaseId}=candidate;
  const report=store.inspectChapterPublication(token,gameId,sourceDigest);
  if(report.state!=='passed') return {report,runtime:null};
  const stager=createChapterCandidateStager(bucket);
  const {chapters,snapshots}=await prepareSavedChapterCandidates(store,packs,token,{gameId,sourceDigest,draftRevision},
    bytes=>createHash('sha256').update(bytes).digest('hex'));
  const {runtime}=await stager.stage({gameId,sourceDigest,draftRevision,ordinal,releaseId,chapters},snapshots,
    ()=>store.assertCopyDigest(token,gameId,sourceDigest));
  return {report,runtime}; // The isolated staging ticket does not leave this rehearsal.
}
