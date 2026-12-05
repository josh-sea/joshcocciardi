import React, { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import BalloonLink from "./Balloon";
import DigitField from "./DigitField";
import { PROFILE } from "./data";
import { cycleTheme, useTheme } from "./theme";
import "./site.css";

// Home and Contact run the whole dusk gradient; longer pages stop at the mist
// stop so their text stays readable, and the footer carries the sunset.
const FULL_GRADIENT = ["/", "/contact"];

const ScrollToTop = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
};

// The header's theme key: system → dusk → dark → system.
const LABEL = { system: "Theme: following your device", dusk: "Theme: dusk", dark: "Theme: dark" };
const NEXT_LABEL = { system: "dusk", dusk: "dark", dark: "your device" };

const ThemeIcon = ({ choice }) => {
  const p = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
  if (choice === "dark")
    return (
      <svg {...p}>
        <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
      </svg>
    );
  if (choice === "dusk")
    return (
      <svg {...p}>
        <path d="M5 17a7 7 0 0 1 14 0" />
        <path d="M2 17h20M5 21h14M12 3v3M4.2 8.2l2 2M19.8 8.2l-2 2" />
      </svg>
    );
  return (
    <svg {...p}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
      <path d="M12 6.5v7a3.5 3.5 0 0 0 0-7z" fill="currentColor" stroke="none" />
    </svg>
  );
};

const ThemeKey = () => {
  const { choice } = useTheme();
  return (
    <button
      type="button"
      className="theme-key"
      onClick={cycleTheme}
      aria-label={`${LABEL[choice]}. Switch to ${NEXT_LABEL[choice]}.`}
      title={`${LABEL[choice]} (click for ${NEXT_LABEL[choice]})`}
    >
      <ThemeIcon choice={choice} />
    </button>
  );
};

const Layout = () => {
  const { pathname } = useLocation();
  const full = FULL_GRADIENT.includes(pathname);

  return (
    <div className={`site${full ? " site--full" : ""}`}>
      <DigitField />
      <ScrollToTop />
      <header className="site-header">
        <div className="wrap">
          <Link to="/" className="brand">
            Josh<span className="brand-long"> Cocciardi</span>
          </Link>
          <div className="header-right">
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end className={({ isActive }) => `nav-link${isActive ? " on" : ""}`}>
              Home
            </NavLink>
            <BalloonLink
              to="/contact"
              className={`nav-link${pathname === "/contact" ? " on" : ""}`}
              aria-current={pathname === "/contact" ? "page" : undefined}
            >
              Contact
            </BalloonLink>
          </nav>
          <ThemeKey />
          </div>
        </div>
      </header>

      <main className="site-main">
        <div className="wrap">
          <Outlet />
        </div>
      </main>

      <footer className="site-footer">
        <div className="wrap">
          <span>
            <span className="hexmark">
              <b>100%</b> #E66C27 ·{" "}
            </span>
            © {new Date().getFullYear()} {PROFILE.name}. No trackers on this site.
          </span>
          <div className="footer-links">
            <BalloonLink className="key key--small key--low" to="/contact">
              Email
            </BalloonLink>
            <a className="key key--small key--low" href={PROFILE.linkedin} target="_blank" rel="noopener noreferrer">
              LinkedIn
            </a>
            <a className="key key--small key--low" href={PROFILE.github} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Layout;
