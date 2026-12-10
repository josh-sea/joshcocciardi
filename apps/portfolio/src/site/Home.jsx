import React from "react";
import { Link } from "react-router-dom";
import headshot from "../assets/josh_headshot.JPG";
import { ALL_PROJECTS, EDUCATION, EXPERIENCE, PROFILE, REELS, STACK } from "./data";
import BalloonLink from "./Balloon";
import Reel from "./Reel";
import { Icon, usePageTitle } from "./ui";

const Home = () => {
  usePageTitle(null);

  return (
    <>
      <section className="section hero">
        <div>
          <span className="eyebrow">
            {PROFILE.role}, {PROFILE.company}
          </span>
          <h1>
            Hi, I'm <em>Josh.</em>
          </h1>
          <p className="hero-lede">
            I enable subscription revenue by integrating with other people's businesses, software tools, and
            platforms. As a <strong>{PROFILE.role}</strong> at {PROFILE.company}, I take new customers from signed
            contracts to live subscriptions. The rest of the time I build apps, tools and games for my family and
            friends, and most of them run right here in the browser!
          </p>
          <div className="hero-actions">
            <Link to="/projects" className="key key--accent">
              See what I've built
            </Link>
            <BalloonLink to="/contact" className="key">
              Get in touch
            </BalloonLink>
          </div>
        </div>
        <div className="photo">
          <img src={headshot} alt="Josh Cocciardi" />
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="stop">
              <b>25%</b>#1E3D6E
            </span>
            <h2>A few favorites</h2>
            <p>Three reels of seven. Pick one, then scroll or pull the lever to turn it.</p>
          </div>
          <Link to="/projects" className="key key--small">
            All {ALL_PROJECTS.length} <Icon name="arrow" size={13} />
          </Link>
        </div>
      </section>
      <Reel reels={REELS} />

      <section className="section section--low">
        <div className="section-head">
          <div>
            <span className="stop">
              <b>50%</b>#8294A8
            </span>
            <h2>Experience</h2>
          </div>
        </div>
        <div className="two-col">
          <div className="card timeline">
            {EXPERIENCE.map((j) => (
              <article className={j.current ? "job now" : "job"} key={j.company}>
                <span className="job-dot" aria-hidden="true" />
                <div>
                <div className="job-head">
                  <h3>
                    {j.company} <span>· {j.role}</span>
                  </h3>
                  <span className={j.current ? "job-when now" : "job-when"}>{j.when}</span>
                </div>
                <p>{j.summary}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="side-stack">
            <div className="card side-card">
              <h3>What I reach for</h3>
              <div className="tags">
                {STACK.map((s) => (
                  <span className="tag" key={s}>
                    {s}
                  </span>
                ))}
              </div>
            </div>
            <div className="card side-card">
              <h3>Education</h3>
              <ul className="edu">
                {EDUCATION.map((e) => (
                  <li key={e.school}>
                    <strong>{e.school}</strong>
                    <span>{e.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="cta">
          <div>
            <span className="stop">
              <b>75%</b>#EBAE7E
            </span>
            <h2>Want to talk?</h2>
            <p>Implementation work, integrations, or something you'd like built.</p>
          </div>
          <div className="cta-actions">
            <BalloonLink to="/contact" className="key key--cmd">
              <b>$</b> ./say-hello
            </BalloonLink>
            <a href={PROFILE.linkedin} className="key key--low" target="_blank" rel="noopener noreferrer">
              LinkedIn
            </a>
          </div>
        </div>
      </section>
    </>
  );
};

export default Home;
