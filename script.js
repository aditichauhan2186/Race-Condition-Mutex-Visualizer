(function(){
  const INITIAL = 100;
  const DELTA = 10;

  let shared = INITIAL;
  let lockEnabled = false;
  let lockHolder = null; // 'A' | 'B' | null
  let lockQueue = [];

  const steps = [
    { op: 'LOAD',  text: 'LOAD  balance     -> reg' },
    { op: 'ADD',   text: 'ADD   reg, 10' },
    { op: 'STORE', text: 'STORE reg         -> balance' },
  ];

  function makeThread(id){
    return {
      id,
      idx: 0,           // which step it's on
      reg: null,
      done: false,
      blocked: false,
      holdsLock: false,
    };
  }

  let A = makeThread('A');
  let B = makeThread('B');

  const els = {
    codeA: document.getElementById('codeA'),
    codeB: document.getElementById('codeB'),
    regA: document.getElementById('regA'),
    regB: document.getElementById('regB'),
    stateA: document.getElementById('stateA'),
    stateB: document.getElementById('stateB'),
    memBox: document.getElementById('memBox'),
    memValue: document.getElementById('memValue'),
    lockBox: document.getElementById('lockBox'),
    lockIcon: document.getElementById('lockIcon'),
    lockHolder: document.getElementById('lockHolder'),
    expectedVal: document.getElementById('expectedVal'),
    actualVal: document.getElementById('actualVal'),
    verdict: document.getElementById('verdict'),
    log: document.getElementById('log'),
    stepA: document.getElementById('stepA'),
    stepB: document.getElementById('stepB'),
    autoRandom: document.getElementById('autoRandom'),
    autoBug: document.getElementById('autoBug'),
    resetBtn: document.getElementById('resetBtn'),
    lockSwitch: document.getElementById('lockSwitch'),
    lockToggleWrap: document.getElementById('lockToggleWrap'),
  };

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

  function render(){
    renderCode(A, els.codeA);
    renderCode(B, els.codeB);
    els.regA.textContent = A.reg === null ? '\u2014' : A.reg;
    els.regB.textContent = B.reg === null ? '\u2014' : B.reg;
    els.memValue.textContent = shared;

    els.stateA.textContent = A.done ? 'done' : (A.blocked ? 'blocked' : (A.idx === 0 && A.reg === null ? 'ready' : 'running'));
    els.stateA.className = 'state-pill ' + (A.done ? 'done' : (A.blocked ? 'blocked' : 'running'));
    els.stateB.textContent = B.done ? 'done' : (B.blocked ? 'blocked' : (B.idx === 0 && B.reg === null ? 'ready' : 'running'));
    els.stateB.className = 'state-pill ' + (B.done ? 'done' : (B.blocked ? 'blocked' : 'running'));

    els.lockBox.classList.remove('held-a','held-b');
    if (!lockEnabled){
      els.lockIcon.textContent = '\u{1F513}'; // open lock
      els.lockHolder.textContent = 'disabled';
    } else if (lockHolder){
      els.lockIcon.textContent = '\u{1F512}'; // closed lock
      els.lockHolder.textContent = 'held by Thread ' + lockHolder + (lockQueue.length ? ' \u00b7 ' + lockQueue.length + ' waiting' : '');
      els.lockBox.classList.add(lockHolder === 'A' ? 'held-a' : 'held-b');
    } else {
      els.lockIcon.textContent = '\u{1F513}';
      els.lockHolder.textContent = 'unlocked';
    }

    els.expectedVal.textContent = INITIAL + DELTA * 2;
    els.actualVal.textContent = shared;

    if (A.done && B.done){
      const expected = INITIAL + DELTA * 2;
      if (shared === expected){
        els.verdict.textContent = 'correct \u2014 no race occurred';
        els.verdict.className = 'verdict good';
      } else {
        els.verdict.textContent = 'race condition \u2014 an update was lost';
        els.verdict.className = 'verdict bad';
      }
    } else {
      els.verdict.textContent = 'simulation in progress';
      els.verdict.className = 'verdict pending';
    }

    els.stepA.disabled = A.done || A.blocked;
    els.stepB.disabled = B.done || B.blocked;
    if (lockEnabled && lockHolder && lockHolder !== 'A') els.stepA.disabled = els.stepA.disabled || (steps[A.idx] && steps[A.idx].op === 'LOAD' && A.idx === 0 && !A.holdsLock);
  }

  function tryAcquire(thread){
    if (!lockEnabled) return true;
    if (lockHolder === null){
      lockHolder = thread.id;
      thread.holdsLock = true;
      thread.blocked = false;
      logEntry('Thread ' + thread.id + ' acquired the lock', thread.id === 'A' ? 'a' : 'b');
      return true;
    }
    if (lockHolder === thread.id) return true;
    // blocked
    thread.blocked = true;
    if (!lockQueue.includes(thread.id)) lockQueue.push(thread.id);
    logEntry('Thread ' + thread.id + ' BLOCKED waiting for lock (held by ' + lockHolder + ')', 'sys');
    return false;
  }

  function release(thread){
    if (!lockEnabled) return;
    if (lockHolder === thread.id){
      lockHolder = null;
      thread.holdsLock = false;
      logEntry('Thread ' + thread.id + ' released the lock', thread.id === 'A' ? 'a' : 'b');
      // wake next in queue
      if (lockQueue.length){
        const next = lockQueue.shift();
        if (next === 'A') A.blocked = false;
        if (next === 'B') B.blocked = false;
      }
    }
  }

  function step(thread){
    if (thread.done || thread.blocked) return;
    const cls = thread.id === 'A' ? 'a' : 'b';
    const op = steps[thread.idx].op;

    // critical section starts at LOAD, ends after STORE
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
      logEntry('Thread ' + thread.id + ' ADD 10 -> register now ' + thread.reg, cls);
      thread.idx++;
    } else if (op === 'STORE'){
      const before = shared;
      shared = thread.reg;
      flashMem('write');
      const lost = (before !== (thread.id === 'A' ? B : A).reg) && false;
      logEntry('Thread ' + thread.id + ' STORE ' + thread.reg + ' -> balance (was ' + before + ')', cls);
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

  function reset(){
    shared = INITIAL;
    A = makeThread('A');
    B = makeThread('B');
    lockHolder = null;
    lockQueue = [];
    els.log.innerHTML = '';
    logEntry('Simulation reset. Shared balance = ' + INITIAL + '. Lock is ' + (lockEnabled ? 'ENABLED' : 'disabled') + '.', 'sys');
    render();
  }

  function forceWorstCase(){
    reset();
    // sequence designed to interleave LOADs before either STOREs
    const sequence = ['A','B','A','B','A','B'];
    let i = 0;
    const interval = setInterval(() => {
      if (i >= sequence.length || (A.done && B.done)){
        clearInterval(interval);
        return;
      }
      const t = sequence[i] === 'A' ? A : B;
      if (!t.done) step(t);
      i++;
    }, 650);
  }

  function autoRandom(){
    reset();
    const interval = setInterval(() => {
      if (A.done && B.done){ clearInterval(interval); return; }
      const candidates = [];
      if (!A.done && !A.blocked) candidates.push(A);
      if (!B.done && !B.blocked) candidates.push(B);
      if (candidates.length === 0){
        // both blocked somehow shouldn't happen with this simple lock, but guard anyway
        clearInterval(interval);
        return;
      }
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      step(pick);
    }, 550);
  }

  els.stepA.addEventListener('click', () => step(A));
  els.stepB.addEventListener('click', () => step(B));
  els.autoRandom.addEventListener('click', autoRandom);
  els.autoBug.addEventListener('click', forceWorstCase);
  els.resetBtn.addEventListener('click', reset);

  els.lockSwitch.addEventListener('click', () => {
    lockEnabled = !lockEnabled;
    els.lockSwitch.classList.toggle('on', lockEnabled);
    els.lockToggleWrap.querySelector('span').textContent = lockEnabled ? 'Lock enabled' : 'Lock disabled';
    reset();
  });

  reset();
})();
