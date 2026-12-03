import React, { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import BalloonLink from "./Balloon";
import DigitField from "./DigitField";
import { PROFILE } from "./data";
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
