import { clickSfx, warnSfx } from '../core/speaker.js';
import { playerFaction } from '../game/commands.js';
import { resolveStrategicNegotiation, settleFactionNegotiation } from '../game/ai.js';
import { formatTalkTokens } from '../game/talk.js';

// Player envoy return (compatibility events 6/7), not an incoming audience or
// the native event consumer. Each card owns exactly one continuation.
export async function showEnvoyReport(app, { kind, recipientFaction, targetFaction = null, envoyName }, { showCard, syncClock }) {
  const assistance = kind === 'assistance';
  const requesterFaction = playerFaction(app.scenario);
  const recipient = (recipientFaction?.monarch ?? '').trim();
  const target = (targetFaction?.monarch ?? '').trim();
  await showCard({
    lines: await formatTalkTokens(57, recipient, '', envoyName),
    autoClose: 3000,
    onClose: async () => {
      // TALK57 return: 3327→36C4 (truce) / 3388→3712 (assistance).
      const result = resolveStrategicNegotiation(app, recipientFaction, assistance, targetFaction);
      if (!result) return;
      const { outcome, goldRequired } = result;
      const paid = outcome === 1;
      const accepted = outcome === 0 || paid;
      const talk = (assistance ? 47 : 43) + (accepted ? (paid ? 1 : 0) : 2);
      if (accepted) clickSfx(); else warnSfx();
      const lines = await formatTalkTokens(talk, recipient, '', '', paid ? `支付${goldRequired}金` : '');
      await showCard({
        lines,
        autoClose: 3000,
        onClose: () => {
          // 3C3D result returns before payment and ceasefire / joint attack.
          if (accepted) settleFactionNegotiation(app, { recipientFaction, requesterFaction, targetFaction, outcome, goldRequired });
          syncClock();
          if (accepted) app.hud.buildLegend?.();
          if (paid) app.hud.refreshInfo?.();
          let message;
          if (assistance) {
            message = accepted
              ? `「${recipient}」同意協同進攻「${target}」！${paid ? `支付 ${goldRequired} 金。` : ''}`
              : `與「${recipient}」的請求協助談判破裂！`;
          } else {
            message = accepted
              ? `與「${recipient}」停戰成功！${paid ? `支付 ${goldRequired} 金。` : '雙方恢復和平。'}`
              : `與「${recipient}」停戰談判破裂！`;
          }
          app.hud.flashEvent(message);
          app.view.draw();
        },
      });
    },
  });
}
