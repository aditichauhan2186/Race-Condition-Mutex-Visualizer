# Race Condition & Mutex Visualizer

An interactive, browser-based simulation of a classic OS concurrency bug — the **lost update** race condition — and how a **mutex** fixes it. Built with vanilla HTML, CSS, and JavaScript. No frameworks, no dependencies.

[Live concept]: two threads increment a shared bank balance by 10 each. Step through their instructions manually, or auto-run a worst-case interleaving, and watch one of the updates silently disappear. Flip on the lock and watch the bug vanish.

## Why this exists

Race conditions are usually taught as a paragraph in an OS textbook: *"if two threads access shared memory without synchronization, the result is undefined."* That's hard to internalize without seeing it happen. This project makes the bug, and the fix, visible and interactive instead of abstract.

## The core idea

A single increment, `balance += 10`, is not one atomic operation at the hardware/runtime level — it's three:

```
LOAD   balance     -> register
ADD    register, 10
STORE  register    -> balance
```

If two threads interleave these steps badly, one thread's update can be silently lost. For example:

```
Thread A: LOAD balance        (reads 100)
Thread B: LOAD balance        (reads 100)   <- B reads BEFORE A writes back
Thread A: ADD 10 -> 110
Thread A: STORE 110           (balance is now 110)
Thread B: ADD 10 -> 110
Thread B: STORE 110           (balance is now 110, NOT 120)
```

Both threads "succeeded," no error was thrown, and the final balance is still wrong. This is the lost-update problem, and it's the same family of bug behind real-world issues like double-spending in payment systems or inconsistent counters under load.

The fix is a **mutex** (mutual exclusion lock): a thread must acquire the lock before entering the `LOAD → ADD → STORE` critical section, and release it after. If another thread tries to enter while it's held, it **blocks** and waits in a queue instead of running.

## Features

- **Manual stepping** — advance Thread A or Thread B one instruction at a time to construct any interleaving yourself.
- **Force worst-case interleaving** — auto-plays the exact sequence that triggers the lost update, so the bug is guaranteed to appear.
- **Auto-interleave (random)** — runs both threads concurrently with randomized step ordering; sometimes it's correct, sometimes it isn't, just like real scheduling.
- **Mutex toggle** — enable/disable the lock and re-run the same scenario to see the difference directly.
- **Live visualization** — per-thread instruction pointer, private register value, shared memory box (flashes on read/write), lock state (held/queued/unlocked), and an event log with timestamps.
- **Expected vs. actual outcome panel** — makes the bug quantifiable instead of just visually implied.

## Project structure

```
race-condition-visualizer/
├── index.html   # markup / layout only
├── style.css    # all visual styling
├── script.js    # simulation state machine, lock logic, rendering
└── README.md
```

Kept as three separate files (rather than one inline HTML file) for readability and to mirror real project structure.

## How to run

No build step, no install. Either:

1. Open `index.html` directly in any browser, or
2. Serve it locally for a cleaner dev experience:
   ```bash
   python3 -m http.server 8000
   # visit http://localhost:8000
   ```

## Architecture notes

- **State vs. render separation.** All simulation state (`A`, `B`, `shared`, `lockHolder`, `lockQueue`) lives in plain JS objects/variables. A single `render()` function reads that state and syncs the DOM — it never mutates state itself. Every state change is followed by a `render()` call, so the UI can never drift out of sync with the simulation.
- **Instruction stepping.** Each thread tracks an `idx` into a shared `steps` array (`LOAD`, `ADD`, `STORE`). `step(thread)` advances exactly one instruction per call, which is what makes manual interleaving possible — you control the exact granularity at which "context switches" happen.
- **Mutex implementation.** `tryAcquire(thread)` and `release(thread)` implement a minimal lock: a single `lockHolder` variable plus a FIFO `lockQueue` array for threads that arrive while it's held. A blocked thread's `step()` calls are no-ops until it's released (see the early-return guard in `step()`), which is what produces the visible "blocked" state in the UI.
- **No real concurrency.** JavaScript is single-threaded, so nothing here is *actually* racing. The race is faked by deliberately interleaving discrete steps via manual stepping or `setInterval`, which simulates what a preemptive OS scheduler could do to two real threads. This is a deliberate simplification worth being upfront about if asked.

## Possible extensions

- **Deadlock mode** — add a second shared resource and have threads acquire two locks in reversed order, to demonstrate deadlock, then fix it via consistent lock ordering.
- **Generator-based threads** — refactor each thread's step sequence into a `function*` generator with `yield` at each instruction, which more directly models a "suspend at a context-switch point" execution model.
- **Configurable critical sections** — let the user define their own shared variable and operation instead of a fixed bank balance example.

## Concepts demonstrated

Race conditions, critical sections, atomicity (or the lack of it) in read-modify-write operations, mutual exclusion (mutexes), thread blocking/queueing, and the gap between "no errors thrown" and "correct behavior" in concurrent systems.
