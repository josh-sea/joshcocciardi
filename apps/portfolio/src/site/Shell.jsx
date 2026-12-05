import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ALL_PROJECTS, EXPERIENCE, PROFILE } from "./data";
import { getTheme, getThemeChoice, setThemeChoice } from "./theme";

/* --------------------------------------------------------------------------
   The Easter egg behind the contact terminal: a real (pretend) shell.

   Get in with the green light on the ./say-hello window, or Ctrl+C while it's
   asking a question. It fills the screen and takes commands: help, ls, cat,
   projects, open, theme (pulls the window shade), play (the carnival game),
   neofetch and a few jokes. exit, or the red light, goes back to the form.
   -------------------------------------------------------------------------- */

const HOST = "guest@joshcocciardi";
const FILES = ["README", "direct.yml", "resume.txt", "projects/", ".secret"];
const COMMANDS = [
  "help", "ls", "cat", "cd", "pwd", "whoami", "echo", "date", "clear", "history",
  "projects", "open", "theme", "play", "neofetch", "uname", "sudo", "rm", "vim",
  "./say-hello", "exit",
];

const Ps1 = ({ cwd }) => (
  <span className="ps1">
    <span className="ps1-user">{HOST}</span> <span className="ps1-path">{cwd}</span> ${" "}
  </span>
);

const Dim = ({ children }) => <span className="tl--dim">{children}</span>;
const Ok = ({ children }) => <span className="t-ok">{children}</span>;
const Err = ({ children }) => <span className="t-err">{children}</span>;
const Key = ({ children }) => <span className="yk">{children}</span>;
const Str = ({ children }) => <span className="yv">{children}</span>;

const slugOf = (p) => p.id.replace(/^tool-/, "");
const findProject = (q) => {
  const s = q.toLowerCase().replace(/\/$/, "");
  return ALL_PROJECTS.find((p) => slugOf(p) === s || p.id === s || p.title.toLowerCase() === s);
};

const ABOUT = [
  `${PROFILE.name}, ${PROFILE.role} at ${PROFILE.company}.`,
  "I take new customers from signed contracts to live subscriptions,",
  "and build apps, tools and games for family and friends.",
];

const Shell = ({ onExit }) => {
  const navigate = useNavigate();
  const [lines, setLines] = useState(() => [
    <Dim key="w1">Welcome to joshOS 1.0 (tty: dusk). You found the real terminal.</Dim>,
    <span key="w2">
      Type <Ok>help</Ok> to see what it can do, or <Ok>exit</Ok> to go back.
    </span>,
  ]);
  const [input, setInput] = useState("");
  const [cwd, setCwd] = useState("~");
  const [hist, setHist] = useState([]);
  const [hIdx, setHIdx] = useState(-1);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef(null);
  const screenRef = useRef(null);
  const nextKey = useRef(0);

  useEffect(() => {
    inputRef.current && inputRef.current.focus({ preventScroll: true });
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    const el = screenRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const print = (...out) =>
    setLines((ls) => [...ls, ...out.map((o) => <React.Fragment key={`o${nextKey.current++}`}>{o}</React.Fragment>)]);

  const projectsList = () =>
    ALL_PROJECTS.map((p) => (
      <span key={p.id}>
        <Key>{slugOf(p).padEnd(22, " ")}</Key>
        <Dim>{p.title}</Dim>
      </span>
    ));

  const cat = (arg) => {
    const f = (arg || "").replace(/^\.\//, "");
    if (!f) return [<Err>cat: missing file operand</Err>];
    if (f === "README")
      return [
        "Leave a note with ./say-hello and it comes straight to me.",
        <Dim>No tracking, no mailing list. Your address is only used to reply.</Dim>,
      ];
    if (f === "direct.yml")
      return [
        <Dim># how to reach me directly</Dim>,
        <>
          <Key>contact</Key>:
        </>,
        <>
          {"  "}
          <Key>email</Key>: <a className="yv" href={`mailto:${PROFILE.email}`}>{PROFILE.email}</a>
        </>,
        <>
          {"  "}
          <Key>phone</Key>: <a className="yv" href={PROFILE.phoneHref}>"{PROFILE.phone}"</a>
        </>,
        <>
          {"  "}
          <Key>linkedin</Key>: <Str>in/joshcocciardi</Str>
        </>,
        <>
          {"  "}
          <Key>github</Key>: <Str>josh-sea</Str>
        </>,
      ];
    if (f === "resume.txt")
      return [
        ...ABOUT,
        "",
        ...EXPERIENCE.map((j) => (
          <>
            <Key>{j.company}</Key> <Dim>· {j.role} · {j.when}</Dim>
          </>
        )),
      ];
    if (f === ".secret")
      return [
        "psst. balloons that float off to the contact page can be caught.",
        <Dim>(or just type play)</Dim>,
      ];
    if (f === "projects" || f === "projects/") return [<Err>cat: projects: Is a directory</Err>];
    const p = cwd === "~/projects" || f.startsWith("projects/") ? findProject(f.replace(/^projects\//, "")) : null;
    if (p) return [<Key>{p.title}</Key>, p.description || p.blurb, <Dim>open {slugOf(p)}</Dim>];
    return [<Err>cat: {f}: No such file or directory</Err>];
  };

  const run = (raw) => {
    const line = raw.trim();
    const [cmd, ...args] = line.split(/\s+/);
    const arg = args.join(" ");
    const echo = (
      <span>
        <Ps1 cwd={cwd} />
        {raw}
      </span>
    );
    if (!line) {
      print(echo);
      return;
    }
    setHist((h) => [...h, line]);

    const out = (() => {
      switch (cmd) {
        case "help":
          return [
            <Dim>commands:</Dim>,
            <>
              <Ok>ls</Ok>, <Ok>cat</Ok> &lt;file&gt;, <Ok>cd</Ok>, <Ok>pwd</Ok>, <Ok>whoami</Ok>, <Ok>echo</Ok>,{" "}
              <Ok>date</Ok>, <Ok>clear</Ok>, <Ok>history</Ok>
            </>,
            <>
              <Ok>projects</Ok> list what I've built · <Ok>open</Ok> &lt;name&gt; go to one
            </>,
            <>
              <Ok>theme</Ok> [dusk|dark|system] pull the shade · <Ok>play</Ok> carnival darts
            </>,
            <>
              <Ok>./say-hello</Ok> or <Ok>exit</Ok> back to the form · <Ok>neofetch</Ok> for show
            </>,
          ];
        case "ls": {
          const where = arg.replace(/\/$/, "") || (cwd === "~/projects" ? "projects" : "~");
          if (where === "projects" || where === "~/projects") return projectsList();
          return [
            <>
              {FILES.filter((f) => args.includes("-a") || args.includes("-la") || !f.startsWith(".")).map((f) => (
                <span key={f} className={f.endsWith("/") ? "ps1-path" : undefined}>
                  {f.padEnd(14, " ")}
                </span>
              ))}
            </>,
          ];
        }
        case "cat":
          return cat(arg);
        case "less":
        case "more":
          return cat(arg);
        case "cd":
          if (!arg || arg === "~" || arg === ".." || arg === "/") {
            setCwd("~");
            return [];
          }
          if (arg.replace(/\/$/, "") === "projects") {
            setCwd("~/projects");
            return [];
          }
          return [<Err>cd: no such file or directory: {arg}</Err>];
        case "pwd":
          return [cwd === "~" ? "/home/guest" : "/home/guest/projects"];
        case "whoami":
          return ["guest", <Dim>(but you're welcome here)</Dim>];
        case "echo":
          return [arg];
        case "date":
          return [new Date().toString()];
        case "clear":
          setLines([]);
          return null;
        case "history":
          return [...hist, line].map((h, i) => (
            <>
              <Dim>{String(i + 1).padStart(4, " ")}</Dim> {h}
            </>
          ));
        case "projects":
          return [...projectsList(), <Dim>open &lt;name&gt; to visit one</Dim>];
        case "open": {
          if (!arg) return [<Err>open: which one? try projects</Err>];
          if (arg === "linkedin" || arg === "github") {
            window.open(arg === "linkedin" ? PROFILE.linkedin : PROFILE.github, "_blank", "noopener");
            return [<Ok>opening {arg}…</Ok>];
          }
          const p = findProject(arg.replace(/^projects\//, ""));
          if (!p || !p.link) return [<Err>open: {arg}: not found. try projects</Err>];
          if (/^https?:/.test(p.link)) window.open(p.link, "_blank", "noopener");
          else if (p.link.startsWith("/projects/")) window.location.assign(p.link);
          else {
            onExit();
            navigate(p.link);
          }
          return [<Ok>opening {p.title}…</Ok>];
        }
        case "theme": {
          const want = arg || (getTheme() === "dark" ? "dusk" : "dark");
          if (!["dusk", "dark", "system"].includes(want)) return [<Err>theme: try dusk, dark or system</Err>];
          if (want === getThemeChoice()) return [<Dim>already {want}</Dim>];
          setTimeout(() => setThemeChoice(want), 60);
          return [<Ok>{want === "dark" ? "pulling the shade down…" : want === "dusk" ? "rolling the shade up…" : "following your device"}</Ok>];
        }
        case "play":
        case "darts":
        case "carnival":
          import("./carnival").then((m) =>
            m.openCarnival({
              onClose: (score) => {
                print(<>
                  <Ok>game over.</Ok> score <Key>{score}</Key>
                </>);
                inputRef.current && inputRef.current.focus({ preventScroll: true });
              },
            })
          );
          return [<Ok>step right up…</Ok>];
        case "neofetch":
          return [
            <>
              <span className="sh-art">{"   .-~~~-.   "}</span>
              <Ok>{HOST}</Ok>
            </>,
            <>
              <span className="sh-art">{"  /  o o  \\  "}</span>
              <Key>os</Key>: joshOS 1.0 dusk
            </>,
            <>
              <span className="sh-art">{" |    ^    | "}</span>
              <Key>role</Key>: {PROFILE.role}
            </>,
            <>
              <span className="sh-art">{"  \\ \\___/ /  "}</span>
              <Key>projects</Key>: {ALL_PROJECTS.length}
            </>,
            <>
              <span className="sh-art">{"   '-...-'   "}</span>
              <Key>theme</Key>: {getTheme()}
            </>,
            <>
              <span className="sh-art">{"      |      "}</span>
              <span className="sh-swatch" />
            </>,
          ];
        case "uname":
          return ["joshOS 1.0 dusk (react) #1 SMP"];
        case "sudo":
          return [<Err>guest is not in the sudoers file. This incident will be reported.</Err>, <Dim>(to Josh. He'll laugh.)</Dim>];
        case "rm":
          return [<Err>rm: nice try.</Err>];
        case "vim":
        case "vi":
        case "nano":
        case "emacs":
          return [<Dim>you're already in the best editor: the one that sends me messages.</Dim>, <Dim>try ./say-hello</Dim>];
        case "ssh":
          return [<Err>ssh: connect to host: permission denied (publickey)</Err>];
        case "exit":
        case "logout":
        case "quit":
        case ":q":
        case ":q!":
        case ":wq":
        case "./say-hello":
        case "say-hello":
          setTimeout(onExit, 120);
          return [<Dim>logout</Dim>];
        default:
          return [<Err>zsh: command not found: {cmd}</Err>, <Dim>type help</Dim>];
      }
    })();
    if (out === null) return;
    print(echo, ...out);
  };

  const complete = () => {
    const parts = input.split(/\s+/);
    const last = parts[parts.length - 1];
    if (!last) return;
    const pool =
      parts.length === 1
        ? COMMANDS
        : parts[0] === "open"
        ? [...ALL_PROJECTS.map(slugOf), "linkedin", "github"]
        : parts[0] === "theme"
        ? ["dusk", "dark", "system"]
        : cwd === "~/projects"
        ? ALL_PROJECTS.map(slugOf)
        : FILES;
    const hits = pool.filter((c) => c.startsWith(last));
    if (hits.length === 1) {
      parts[parts.length - 1] = hits[0];
      setInput(parts.join(" ") + (hits[0].endsWith("/") ? "" : " "));
    } else if (hits.length > 1) {
      print(
        <span>
          <Ps1 cwd={cwd} />
          {input}
        </span>,
        <Dim>{hits.join("  ")}</Dim>
      );
    }
  };

  const onKey = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      run(input);
      setInput("");
      setHIdx(-1);
    } else if (e.key === "Tab") {
      e.preventDefault();
      complete();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!hist.length) return;
      const i = hIdx < 0 ? hist.length - 1 : Math.max(0, hIdx - 1);
      setHIdx(i);
      setInput(hist[i]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (hIdx < 0) return;
      const i = hIdx + 1;
      if (i >= hist.length) {
        setHIdx(-1);
        setInput("");
      } else {
        setHIdx(i);
        setInput(hist[i]);
      }
    } else if (e.key === "c" && e.ctrlKey) {
      e.preventDefault();
      print(
        <span>
          <Ps1 cwd={cwd} />
          {input}^C
        </span>
      );
      setInput("");
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setLines([]);
    } else if (e.key === "d" && e.ctrlKey && !input) {
      e.preventDefault();
      onExit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onExit();
    }
  };

  const refocus = () => {
    if (!window.getSelection().toString()) inputRef.current && inputRef.current.focus({ preventScroll: true });
  };

  return (
    <div className="shell-backdrop">
      <section className="term term--shell is-front" role="dialog" aria-label="Terminal">
        <div className="term-bar">
          <span className="term-lights">
            <button type="button" className="tl-btn" onClick={onExit} aria-label="Close the terminal" />
            <button type="button" className="tl-btn" onClick={onExit} aria-label="Minimize the terminal" />
            <button type="button" className="tl-btn" onClick={onExit} aria-label="Leave full screen" />
          </span>
          <span className="term-title">guest — -zsh — {cwd}</span>
        </div>
        <div className="term-screen shell-screen" ref={screenRef} onMouseUp={refocus}>
          {lines.map((l, i) => (
            <div className="tl sh-line" key={i}>
              {l}
            </div>
          ))}
          <div className="tl sh-line">
            <Ps1 cwd={cwd} />
            <label htmlFor="sh-in" className="hp">
              Command
            </label>
            <input
              id="sh-in"
              ref={inputRef}
              className="t-input"
              style={{ width: `${Math.max(1, input.length + 0.2)}ch` }}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKey}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
            />
            <span className={`t-cursor${focused ? "" : " is-off"}`} aria-hidden="true" />
          </div>
        </div>
      </section>
    </div>
  );
};

export default Shell;
