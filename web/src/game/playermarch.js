import { scenarioRoadNode } from './scenarioroadnode.js';
import { setLegionDelegated } from './legionmode.js';
import { settleArrivedLegionCommand } from './ai.js';

export function assignPlayerMarch(sc, legion, targetCity, delegated) {
  // 7FA5..7FB7: own formation, even during contact. Re-evaluate contact
  // on the next road action; the menu itself does not reset +03.
  // Only confirming the replacement order supersedes the retreat target.
  legion._retreat = null;
  legion.target = targetCity;
  legion.targetCity = targetCity.idx;
  legion.targetNode = scenarioRoadNode(sc, targetCity.x, targetCity.y)?.id ?? null;
  // 7FDB writes +0B=1 without changing +1E/+03. 7FB4 immediately calls
  // 4325 (not through the slot gate), then 7FB7 sets bit1. 4548 resolves
  // the new target coordinates/node even when the legion has not arrived.
  legion.targetX = targetCity.x;
  legion.targetY = targetCity.y;
  legion.commandState = 0;
  delete legion._aiOrdered;
  setLegionDelegated(legion, delegated);
  legion.moveDelay = 1;
  settleArrivedLegionCommand(sc, legion);
  legion.status |= 0x02;
  return true;
}

export function sendPlayerLegionHomeToDisband(sc, legion, capital) {
  if (!assignPlayerMarch(sc, legion, capital, false)) return false;
  legion.commandState = 11;
  return true;
}
