// A stand-in for Chrome's Prompt API, for Node and for the panel. It has the same methods, limits
// and errors, but it does not understand anything: it answers by the simple rules below. So the
// tests show that the code around the model works, not how well the real model judges.
(function (root) {
  const tokens = s => Math.ceil(String(s).length / 4);
  const fail = (name, msg) => Object.assign(new Error(msg), { name });

  function makeModel(o = {}) {
    const M = { state: 'available', window: 4000, delay: 0, rules: [], asked: [], created: [], live: 0, options: [], answer: null, error: null, steps: [0.2, 0.7, 1], ...o };
    // What the text between the two marker lines says, by the rules.
    const reply = q => {
      const tickers = [...q.split('\n\n')[0].matchAll(/^- ([A-Z.]+): (.*)$/gm)].map(m => ({ t: m[1], name: m[2] }));
      const mark = /={5}[0-9a-f]+={5}/.exec(q)[0], text = q.split(mark)[1], weigh = /notes made while reading/.test(q);
      return JSON.stringify(Object.fromEntries(tickers.map(({ t, name }) => {
        if (weigh) {
          const v = [...text.matchAll(new RegExp(`^- ${t.replace('.', '\\.')}: (good|bad|mixed)`, 'gm'))].map(m => m[1]), set = new Set(v);
          return [t, { why: `Weighed ${v.length} parts that said something.`, verdict: !v.length ? 'unclear' : set.size > 1 ? 'mixed' : v[0] }];
        }
        const r = M.rules.find(x => (!x.t || x.t === t) && x.re.test(text));
        return [t, r ? { why: r.why || `${name} is in the text.`, verdict: r.v } : { why: 'The text does not say.', verdict: 'unclear' }];
      })));
    };
    class Session extends EventTarget {
      constructor(used, signal) { super(); this.contextWindow = M.window; this.contextUsage = used; this.dead = false; M.live++; if (signal) signal.addEventListener('abort', () => this.destroy()); }
      async measureContextUsage(text) { if (this.dead) throw fail('InvalidStateError', 'The model execution session has been destroyed.'); return tokens(text); }
      async clone({ signal } = {}) { if (this.dead || M.state !== 'available') throw fail('InvalidStateError', 'The session cannot be cloned.'); return new Session(this.contextUsage, signal); }
      async prompt(text, opts = {}) {
        if (this.dead) throw fail('InvalidStateError', 'The model execution session has been destroyed.');
        M.asked.push({ text, opts });
        if (M.delay) await new Promise((ok, no) => { setTimeout(ok, M.delay); if (opts.signal) opts.signal.addEventListener('abort', () => no(opts.signal.reason)); });
        if (M.state !== 'available') { this.destroy(); throw fail('InvalidStateError', 'The model execution session has been destroyed.'); }
        const e = typeof M.error === 'function' ? M.error(text, M.asked.length) : M.error;
        if (e) throw fail('OperationError', e);
        if (this.contextUsage + tokens(text) > this.contextWindow) throw fail('QuotaExceededError', 'The input is too large.');
        return M.answer ? M.answer(text) : reply(text);
      }
      destroy() { if (!this.dead) { this.dead = true; M.live--; } }
    }
    M.LanguageModel = {
      availability: async opts => { M.options.push(opts); return M.state; },
      create: async opts => {
        M.created.push(opts);
        if (M.state === 'unavailable') throw fail('NotSupportedError', 'The device is not eligible for running on-device model.');
        if (M.state === 'downloadable') {
          if (root.navigator && root.navigator.userActivation && !root.navigator.userActivation.isActive) throw fail('NotAllowedError', 'Requires a user gesture when availability is "downloading" or "downloadable".');
          const m = new EventTarget(); if (opts.monitor) opts.monitor(m);
          for (const loaded of M.steps) { await new Promise(r => setTimeout(r, M.stepMs || 5)); if (opts.signal && opts.signal.aborted) throw opts.signal.reason; m.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded })); }
          M.state = 'available';
        }
        return new Session(tokens(opts.initialPrompts[0].content), opts.signal);
      },
    };
    return M;
  }

  root.makeModel = makeModel;
  if (typeof module !== 'undefined' && module.exports) module.exports = { makeModel };
})(globalThis);
