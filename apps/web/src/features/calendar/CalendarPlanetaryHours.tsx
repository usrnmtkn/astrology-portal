import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Info, X } from "lucide-react";
import { ModalPortal } from "../../components/ModalPortal";
import { calendarReadingPreview } from "../../content/skySunSummaryExcerpt";
import { pointGlyph } from "../../components/charts/chartAssets";
import { calendarLocalDateKey } from "./calendarPhaseLabel";
import type { PlanetarySchedule } from "../../../../../api/_lib/calendar-planetary-planning";

type Hour = PlanetarySchedule["cycles"][number];
type Parent = "current" | "home";
type Panel = Parent | "about" | "planning" | Hour;

// Use text presentation for the same planetary symbol in every hour view.
function hourGlyph(ruler: Hour["ruler"]) {
  const glyph = pointGlyph(ruler) + "\uFE0E";
  return ruler === "Sun" || ruler === "Moon" ? <span className="planetary-luminary">{glyph}</span> : glyph;
}

function timingLabel(heading: string) {
  return heading.replace(/^[🟢🟠]\s*/u, "");
}

function HourReading({ title, body, fold }: { title: string; body: string; fold: boolean }) {
  return <section>{fold ? <details className="planetary-reading">
    <summary><h3>{title}</h3><ChevronRight size={16} aria-hidden="true" /></summary>
    <p>{body}</p>
  </details> : <><h3>{title}</h3><p>{body}</p></>}</section>;
}

function timingCue(events: PlanetarySchedule["aspects"]) {
  const [first, ...more] = events;
  if (!first?.timing) return null;
  const count = more.length;
  return timingLabel(first.timing.heading) + (count ? " · " + count + (count === 1 ? " more aspect" : " more aspects") : "");
}

export function CalendarPlanetaryHours({ date, timeZone, schedule, heading: Heading, showPreview, children }: {
  date: string; timeZone: string; schedule: PlanetarySchedule; heading: "h2" | "h3"; showPreview: boolean; children: ReactNode;
}) {
  const titleId = useId();
  const openerId = useId();
  const [panel, setPanel] = useState<Panel>();
  const [now, setNow] = useState(Date.now);
  const [fromSunrise, setFromSunrise] = useState(false);
  const dragStart = useRef<number | null>(null);
  const [returnTo, setReturnTo] = useState<{ panel: Parent; id: string }>();
  const standalone = window.matchMedia("(display-mode: standalone)").matches
    || ("standalone" in navigator && navigator.standalone === true);
  const { cycles, aspects, readings } = schedule;
  const today = calendarLocalDateKey(new Date(now).toISOString(), timeZone);
  const current = cycles.find(hour => (hour.planetaryDate === date || (today === date && hour.planetaryDate < date))
    && Date.parse(hour.start) <= now && now < Date.parse(hour.end));
  const predawn = current && current.planetaryDate !== date;
  const cycleDate = predawn && !fromSunrise ? current.planetaryDate : date;
  // Extra hours beyond the selected cycle only supply times, not aspect readings.
  const readable = cycles.filter(hour => hour.planetaryDate <= date);
  const hours = readable.filter(hour => hour.planetaryDate === cycleDate);
  const first = hours[0];
  const live = panel === "current" && !!current;
  const home = panel === "home" || (panel === "current" && !current);
  const selected = typeof panel === "object" ? panel : current ?? first;
  const { ruler, display } = selected;
  // The currently running hour and the one being browsed can be on opposite sides of sunset.
  const readingFor = (hour: Hour) => {
    if (hour.ruler !== "Moon" || !readings) return readings?.rulers[hour.ruler];
    const moon = readings.rulers.Moon;
    // The second approved paragraph is explicitly for Monday morning.
    const [general, monday] = moon.schedule.split("\n\n");
    if (hour.period === "night") return { ...moon, schedule: general };
    const day = moon.daytime;
    return day && monday && hour.weekday === "Mon" && hour.time.endsWith("AM")
      ? { ...day, schedule: day.schedule + "\n\n" + monday }
      : day;
  };
  const copy = readingFor(selected);
  const within = (hour: Hour, at: string) => Date.parse(hour.start) <= Date.parse(at) && Date.parse(at) < Date.parse(hour.end);
  const timing = (hour: Hour) => aspects.filter(event => event.timing && Date.parse(event.startsAt) > now && within(hour, event.startsAt));
  const pending = timing(selected);
  // Keep the full aspect reading on the Calendar. A timed contact already has its own label.
  const contacts = aspects.filter(event => (event.involvesRuler || event.timing) && within(selected, event.startsAt));
  const minutesLeft = current && Math.ceil((Date.parse(current.end) - now) / 60000);
  const nextHour = readable.find(hour => hour.start === selected.end);
  const nextRuler = readable.find(hour => hour.ruler === ruler && hour.start > selected.start);

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const countdown = current ? (Date.parse(current.end) - now) % 60000 || 60000 : 60000;
    const delay = aspects.reduce((wait, event) => {
      const until = Date.parse(event.startsAt) - now;
      return (event.timing || event.involvesRuler) && until > 0 ? Math.min(wait, until) : wait;
    }, countdown);
    const timer = window.setTimeout(refresh, delay);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [current, now, aspects]);

  const close = () => setPanel(undefined);
  function openHours() {
    setNow(Date.now());
    setReturnTo(undefined);
    setFromSunrise(false);
    setPanel("current");
  }
  function visit(next: Panel, button?: HTMLButtonElement, focusId?: string) {
    if (button) setReturnTo({ panel: live ? "current" : "home", id: button.id });
    if (next === "current") setFromSunrise(false);
    setPanel(next);
    requestAnimationFrame(() => {
      const title = document.getElementById(titleId);
      title?.closest(".planetary-hours")?.scrollTo(0, 0);
      const target = focusId && document.getElementById(focusId);
      (target || title)?.focus();
    });
  }
  const row = (hour: Hour) => {
    const note = timingCue(timing(hour));
    return <button key={hour.start} type="button" className="planetary-row"
      id={titleId + hour.start} aria-current={current === hour ? "time" : undefined} onClick={e => visit(hour, e.currentTarget)}>
      <span className="planetary-row__disc" aria-hidden="true">{hourGlyph(hour.ruler)}</span>
      <span className="planetary-row__line">
        <strong>{hour.ruler}<span className="sr-only"> hour</span></strong>
        <span className="planetary-row__time">{current === hour && "Now · "}{hour.weekday !== first.weekday && hour.weekday + " "}{hour.range}</span>
      </span>
      <ChevronRight aria-hidden="true" size={16} />
      {note && <span className="planetary-row__note">{note}</span>}
    </button>;
  };
  const start = readable.indexOf(selected) + 1;
  const upcoming = live ? readable.slice(start, start + 3) : [];
  // The calendar opens the reading directly. Only deeper views need a back button.
  const back = home
    ? current && { panel: "current" as const, id: titleId + "schedule" }
    : live ? undefined : returnTo;
  // Only contacts with the current ruler count here. Other sky events stay in the reader.
  const upcomingContacts = current ? aspects.filter(event => (event.involvesRuler || event.timing)
    && Date.parse(event.startsAt) > now && within(current, event.startsAt)) : [];
  const notice = upcomingContacts.find(event => event.timing)?.timing;
  const more = upcomingContacts.length - (notice ? 1 : 0);
  const count = upcomingContacts.length > 1
    ? (notice ? more + (more === 1 ? " more aspect" : " more aspects") : more + " aspects this hour")
    : undefined;
  const preview = showPreview && current
    ? notice ? calendarReadingPreview(notice.body) : readingFor(current)?.preview
    : undefined;
  return <>
    <div className="planetary-day">
      <Heading className="planetary-summary">
        <button id={openerId} type="button" aria-haspopup="dialog" aria-expanded={!!panel} onClick={openHours}
          aria-labelledby={openerId + "label"} aria-describedby={notice || count || preview ? openerId + "summary" : undefined}>
          <span className="planetary-summary__glyph astro-glyph" aria-hidden="true">
            {hourGlyph(current?.ruler ?? first.ruler)}
          </span>
          <span className="planetary-summary__copy" id={openerId + "label"}>
            {!current && <span className="planetary-eyebrow">{first.display.day}</span>}
            <strong className="planetary-summary__title">{current ? "Planetary Hour" : "Planetary Hours"}</strong>
            {current && <span className="planetary-ruler">{current.ruler}</span>}
            {current && <span className="planetary-day__time">
              <span>{current.range}</span> <span>{minutesLeft} min left</span>
            </span>}
          </span>
          <ChevronRight size={16} aria-hidden="true" />
          {(notice || count || preview) && <span className="planetary-summary__detail" id={openerId + "summary"}>
            {(notice || count) && <span className="planetary-notice">
              {notice && <span>{timingLabel(notice.heading)}</span>}
              {count && <>{notice && " · "}<span>{count}</span></>}
            </span>}
            {preview && <span className="planetary-summary__preview">{preview}</span>}
          </span>}
        </button>
      </Heading>
    </div>
    {panel && <ModalPortal className={standalone ? "planetary-overlay is-app" : "planetary-overlay"} panelClassName="planetary-hours"
      titleId={titleId} initialFocusId={titleId} restoreFocusId={openerId} closeOnBackdrop onClose={close}>
      <header className={home ? "planetary-header planetary-index" : "planetary-header"}>
        <div className="planetary-handle" aria-hidden="true"
          onPointerDown={event => { dragStart.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerCancel={() => { dragStart.current = null; }}
          onPointerUp={event => {
            if (dragStart.current !== null && event.clientY - dragStart.current >= 64) close();
            dragStart.current = null;
          }} />
        {back && <button type="button" className="planetary-circle" aria-label={back.panel === "current" ? "Back to current hour" : "Back to planetary hours"}
          onClick={() => visit(back.panel, undefined, back.id)}><ChevronLeft size={20} /></button>}
        <div aria-current={live ? "time" : undefined}>
          <h2 tabIndex={-1} id={titleId}><strong>{live || typeof panel === "object" ? ruler + " hour" : "Planetary Hours"}</strong></h2>
          <span className="planetary-subtitle">{live || typeof panel === "object" ? selected.range : first.display?.day}</span>
        </div>
        {!back && <button className="planetary-circle" type="button" aria-label="Close planetary hours" onClick={close}><X aria-hidden="true" size={18} /></button>}
      </header>
      {home ? <>
        {predawn && <button type="button" className="planetary-cycle" onClick={() => setFromSunrise(value => !value)}>
          {fromSunrise ? "Show current night" : "Show today from sunrise"}
        </button>}
        {[0, 12].map(offset => hours[offset] && <Fragment key={offset}>
          <h3 className="planetary-period">{offset ? "Night · Sunset" : "Day · Sunrise"} {hours[offset].time}</h3>
          <div className="planetary-list">{hours.slice(offset, offset + 12).map(row)}</div>
        </Fragment>)}
        <div className="planetary-footer">
          {children && <button type="button" className="planetary-planning" id={titleId + "daily"} onClick={e => visit("planning", e.currentTarget)}>
            Daily planning <ChevronRight size={16} aria-hidden="true" />
          </button>}
          <button type="button" id={titleId + "info"} className="planetary-circle" aria-label="About planetary hours"
            onClick={e => visit("about", e.currentTarget)}><Info aria-hidden="true" size={19} /></button>
        </div>
      </> : panel === "about" ? <p className="planetary-intro">{readings?.introduction}</p>
        : panel === "planning" ? children
        : <>
          <article className="planetary-writeup" key={selected.start}>
            {pending.length > 0 && <section className="planetary-timing" aria-label={readings.timingTitle}>
              <h3>{readings.timingTitle}</h3>
              <div className="planetary-contacts">
                {contacts.map(event => <h4 className="planetary-aspect" key={event.startsAt + event.title}>
                  {pending.includes(event) ? timingLabel(event.timing!.heading) + " · " + event.title.split(" · ").at(-1) : event.title}
                </h4>)}
              </div>
              {Array.from(new Set(pending.map(event => event.timing!.body))).map(body => <p key={body}>{body}</p>)}
            </section>}
            {copy && <>
              <HourReading title={readings.scheduleTitle} body={copy.schedule} fold={pending.length > 0} />
              <HourReading title={readings.ritualTitle} body={copy.ritual} fold />
            </>}
            {(display?.position || (!pending.length && contacts.length > 0)) && <div className="planetary-row__detail">
              {display?.position && <span>{display.position}</span>}
              {!pending.length && contacts.map(event => <span className="planetary-aspect" key={event.startsAt + event.title}>{event.title}</span>)}
            </div>}
          </article>
          {(upcoming.length > 0 || display?.following || display?.next) && <>
            <h3 className="planetary-period">Up next</h3>
            <div className="planetary-list">
              {upcoming.map(row)}
              <div className="planetary-next">
                {!upcoming.length && display?.following && (nextHour
                  ? <button type="button" onClick={() => visit(nextHour)}>{display.following}<ChevronRight size={16} aria-hidden="true" /></button>
                  : <span>{display.following}</span>)}
                {display?.next && (nextRuler
                  ? <button type="button" id={titleId + "repeat"} onClick={e => visit(nextRuler, live ? e.currentTarget : undefined)}>{display.next}<ChevronRight size={16} aria-hidden="true" /></button>
                  : <span>{display.next}</span>)}
              </div>
            </div>
          </>}
          {live && (
            <button type="button" className="planetary-schedule" id={titleId + "schedule"} onClick={() => visit("home")}>
              View all hours
            </button>
          )}
        </>}
    </ModalPortal>}
  </>;
}
