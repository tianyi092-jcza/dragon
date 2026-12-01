import { formatGenericTalkEvent, formatTalkTokens, personalityTalkIndex } from '../game/talk.js';

// A displayed notice is still active until its rule callback has returned.
// Budget and incoming diplomacy own their multi-step presentation; those
// workflows call complete only when the final result has been handled.
export class StrategicMessageQueue {
  pending = [];
  active = false;

  constructor(app, ui) {
    this.app = app;
    this.ui = ui;
  }

  reset() {
    this.pending.length = 0;
    this.active = false;
  }

  enqueue(...messages) {
    this.pending.push(...messages);
    void this.drain();
  }

  enqueueTalk(message) {
    if (!Number.isInteger(message?.talkIndex)) return;
    const first = { type: 'talk-message', ...message };
    const index = personalityTalkIndex(message.personalitySelector, message.gen);
    delete first.personalitySelector;
    delete first.onComplete;
    const sequence = [first];
    if (index != null) sequence.push({
      type: 'talk-message', gen: message.gen, talkIndex: index,
      targetName: message.targetName, advisorName: message.advisorName,
      generalName: message.generalName ?? message.gen?.name?.trim?.() ?? '',
      extraStr: message.extraStr, cityName: message.cityName,
      kind: `${message.kind ?? 'talk'}-personality`,
    });
    // onClose belongs to the first notice, onComplete to the whole sequence.
    if (typeof message.onComplete === 'function') {
      const last = sequence.at(-1);
      const onClose = last.onClose;
      last.onClose = () => { onClose?.(); message.onComplete(); };
    }
    this.enqueue(...sequence);
  }

  complete(refresh) {
    this.active = false;
    this.ui.syncHold();
    refresh?.();
    this.app.view.draw();
    void this.drain();
  }

  async drain() {
    if (!this.pending.length || this.active || !this.ui.canPresent()) return;
    const generation = this.ui.generation();
    const message = this.pending.shift();
    this.active = true;
    this.ui.syncHold();
    if (message.type === 'incoming-diplomacy') {
      await this.ui.incoming({ ...message, type: message.audienceType, generation });
      return;
    }
    if (message.type === 'domestic-budget' || message.type === 'envoy-budget') {
      await this.ui.budget(message, generation);
      return;
    }
    if (message.type === 'talk-message') {
      message.lines = message.generic
        ? await formatGenericTalkEvent(message.talkIndex, message.arg0, this.app.scenario)
        : await formatTalkTokens(message.talkIndex, message.targetName ?? '', message.advisorName ?? '',
            message.generalName ?? message.gen?.name?.trim?.() ?? '', message.extraStr ?? '', message.cityName ?? '');
      message.text = message.lines.flat().map(token => typeof token === 'string' ? token : token?.text ?? '').join('');
      if (generation !== this.ui.generation()) return;
    }
    let finished = false;
    await this.ui.notice(message, generation, () => {
      if (finished) return;
      finished = true;
      try { message.onClose?.(); }
      finally { this.complete(); }
    });
  }
}
