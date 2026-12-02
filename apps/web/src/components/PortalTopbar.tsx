import type { ReactNode, Ref } from "react";
import { BookOpen, CalendarDays, ChevronDown, Moon, User } from "lucide-react";
import { NavigationPill } from "./NavigationPill";

type PortalTopbarProps = {
  skyActive: boolean;
  navigationMode: string | null;
  onHome: () => void;
  onCalendar: () => void;
  onHoroscopes: () => void;
  onGuide: () => void;
  onFriends: () => void;
  pendingFriendRequestCount: number;
  preloadCalendar?: () => void;
  preloadFriends?: () => void;
  showDate: boolean;
  dateOpen: boolean;
  dateRef?: Ref<HTMLButtonElement>;
  dateLabel: string;
  dateAriaLabel: string;
  onDate: () => void;
  dateDialog?: ReactNode;
  profileAvatar?: ReactNode;
  onProfile: () => void;
  preloadProfile?: () => void;
  menuOpen: boolean;
  menuRef?: Ref<HTMLButtonElement>;
  onMenu: () => void;
  menu?: ReactNode;
};

export function PortalTopbar({
  skyActive, navigationMode, onHome, onCalendar, onHoroscopes, onGuide, onFriends, pendingFriendRequestCount,
  preloadCalendar, preloadFriends, showDate, dateOpen, dateRef, dateLabel, dateAriaLabel, onDate, dateDialog,
  profileAvatar, onProfile, preloadProfile, menuOpen, menuRef, onMenu, menu
}: PortalTopbarProps) {
  return (
        <header className="topbar">
          <NavigationPill>
            <button
              className="brand-dot"
              type="button"
              aria-label="Home"
              onClick={onHome}
            >
              <BrandAsterisk size={22} />
            </button>
            <button
              className="brand-word"
              type="button"
              aria-label="TLDR Astro home"
              onClick={onHome}
            >
              <span>TLDR<span className="brand-word__suffix"> Astro</span></span>
            </button>

            <nav className="site-nav" aria-label="Primary navigation">
              <button className={skyActive ? "active" : ""} onClick={onHome}>
                <SkyNavIcon size={18} />
                <span>Sky</span>
              </button>
              <button className={navigationMode === "calendar" ? "active" : ""} type="button" onFocus={preloadCalendar} onPointerEnter={preloadCalendar} onClick={onCalendar}>
                <CalendarDays size={18} aria-hidden="true" />
                <span>Calendar</span>
              </button>
              <button className={navigationMode === "horoscopes" ? "active" : ""} type="button" onClick={onHoroscopes}><Moon size={18} aria-hidden="true" /><span>Horoscopes</span></button>
              <button className={navigationMode === "articles" ? "active" : ""} type="button" onClick={onGuide}><BookOpen size={18} aria-hidden="true" /><span>Guide</span></button>
              {(
                <>
                  <button
                    className={`primary-friends-nav ${navigationMode === "friends" ? "active" : ""}`}
                    type="button"
                    aria-label={`Friends${pendingFriendRequestCount > 0 ? `, ${pendingFriendRequestCount} pending ${pendingFriendRequestCount === 1 ? "request" : "requests"}` : ""}`}
                    onFocus={preloadFriends}
                    onClick={onFriends}
                    onPointerEnter={preloadFriends}
                  >
                    <FriendsNavIcon size={22} />
                    <span>Friends</span>
                    {pendingFriendRequestCount > 0 && (
                      <span className="friends-nav-badge" aria-hidden="true">
                        {pendingFriendRequestCount > 9 ? "9+" : pendingFriendRequestCount}
                      </span>
                    )}
                  </button>
                </>
              )}
            </nav>
          </NavigationPill>

        <div className="topbar-actions">
          {showDate && (
            <button
              className="sky-header-date-button"
              id="header-date-trigger"
              type="button"
              ref={dateRef}
              aria-haspopup="dialog"
              aria-expanded={dateOpen}
              aria-controls="mobile-sky-controls"
              aria-label={dateAriaLabel}
              onClick={onDate}
            >
              <span className="sky-header-date-button__date">{dateLabel}</span>
              <ChevronDown className="sky-header-date-button__chevron" size={16} aria-hidden="true" />
            </button>
          )}
          {dateDialog}
          <button
            className={`topbar-icon profile-nav-button ${navigationMode === "profile" ? "active" : ""}`}
            type="button"
            aria-label="Your profile"
            aria-current={navigationMode === "profile" ? "page" : undefined}
            onFocus={preloadProfile}
            onPointerEnter={preloadProfile}
            onClick={onProfile}
          >
            {profileAvatar ?? <User size={22} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="topbar-icon menu-toggle"
            id="site-menu-toggle"
            ref={menuRef}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-controls="site-overflow-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={onMenu}
          >
            <span className="hamburger-icon" aria-hidden="true">
              <span className="hamburger-line hamburger-line-top" />
              <span className="hamburger-line hamburger-line-middle" />
              <span className="hamburger-line hamburger-line-bottom" />
            </span>
          </button>
          {menu}
        </div>
        </header>
  );
}

export function SkyNavIcon({ size = 18 }: { size?: number }) {
  return (
    <svg aria-hidden="true" fill="none" height={size} viewBox="0 0 24 24" width={size} xmlns="http://www.w3.org/2000/svg">
      <path
        d="M12 3.75 14.35 9.65 20.25 12 14.35 14.35 12 20.25 9.65 14.35 3.75 12 9.65 9.65 12 3.75Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function FriendsNavIcon({ size = 20 }: { size?: number }) {
  return (
    <svg aria-hidden="true" fill="none" height={size} viewBox="0 0 28 18" width={size} xmlns="http://www.w3.org/2000/svg">
      <circle cx="10" cy="9" r="6.25" stroke="currentColor" strokeWidth="2" />
      <circle cx="18" cy="9" r="6.25" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function BrandAsterisk({ size = 28 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g stroke="currentColor" strokeWidth="13" strokeLinecap="round">
        <line x1="50" y1="87" x2="50" y2="13" />
        <line x1="82.04" y1="68.5" x2="17.96" y2="31.5" />
        <line x1="82.04" y1="31.5" x2="17.96" y2="68.5" />
      </g>
    </svg>
  );
}
