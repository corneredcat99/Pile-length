/* Confirmation dialog in the app's own style. PLAsk.ask(...) gives true when the user agrees, false on Cancel, Esc or a click outside. */
(function () {
  'use strict';
  // title: the question. text: one paragraph or several. list: optional lines. ok: the action, as a verb. danger: the action loses data.
  function ask({ title, text, list, ok, danger }) {
    return new Promise(resolve => {
      const el = (t, c, s) => { const e = document.createElement(t); if (c) e.className = c; if (s !== undefined) e.textContent = s; return e; };
      const box = el('dialog', 'ask'), head = el('h2', '', title), body = el('div'), foot = el('div', 'ask-buttons'), no = el('button', '', 'Cancel'), yes = el('button', danger ? 'danger' : 'primary', ok);
      head.id = 'ask-title'; body.id = 'ask-text'; box.setAttribute('aria-labelledby', head.id); box.setAttribute('aria-describedby', body.id); if (danger) box.setAttribute('role', 'alertdialog');
      [].concat(text || []).filter(Boolean).forEach(t => body.append(el('p', '', t)));
      if (list && list.length) { const u = el('ul'); list.forEach(t => u.append(el('li', '', t))); body.append(u); }
      no.type = yes.type = 'button'; foot.append(no, yes); box.append(head, body, foot);
      let over = false; const end = v => { if (over) return; over = true; if (box.open) box.close(); box.remove(); resolve(v); };
      no.addEventListener('click', () => end(false)); yes.addEventListener('click', () => end(true)); box.addEventListener('close', () => end(false));
      // A click outside cancels, but only when it also started outside, so selecting text cannot close the dialog.
      let outside = false; const out = e => { const r = box.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
      box.addEventListener('pointerdown', e => { outside = e.target === box && out(e); }); box.addEventListener('click', e => { if (outside && e.target === box && out(e)) end(false); });
      document.body.append(box); box.showModal(); (danger ? no : yes).focus();
    });
  }
  window.PLAsk = { ask };
})();
