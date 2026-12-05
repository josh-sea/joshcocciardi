import React, { useEffect, useRef, useState } from "react";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "../lib/firebase";
import { PROFILE } from "./data";
import Shell from "./Shell";
import { usePageTitle } from "./ui";
import "./terminal.css";

// Messages land in Firestore at contact_messages/{auto-id}. The rules (repo
// root firestore.rules) let anyone create one with exactly these fields, and
// only Josh's verified account read, mark or delete them. They're read at
// /work/inbox.
export const LIMITS = { name: 100, email: 200, message: 5000 };
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MIN_FILL_MS = 2500; // humans don't fill a form in under 2.5s

/* The form is a terminal session: ./say-hello asks one question at a time,
   then asks before it sends. Enter answers, Shift+Enter adds a line to the
   message, Esc starts over. A "next" key does what Enter does for anyone on
   a phone or a mouse. */
const STEPS = [
  { key: "name", q: "Your name", max: LIMITS.name, auto: "name", check: (v) => (v.trim() ? "" : "A name is needed.") },
  {
    key: "email",
    q: "Your email",
    max: LIMITS.email,
    auto: "email",
    check: (v) => (EMAIL_RE.test(v.trim()) ? "" : "That email address doesn't look right."),
  },
  {
    key: "message",
    q: "Message",
    hint: "(⇧⏎ for a new line)",
    max: LIMITS.message,
    area: true,
    check: (v) => (v.trim() ? "" : "Write a message first."),
  },
  { key: "confirm", q: "Send it?", hint: "(Y/n)", max: 3 },
];
const EMPTY = { name: "", email: "", message: "", confirm: "" };

const Prompt = () => (
  <span className="ps1">
    <span className="ps1-user">guest@joshcocciardi</span> <span className="ps1-path">~/contact</span> ${" "}
  </span>
);

const Folder = () => (
  <svg className="term-folder" viewBox="0 0 16 13" aria-hidden="true">
    <path d="M1 2.2C1 1.5 1.5 1 2.2 1h3.6l1.5 1.6h6.5c.7 0 1.2.5 1.2 1.2v7c0 .7-.5 1.2-1.2 1.2H2.2C1.5 12 1 11.5 1 10.8z" />
  </svg>
);

// The green light on ./say-hello is the way into the real shell (Shell.jsx).
const Lights = ({ onGreen }) => (
  <span className="term-lights">
    <i aria-hidden="true" />
    <i aria-hidden="true" />
    {onGreen ? (
      <button type="button" className="tl-btn tl-green" onClick={onGreen} title="Full screen" aria-label="Open a full terminal" />
    ) : (
      <i aria-hidden="true" />
    )}
  </span>
);

const CopyKey = ({ text }) => {
  const [label, setLabel] = useState("# copy");
  const ref = useRef(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setLabel("# copied");
    } catch {
      // No clipboard: select the value so it can be copied by hand.
      const target = ref.current && ref.current.previousElementSibling;
      if (target) {
        const range = document.createRange();
        range.selectNodeContents(target);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
      }
      setLabel("# selected");
    }
    setTimeout(() => setLabel("# copy"), 1500);
  };
  return (
    <button ref={ref} type="button" className="yml-copy" onClick={copy} aria-label={`Copy ${text}`}>
      {label}
    </button>
  );
};

const Contact = () => {
  usePageTitle("Contact");
  const openedAt = useRef(Date.now());
  const inputRef = useRef(null);
  const [values, setValues] = useState(EMPTY);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState("ask"); // ask | sending | sent | cancelled | failed
  const [progress, setProgress] = useState(0);
  const [website, setWebsite] = useState(""); // honeypot
  const [focused, setFocused] = useState(false);
  const [front, setFront] = useState("main");
  const [session, setSession] = useState(0);
  const [shell, setShell] = useState(false);

  const current = STEPS[step];
  const value = values[current.key];

  // Put the cursor in the current question. Only with a mouse or trackpad,
  // so a phone doesn't throw its keyboard up as soon as the page opens.
  useEffect(() => {
    if (phase !== "ask" || !inputRef.current) return;
    if (session === 0 && step === 0 && !window.matchMedia("(pointer: fine)").matches) return;
    inputRef.current.focus({ preventScroll: true });
  }, [step, phase, session]);

  // Grow the message box with what's typed.
  useEffect(() => {
    const el = inputRef.current;
    if (current.area && el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [value, current.area]);

  const restart = () => {
    setValues(EMPTY);
    setStep(0);
    setError("");
    setPhase("ask");
    setProgress(0);
    setSession((n) => n + 1);
    openedAt.current = Date.now();
  };

  const send = async () => {
    const name = values.name.trim();
    const email = values.email.trim();
    const message = values.message.trim();
    setPhase("sending");
    setProgress(0);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    // Bots: fill the hidden field, or submit instantly. Pretend it worked.
    if (website || Date.now() - openedAt.current < MIN_FILL_MS) {
      await wait(400);
      setProgress(2);
      setPhase("sent");
      return;
    }
    await wait(350);
    setProgress(1);
    try {
      await addDoc(collection(db, "contact_messages"), {
        name: name.slice(0, LIMITS.name),
        email: email.slice(0, LIMITS.email),
        message: message.slice(0, LIMITS.message),
        createdAt: serverTimestamp(),
        read: false,
      });
      setProgress(2);
      setPhase("sent");
    } catch (err) {
      console.warn("[contact] send failed:", err?.code || err);
      setPhase("failed");
    }
  };

  const submit = () => {
    if (phase !== "ask") return;
    if (current.key === "confirm") {
      if (/^n/i.test(value.trim())) setPhase("cancelled");
      else send();
      return;
    }
    const problem = current.check(value);
    if (problem) {
      setError(problem);
      inputRef.current && inputRef.current.focus();
      return;
    }
    setError("");
    setStep((s) => s + 1);
  };

  const onKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      restart();
    } else if (e.key === "c" && e.ctrlKey) {
      // ^C out of the script and into the shell.
      e.preventDefault();
      setShell(true);
    }
  };

  const closeShell = () => {
    setShell(false);
    setFront("main");
    setTimeout(() => inputRef.current && inputRef.current.focus({ preventScroll: true }), 50);
  };

  const set = (e) => {
    setValues((v) => ({ ...v, [current.key]: e.target.value }));
    if (error) setError("");
  };

  // Click anywhere on the screen to get back to the question, unless text is
  // being selected.
  const refocus = () => {
    if (phase === "ask" && inputRef.current && !window.getSelection().toString()) {
      inputRef.current.focus({ preventScroll: true });
    }
  };

  const answered = STEPS.slice(0, phase === "ask" ? step : STEPS.length);
  const done = phase === "sent" || phase === "cancelled" || phase === "failed";
  const firstName = values.name.trim().split(/\s+/)[0];
  const today = new Date().toDateString();

  return (
    <>
      <header className="page-head">
        <span className="eyebrow">Contact</span>
        <h1>Say hello</h1>
        <p>Type into the terminal and it comes straight to me, or use whichever of the direct lines you like.</p>
      </header>

      <div className="term-windows">
        <section
          className={`term term--yml${front === "yml" ? " is-front" : ""}`}
          aria-label="Direct contact details"
          onMouseDown={() => setFront("yml")}
        >
          <div className="term-bar">
            <Lights />
            <span className="term-title">
              <Folder />
              guest — vim direct.yml — 60×12
            </span>
          </div>
          <div className="yml">
            <div className="yl">
              <span className="ln">1</span>
              <span className="yc"># how to reach me directly</span>
            </div>
            <div className="yl">
              <span className="ln">2</span>
              <span className="yk">contact</span>:
            </div>
            <div className="yl">
              <span className="ln">3</span>
              {"  "}
              <span className="yk">email</span>:{" "}
              <a className="yv" href={`mailto:${PROFILE.email}`}>
                {PROFILE.email}
              </a>
              <CopyKey text={PROFILE.email} />
            </div>
            <div className="yl">
              <span className="ln">4</span>
              {"  "}
              <span className="yk">phone</span>:{" "}
              <a className="yv" href={PROFILE.phoneHref}>
                "{PROFILE.phone}"
              </a>
              <CopyKey text={PROFILE.phone} />
            </div>
            <div className="yl">
              <span className="ln">5</span>
              {"  "}
              <span className="yk">linkedin</span>:{" "}
              <a className="yv" href={PROFILE.linkedin} target="_blank" rel="noopener noreferrer">
                in/joshcocciardi
              </a>
            </div>
            <div className="yl">
              <span className="ln">6</span>
              {"  "}
              <span className="yk">github</span>:{" "}
              <a className="yv" href={PROFILE.github} target="_blank" rel="noopener noreferrer">
                josh-sea
              </a>
            </div>
            <div className="yl">
              <span className="ln">7</span>
              {"  "}
              <span className="yk">based_in</span>: <span className="yv">{PROFILE.location}</span>
            </div>
            <div className="yl yl--tilde" aria-hidden="true">~</div>
            <div className="yl yl--tilde" aria-hidden="true">~</div>
            <div className="yl yl--tilde" aria-hidden="true">~</div>
            <div className="vim-status">"direct.yml" 7L</div>
          </div>
        </section>

        <section
          className={`term term--main${front === "main" ? " is-front" : ""}`}
          aria-label="Send a message"
          onMouseDown={() => setFront("main")}
        >
          <div className="term-bar">
            <Lights onGreen={() => setShell(true)} />
            <span className="term-title">
              <Folder />
              guest — ./say-hello — 80×24
            </span>
          </div>

          <div className="term-screen" onMouseUp={refocus}>
            <div className="tl tl--dim">Last login: {today} on ttys001</div>
            <div className="tl">
              <Prompt />
              cat README
            </div>
            <div className="tl">Leave a note here and it comes straight to me.</div>
            <div className="tl tl--dim">No tracking, no mailing list. Your address is only used to reply.</div>
            <div className="tl">
              <Prompt />
              ./say-hello
            </div>

            {answered.map((s) => (
              <React.Fragment key={s.key}>
                <div className="tl">
                  <span className="t-ok">✔</span> {s.q} <span className="tl--dim">·</span>{" "}
                  {s.area ? null : s.key === "confirm" ? values.confirm.trim() || "Y" : values[s.key]}
                </div>
                {s.area && <div className="tl tl--block">{values[s.key]}</div>}
              </React.Fragment>
            ))}

            {phase === "ask" && (
              <>
                <div className="tl">
                  <span className="t-q">?</span> <label htmlFor={`say-${current.key}`}>{current.q}</label>
                  {current.hint && <span className="tl--dim"> {current.hint}</span>}{" "}
                  <span className="tl--dim">›</span>{" "}
                  {!current.area && (
                    <>
                      <input
                        key={`${session}-${current.key}`}
                        ref={inputRef}
                        id={`say-${current.key}`}
                        className="t-input"
                        style={{ width: `${Math.max(1, value.length + 0.2)}ch` }}
                        type={current.key === "email" ? "email" : "text"}
                        inputMode={current.key === "email" ? "email" : undefined}
                        autoComplete={current.auto || "off"}
                        autoCapitalize={current.key === "name" ? "words" : "off"}
                        spellCheck={false}
                        maxLength={current.max}
                        value={value}
                        onChange={set}
                        onKeyDown={onKey}
                        onFocus={() => setFocused(true)}
                        onBlur={() => setFocused(false)}
                      />
                      <span className={`t-cursor${focused ? "" : " is-off"}`} aria-hidden="true" />
                    </>
                  )}
                </div>
                {current.area && (
                  <textarea
                    key={`${session}-${current.key}`}
                    ref={inputRef}
                    id={`say-${current.key}`}
                    className="t-area"
                    rows={1}
                    maxLength={current.max}
                    value={value}
                    onChange={set}
                    onKeyDown={onKey}
                  />
                )}
                {error && (
                  <div className="tl" role="alert">
                    <span className="t-err">✖</span> <span className="t-warn">{error}</span>
                  </div>
                )}
              </>
            )}

            {(phase === "sending" || phase === "sent" || phase === "failed") && (
              <>
                <div className="tl">
                  <span className="tl--dim">›</span> packing message{" "}
                  {progress >= 1 && (
                    <>
                      <span className="tl--dim">.........</span> <span className="t-ok">ok</span>
                    </>
                  )}
                </div>
                {progress >= 1 && (
                  <div className="tl">
                    <span className="tl--dim">›</span> delivering to josh{" "}
                    {phase === "sent" && (
                      <>
                        <span className="tl--dim">......</span> <span className="t-ok">ok</span>
                      </>
                    )}
                    {phase === "failed" && (
                      <>
                        <span className="tl--dim">......</span> <span className="t-err">failed</span>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
            {phase === "sent" && (
              <div className="tl" role="status">
                <span className="t-ok">✔ Sent.</span> Thanks{firstName ? `, ${firstName}` : ""}. I'll reply at{" "}
                {values.email.trim()}.
              </div>
            )}
            {phase === "failed" && (
              <div className="tl" role="alert">
                <span className="t-err">✖</span> <span className="t-warn">That didn't go through.</span> Try again,
                or use the email in direct.yml.
              </div>
            )}
            {phase === "cancelled" && (
              <div className="tl">
                <span className="t-err">✖</span> Cancelled. Nothing was sent.
              </div>
            )}
            {done && (
              <div className="tl">
                <Prompt />
                {phase === "failed" ? (
                  <>
                    <button type="button" className="t-rerun" onClick={send}>
                      ./say-hello --retry
                    </button>{" "}
                    <span className="tl--dim">← send the same message again</span>
                  </>
                ) : (
                  <>
                    <button type="button" className="t-rerun" onClick={restart}>
                      ./say-hello
                    </button>{" "}
                    <span className="tl--dim">← run it again</span>
                  </>
                )}
              </div>
            )}

            {/* Honeypot: hidden from people, irresistible to form bots. */}
            <div className="hp" aria-hidden="true">
              <label htmlFor="say-web">Website</label>
              <input
                id="say-web"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>
          </div>

          <div className="term-foot">
            <span>
              <kbd>⏎</kbd> next · <kbd>⇧⏎</kbd> new line · <kbd>esc</kbd> start over
            </span>
            {phase === "ask" ? (
              <button type="button" className="term-next" onClick={submit}>
                {current.key === "confirm" ? "send ⏎" : "next ⏎"}
              </button>
            ) : (
              phase === "sending" && <span className="tl--dim">sending…</span>
            )}
          </div>
        </section>
      </div>
      {shell && <Shell onExit={closeShell} />}
    </>
  );
};

export default Contact;
