import { Fragment, useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Moon, Sun, X } from "lucide-react";
import { ModalPortal } from "../../components/ModalPortal";
import { FormattedText } from "../../components/FormattedProse";
import { AspectBadge } from "../../components/charts/AspectBadge";
import { pointGlyph } from "../../components/charts/chartAssets";
import { calendarLocalDateKey } from "./calendarPhaseLabel";
import type { PlanetarySchedule } from "../../../../../api/_lib/calendar-planetary-planning";

type Hour = PlanetarySchedule["cycles"][number];

function localStart(hour: Hour, other: Hour) {
  const day = other.weekday !== hour.weekday ? other.weekday + " " : "";
  return day + other.time + (other.zone !== hour.zone ? " " + other.zone : "");
}

function HourTags({ labels, remaining }: { labels: string[]; remaining?: number }) {
  if (!remaining && !labels.length) return null;
  return <span className="planetary-tags">
    {remaining && <span className="planetary-tags__now">Now · {remaining} min left</span>}
    {labels.map(label => <span key={label}>{label}</span>)}
  </span>;
}

function HourGroup({ hours, schedule, current, now, location, visible, onToggle }: {
  hours: Hour[]; schedule: PlanetarySchedule; current?: Hour; now: number;
  location: string; visible: boolean; onToggle: () => void;
}) {
  const rowsId = useId();
  const [showEarlier, setShowEarlier] = useState(false);
  const [expanded, setExpanded] = useState<string | null>();
  const day = hours[0].period === "day";
  const earlier = current ? Math.max(0, hours.indexOf(current)) : 0;
  return <section className="planetary-group">
    <h3>
      <button type="button" className="planetary-group__heading" aria-expanded={visible} aria-controls={rowsId} onClick={onToggle}>
        {day ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        <span className="planetary-group__label">{day ? "Day" : "Night"}</span>
        <span className="planetary-group__time">{day ? "Sunrise" : "Sunset"} {hours[0].time}</span>
        <span className="planetary-group__toggle"><ChevronDown size={20} aria-hidden="true" /></span>
      </button>
    </h3>
    <div className="planetary-group__rows" id={rowsId} hidden={!visible}>
      {visible && earlier > 0 && <button type="button" className="planetary-earlier"
        aria-expanded={showEarlier} onClick={() => setShowEarlier(value => !value)}>
        <span className="planetary-earlier__glyphs" aria-hidden="true">
          {hours.slice(0, Math.min(3, earlier)).map(hour => <span key={hour.start}>{pointGlyph(hour.ruler)}</span>)}
        </span>
        {showEarlier ? "Hide" : "Show"} {earlier} earlier {earlier === 1 ? "hour" : "hours"}
      </button>}
      {visible && hours.slice(showEarlier ? 0 : earlier).map(hour => {
        const active = hour === current;
        const open = expanded === undefined ? active : expanded === hour.start;
        const remaining = active ? Math.ceil((Date.parse(hour.end) - now) / 60000) : undefined;
        const next = schedule.cycles.find(other => other.start > hour.start && other.ruler === hour.ruler);
        const following = schedule.cycles.find(other => other.start === hour.end);
        const aspects = schedule.aspects.filter(event => {
          const at = Date.parse(event.startsAt);
          return at >= Date.parse(hour.start) && at < Date.parse(hour.end);
        });
        const copy = schedule.readings?.rulers[hour.ruler];
        const readingId = rowsId + "-" + hour.start;
        // The timing paragraphs say the aspect is still forming. The factual
        // label and the full, separate Calendar reading remain after the peak.
        const upcoming = aspects.filter(event => event.timing && Date.parse(event.startsAt) > now);
        return <div key={hour.start} className="planetary-entry">
          <button type="button" className="planetary-row" aria-expanded={open}
            aria-controls={open && copy ? readingId : undefined}
            aria-current={active ? "time" : undefined} onClick={() => setExpanded(open ? null : hour.start)}>
            <span className="planetary-row__disc" aria-hidden="true">{pointGlyph(hour.ruler)}</span>
            <span className="planetary-row__heading">
              <strong>{hour.ruler} hour</strong>
              <span className="planetary-row__time">{hour.range}</span>
            </span>
            <ChevronDown aria-hidden="true" />
            <HourTags labels={schedule.activities[hour.ruler]} remaining={remaining} />
            {open && hour.startSign && <span className="planetary-row__reading">{hour.ruler} in {hour.startSign} at {hour.time}</span>}
            {aspects.map(({ aspect, title, startsAt, body }) => <Fragment key={title + startsAt}>
              <span className="planetary-row__aspect">
                <AspectBadge aspect={aspect} />
                <span>{title}</span>
              </span>
              {open && body && <span className="planetary-row__reading"><FormattedText text={body} /></span>}
            </Fragment>)}
            {open && <span className="planetary-row__detail">
              <span>{day ? "Day" : "Night"} hour {hours.indexOf(hour) + 1} of 12 · {Math.round((Date.parse(hour.end) - Date.parse(hour.start)) / 60000)} min</span>
              <span>{location} · {hour.zone}</span>
              {following && <span className="planetary-row__next">{following.ruler} hour follows · {localStart(hour, following)}</span>}
              {next && <span>Next {hour.ruler} hour · {localStart(hour, next)}</span>}
            </span>}
          </button>
          {open && copy && <div id={readingId} className="planetary-writeup">
            <h4>{schedule.readings.scheduleTitle}</h4>
            <p>{copy.schedule}</p>
            <h4>{schedule.readings.ritualTitle}</h4>
            <p>{copy.ritual}</p>
            {upcoming.length > 0 && <>
              <h4>{schedule.readings.timingTitle}</h4>
              {upcoming.map(event => <Fragment key={event.title + event.startsAt}>
                <h5>{event.timing!.heading}</h5>
                <p>{event.timing!.body}</p>
              </Fragment>)}
            </>}
          </div>}
        </div>;
      })}
    </div>
  </section>;
}

export function CalendarPlanetaryHours({ date, timeZone, location, schedule, heading: Heading }: {
  date: string; timeZone: string; location: string; schedule: PlanetarySchedule; heading: "h2" | "h3";
}) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<Hour["period"] | null>();
  const [now, setNow] = useState(Date.now);
  const [fromSunrise, setFromSunrise] = useState(false);
  const dragStart = useRef<number | null>(null);
  const standalone = window.matchMedia("(display-mode: standalone)").matches
    || ("standalone" in navigator && navigator.standalone === true);
  const today = calendarLocalDateKey(new Date(now).toISOString(), timeZone);
  const current = schedule.cycles.find(hour => (hour.planetaryDate === date || (today === date && hour.planetaryDate < date))
    && Date.parse(hour.start) <= now && now < Date.parse(hour.end));
  const predawn = current && current.planetaryDate !== date;
  const cycleDate = predawn && !fromSunrise ? current.planetaryDate : date;
  const activePeriod = current?.planetaryDate === cycleDate ? current.period : "day";
  const visiblePeriod = selectedPeriod === undefined ? activePeriod : selectedPeriod;
  const hours = schedule.cycles.filter(hour => hour.planetaryDate === cycleDate);
  const first = hours[0];
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(Date.parse(first.start));

  useEffect(() => {
    // Tick at the countdown boundary, including unequal hours and sunrise.
    const refresh = () => setNow(Date.now());
    const countdown = current ? (Date.parse(current.end) - now) % 60000 || 60000 : 60000;
    const delay = schedule.aspects.reduce((wait, event) => {
      const until = Date.parse(event.startsAt) - now;
      return event.timing && until > 0 ? Math.min(wait, until) : wait;
    }, countdown);
    const timer = window.setTimeout(refresh, delay);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [current, now, schedule.aspects]);

  return <>
    <Heading className="planetary-summary">
      <button type="button" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { setNow(Date.now()); setSelectedPeriod(undefined); setFromSunrise(false); setOpen(true); }}>
        <span className="planetary-summary__glyph" aria-hidden="true">{pointGlyph(current?.ruler ?? first.ruler)}</span>
        <span className="planetary-summary__copy">
          <span className="planetary-eyebrow">{current ? "Planetary Hour" : `${weekday}, ${first.ruler} day`}</span>
          <span className="planetary-summary__title"><strong>{current ? `${current.ruler} hour` : "Planetary hours"}</strong></span>
          {current && <HourTags labels={schedule.activities[current.ruler]} />}
        </span>
        <ChevronRight aria-hidden="true" />
      </button>
    </Heading>
    {open && <ModalPortal className={standalone ? "planetary-overlay is-app" : "planetary-overlay"} panelClassName="planetary-hours"
      titleId={titleId} initialFocusId={titleId} closeOnBackdrop onClose={() => setOpen(false)}>
      <header className="planetary-header">
        <div className="planetary-handle" aria-hidden="true"
          onPointerDown={event => { dragStart.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerCancel={() => { dragStart.current = null; }}
          onPointerUp={event => {
            if (dragStart.current !== null && event.clientY - dragStart.current >= 64) setOpen(false);
            dragStart.current = null;
          }} />
        <h2 tabIndex={-1} id={titleId}><strong>Planetary Hours</strong></h2>
        <div className="planetary-subtitle">{weekday}, {first.ruler} day</div>
        <button className="modal-close" type="button" aria-label="Close planetary hours" onClick={() => setOpen(false)}>
          <X aria-hidden="true" size={18} />
        </button>
      </header>
      {schedule.readings?.introduction && <p className="planetary-intro">{schedule.readings.introduction}</p>}
      {predawn && <button className="planetary-cycle" type="button" onClick={() => {
        setSelectedPeriod(undefined);
        setFromSunrise(value => !value);
      }}>
        {fromSunrise ? "Show current night" : "Show today from sunrise"}
      </button>}
      {(["day", "night"] as const).map(period => <HourGroup key={cycleDate + period}
        hours={hours.filter(hour => hour.period === period)} schedule={schedule} current={current}
        now={now} location={location} visible={visiblePeriod === period}
        onToggle={() => setSelectedPeriod(visiblePeriod === period ? null : period)} />)}
    </ModalPortal>}
  </>;
}
