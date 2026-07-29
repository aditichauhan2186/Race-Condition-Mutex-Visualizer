(function(){
  const INITIAL = 100;
  const DELTA = 10;

  let shared = INITIAL;
  let lockEnabled = false;
  let lockHolder = null; // 'A' | 'B' | null
  let lockQueue = [];

  // which TAS pseudocode line each thread is "at" during acquire/release
  // null = not in acquire/release right now
  let tasLineA = null;
  let tasLineB = null;

  /*
   * TAS acquire() pseudocode lines we will render and highlight.
   * Index is used to track which line each thread is executing during acquire.
   *
   *  0: function acquire(lock):
   *  1:   while test_and_set(lock) == 1:
   *  2:     sleep()   ← thread goes here when blocked
   *  3:   // lock.flag is now 1, we own it
   *
   * release() pseudocode lines:
   *  4: function release(lock):
   *  5:   lock.flag = 0
   *  6:   wake_next(wait_queue)
   */
  const TAS_LINES = [
    { text: 'function acquire(lock):',       kind: 'acquire' },
    { text: '  while test_and_set(lock)==1:',kind: 'acquire' },
    { text: '    sleep()               ',    kind: 'acquire' },
    { text: '  // owns lock now        ',    kind: 'acquire' },
    { text: '',                              kind: 'sep'     },
    { text: 'function release(lock):',       kind: 'release' },
    { text: '  lock.flag = 0',              kind: 'release' },
    { text: '  wake_next(wait_queue)',       kind: 'release' },
  ];

  // TAS line indices
  const TAS = { WHILE: 1, SLEEP: 2, OWNS: 3, FLAG0: 6, WAKE: 7 };

  const steps = [
    { op: 'LOAD',  text: 'LOAD  balance     -> reg' },
    { op: 'ADD',   text: 'ADD   reg, 10' },
    { op: 'STORE', text: 'STORE reg         -> balance' },
  ];

  function makeThread(id){
    return { id, idx: 0, reg: null, done: false, blocked: false, holdsLock: false };
  }

  let A = makeThread('A');
  let B = makeThread('B');

  const els = {
    codeA:          document.getElementById('codeA'),
    codeB:          document.getElementById('codeB'),
    regA:           document.getElementById('regA'),
    regB:           document.getElementById('regB'),
    stateA:         document.getElementById('stateA'),
    stateB:         document.getElementById('stateB'),
    memBox:         document.getElementById('memBox'),
    memValue:       document.getElementById('memValue'),
    lockBox:        document.getElementById('lockBox'),
    lockIcon:       document.getElementById('lockIcon'),
    lockHolder:     document.getElementById('lockHolder'),
    expectedVal:    document.getElementById('expectedVal'),
    actualVal:      document.getElementById('actualVal'),
    verdict:        document.getElementById('verdict'),
    log:            document.getElementById('log'),
    stepA:          document.getElementById('stepA'),
    stepB:          document.getElementById('stepB'),
    resetBtn:       document.getElementById('resetBtn'),
    lockSwitch:     document.getElementById('lockSwitch'),
    lockToggleWrap: document.getElementById('lockToggleWrap'),
    // lock internals
    flagVal:        document.getElementById('flagVal'),
    tasCode:        document.getElementById('tasCode'),
    queueTrack:     document.getElementById('queueTrack'),
    lockInternals:  document.getElementById('lockInternalsPanel'),
  };

  /* ── helpers ──────────────────────────────────────── */

  function logEntry(text, cls){
    const div = document.createElement('div');
    div.className = 'entry ' + (cls || '');
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = new Date().toLocaleTimeString('en-GB');
    div.appendChild(t);
    div.appendChild(document.createTextNode(text));
    els.log.appendChild(div);
    els.log.scrollTop = els.log.scrollHeight;
  }

  function flashMem(kind){
    els.memBox.classList.remove('flash-read','flash-write');
    void els.memBox.offsetWidth;
    els.memBox.classList.add(kind === 'read' ? 'flash-read' : 'flash-write');
    setTimeout(() => els.memBox.classList.remove('flash-read','flash-write'), 350);
  }

  /* ── render ───────────────────────────────────────── */

  function renderCode(thread, container){
    container.innerHTML = '';
    steps.forEach((s, i) => {
      const div = document.createElement('div');
      div.className = 'line';
      if (i < thread.idx) div.classList.add('done');
      if (i === thread.idx && !thread.done) div.classList.add('active');
      div.textContent = (i+1) + '  ' + s.text;
      container.appendChild(div);
    });
  }

  function renderTAS(){
    const code = els.tasCode;
    code.innerHTML = '';
    TAS_LINES.forEach((l, i) => {
      if (l.kind === 'sep'){ const br = document.createElement('div'); br.style.height='6px'; code.appendChild(br); return; }
      const div = document.createElement('div');
      div.className = 'tas-line';
      const aHere = (tasLineA === i);
      const bHere = (tasLineB === i);
      if (aHere && bHere)      div.classList.add('active-both');
      else if (aHere)          div.classList.add('active-a');
      else if (bHere)          div.classList.add('active-b');
      div.textContent = l.text;
      code.appendChild(div);
    });
  }

  function renderQueue(){
    const track = els.queueTrack;
    track.innerHTML = '';

    if (!lockEnabled){
      const e = document.createElement('div');
      e.className = 'queue-empty';
      e.textContent = 'lock disabled — no queue';
      track.appendChild(e);
      return;
    }

    // slot 0: lock holder (owner)
    const holderSlot = document.createElement('div');
    if (lockHolder){
      holderSlot.className = 'queue-slot holder';
      holderSlot.innerHTML = '<span class="q-badge">owner</span> Thread ' + lockHolder + ' &mdash; inside critical section';
    } else {
      holderSlot.className = 'queue-slot';
      holderSlot.textContent = 'owner slot — free';
    }
    track.appendChild(holderSlot);

    // queue slots
    if (lockQueue.length === 0 && !lockHolder){
      const e = document.createElement('div');
      e.className = 'queue-empty';
      e.textContent = 'wait queue empty';
      track.appendChild(e);
    } else {
      lockQueue.forEach((id, pos) => {
        const slot = document.createElement('div');
        slot.className = 'queue-slot ' + (id === 'A' ? 'occupied-a' : 'occupied-b');
        slot.innerHTML = '<span class="q-badge">pos ' + (pos+1) + '</span> Thread ' + id + ' &mdash; sleeping';
        track.appendChild(slot);
      });
      if (lockQueue.length === 0){
        const e = document.createElement('div');
        e.className = 'queue-empty';
        e.textContent = 'wait queue empty';
        track.appendChild(e);
      }
    }
  }

  function renderFlag(){
    const isLocked = lockHolder !== null;
    els.flagVal.textContent = isLocked ? '1' : '0';
    els.flagVal.className = 'flag-val ' + (isLocked ? 'locked' : 'unlocked');
  }

  function render(){
    renderCode(A, els.codeA);
    renderCode(B, els.codeB);
    els.regA.textContent = A.reg === null ? '\u2014' : A.reg;
    els.regB.textContent = B.reg === null ? '\u2014' : B.reg;
    els.memValue.textContent = shared;

    const stateOf = t => t.done ? 'done' : (t.blocked ? 'blocked' : (t.idx === 0 && t.reg === null ? 'ready' : 'running'));
    els.stateA.textContent = stateOf(A);
    els.stateA.className   = 'state-pill ' + (A.done ? 'done' : A.blocked ? 'blocked' : 'running');
    els.stateB.textContent = stateOf(B);
    els.stateB.className   = 'state-pill ' + (B.done ? 'done' : B.blocked ? 'blocked' : 'running');

    els.lockBox.classList.remove('held-a','held-b');
    if (!lockEnabled){
      els.lockIcon.textContent   = '\u{1F513}';
      els.lockHolder.textContent = 'disabled';
    } else if (lockHolder){
      els.lockIcon.textContent   = '\u{1F512}';
      els.lockHolder.textContent = 'held by Thread ' + lockHolder + (lockQueue.length ? ' \u00b7 ' + lockQueue.length + ' waiting' : '');
      els.lockBox.classList.add(lockHolder === 'A' ? 'held-a' : 'held-b');
    } else {
      els.lockIcon.textContent   = '\u{1F513}';
      els.lockHolder.textContent = 'unlocked';
    }

    els.expectedVal.textContent = INITIAL + DELTA * 2;
    els.actualVal.textContent   = shared;

    if (A.done && B.done){
      const expected = INITIAL + DELTA * 2;
      els.verdict.textContent = shared === expected
        ? 'correct \u2014 no race occurred'
        : 'race condition \u2014 an update was lost';
      els.verdict.className = 'verdict ' + (shared === expected ? 'good' : 'bad');
    } else {
      els.verdict.textContent = 'simulation in progress';
      els.verdict.className   = 'verdict pending';
    }

    els.stepA.disabled = A.done || A.blocked;
    els.stepB.disabled = B.done || B.blocked;

    // lock internals
    renderFlag();
    renderTAS();
    renderQueue();
  }

  /* ── mutex logic ──────────────────────────────────── */

  function tryAcquire(thread){
    if (!lockEnabled) return true;
    const cls = thread.id === 'A' ? 'a' : 'b';

    // simulate: thread checks test_and_set → highlights the while line
    if (thread.id === 'A') tasLineA = TAS.WHILE; else tasLineB = TAS.WHILE;

    if (lockHolder === null){
      // test_and_set returns 0 → we got it
      lockHolder = thread.id;
      thread.holdsLock = true;
      thread.blocked = false;
      if (thread.id === 'A') tasLineA = TAS.OWNS; else tasLineB = TAS.OWNS;
      logEntry('Thread ' + thread.id + ' test_and_set: locked=0 \u2192 1, acquired', cls);
      // clear TAS highlight after a tick so user sees it
      setTimeout(() => {
        if (thread.id === 'A') tasLineA = null; else tasLineB = null;
        renderTAS();
      }, 600);
      return true;
    }

    if (lockHolder === thread.id) return true;

    // test_and_set returns 1 → block
    thread.blocked = true;
    if (!lockQueue.includes(thread.id)) lockQueue.push(thread.id);
    if (thread.id === 'A') tasLineA = TAS.SLEEP; else tasLineB = TAS.SLEEP;
    logEntry('Thread ' + thread.id + ' test_and_set: locked=1 \u2192 sleep(), added to queue', 'sys');
    return false;
  }

  function release(thread){
    if (!lockEnabled) return;
    if (lockHolder !== thread.id) return;
    const cls = thread.id === 'A' ? 'a' : 'b';

    // show release pseudocode lines
    if (thread.id === 'A') tasLineA = TAS.FLAG0; else tasLineB = TAS.FLAG0;
    renderTAS();

    lockHolder = null;
    thread.holdsLock = false;
    logEntry('Thread ' + thread.id + ' release: locked=0', cls);

    setTimeout(() => {
      if (thread.id === 'A') tasLineA = TAS.WAKE; else tasLineB = TAS.WAKE;
      renderTAS();

      if (lockQueue.length){
        const next = lockQueue.shift();
        if (next === 'A') A.blocked = false;
        if (next === 'B') B.blocked = false;
        logEntry('Thread ' + thread.id + ' wake_next: woke Thread ' + next, 'sys');
      }

      setTimeout(() => {
        if (thread.id === 'A') tasLineA = null; else tasLineB = null;
        render();
      }, 500);
    }, 400);
  }

  /* ── step ─────────────────────────────────────────── */

  function step(thread){
    if (thread.done || thread.blocked) return;
    const cls = thread.id === 'A' ? 'a' : 'b';
    const op  = steps[thread.idx].op;

    if (op === 'LOAD'){
      if (lockEnabled && !thread.holdsLock){
        const ok = tryAcquire(thread);
        if (!ok){ render(); return; }
      }
      thread.reg = shared;
      flashMem('read');
      logEntry('Thread ' + thread.id + ' LOAD balance (' + shared + ') into register', cls);
      thread.idx++;
    } else if (op === 'ADD'){
      thread.reg = thread.reg + DELTA;
      logEntry('Thread ' + thread.id + ' ADD 10 \u2192 register now ' + thread.reg, cls);
      thread.idx++;
    } else if (op === 'STORE'){
      const before = shared;
      shared = thread.reg;
      flashMem('write');
      logEntry('Thread ' + thread.id + ' STORE ' + thread.reg + ' \u2192 balance (was ' + before + ')', cls);
      thread.idx++;
      thread.done = true;
      if (lockEnabled) release(thread);
    }

    render();

    if (A.done && B.done){
      const expected = INITIAL + DELTA * 2;
      if (shared !== expected){
        logEntry('RESULT: expected ' + expected + ' but balance is ' + shared + ' \u2014 an update was lost to a race condition', 'bug');
      } else {
        logEntry('RESULT: balance correctly ended at ' + shared, 'sys');
      }
    }
  }

  /* ── reset ────────────────────────────────────────── */

  function reset(){
    shared     = INITIAL;
    A          = makeThread('A');
    B          = makeThread('B');
    lockHolder = null;
    lockQueue  = [];
    tasLineA   = null;
    tasLineB   = null;
    els.log.innerHTML = '';
    logEntry('Simulation reset. Shared balance = ' + INITIAL + '. Lock is ' + (lockEnabled ? 'ENABLED' : 'disabled') + '.', 'sys');
    render();
  }

  /* ── events ───────────────────────────────────────── */

  els.stepA.addEventListener('click', () => step(A));
  els.stepB.addEventListener('click', () => step(B));
  els.resetBtn.addEventListener('click', reset);

  els.lockSwitch.addEventListener('click', () => {
    lockEnabled = !lockEnabled;
    els.lockSwitch.classList.toggle('on', lockEnabled);
    els.lockToggleWrap.querySelector('span').textContent = lockEnabled ? 'Lock enabled' : 'Lock disabled';
    reset();
  });

  reset();
})();
