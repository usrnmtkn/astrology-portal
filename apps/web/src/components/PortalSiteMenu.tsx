import { BookOpen, CalendarDays, Moon, Settings, User } from "lucide-react";
import type { ComponentProps } from "react";
import { FriendsNavIcon, SkyNavIcon } from "./PortalTopbar";
import { SiteMenuSheet } from "./SiteMenuSheet";

export type PortalMenuAction = "home" | "calendar" | "horoscopes" | "guide" | "profile" | "friends" | "learn" | "account" | "settings" | "login" | "create";

type PortalSiteMenuProps = Omit<ComponentProps<typeof SiteMenuSheet>, "children" | "restoreFocusId"> & {
  skyActive: boolean;
  navigationMode: string | null;
  hasProfile: boolean;
  showAuth: boolean;
  pendingFriendRequestCount: number;
  onSelect: (action: PortalMenuAction) => void;
  preloadCalendar?: () => void;
  preloadProfile?: () => void;
  preloadFriends?: () => void;
  preloadLearn?: () => void;
};

export function PortalSiteMenu({
  skyActive, navigationMode, hasProfile, showAuth, pendingFriendRequestCount, onSelect,
  preloadCalendar, preloadProfile, preloadFriends, preloadLearn, onClose, ...sheet
}: PortalSiteMenuProps) {
  function select(action: PortalMenuAction) {
    onSelect(action);
    onClose();
  }
  return (
    <SiteMenuSheet {...sheet} onClose={onClose} restoreFocusId="site-menu-toggle">
      <div className="site-menu" id="site-overflow-menu" role="menu" aria-label="Site menu">
              <button
                className={skyActive ? "active" : ""}
                type="button"
                role="menuitem"
                onClick={() => select("home")}
              >
                <SkyNavIcon size={20} />
                <span>Sky</span>
              </button>
              <button
                className={navigationMode === "calendar" ? "active" : ""}
                type="button"
                role="menuitem"
                onFocus={preloadCalendar}
                onPointerEnter={preloadCalendar}
                onClick={() => select("calendar")}
              >
                <CalendarDays size={20} aria-hidden="true" />
                <span>Calendar</span>
              </button>
              <button type="button" role="menuitem" className={navigationMode === "horoscopes" ? "active" : ""} onClick={() => select("horoscopes")}><Moon size={20} aria-hidden="true" /><span>Horoscopes</span></button>
              <button className={navigationMode === "articles" ? "active" : ""} type="button" role="menuitem" onClick={() => select("guide")}><BookOpen size={20} aria-hidden="true" /><span>Guide</span></button>
              {(
                <>
                  <button
                    className={navigationMode === "profile" ? "active" : ""}
                    type="button"
                    role="menuitem"
                    onFocus={preloadProfile}
                    onClick={() => select("profile")}
                    onPointerEnter={preloadProfile}
                  >
                    <SmileNavIcon />
                    <span>You</span>
                  </button>
                  <button
                    className={`site-menu-friends ${navigationMode === "friends" ? "active" : ""}`}
                    type="button"
                    role="menuitem"
                    aria-label={`Friends${pendingFriendRequestCount > 0 ? `, ${pendingFriendRequestCount} pending ${pendingFriendRequestCount === 1 ? "request" : "requests"}` : ""}`}
                    onFocus={preloadFriends}
                    onClick={() => select("friends")}
                    onPointerEnter={preloadFriends}
                  >
                    <FriendsNavIcon size={22} />
                    <span>Friends</span>
                    {pendingFriendRequestCount > 0 && (
                      <span className="friends-nav-badge friends-nav-badge-menu" aria-hidden="true">
                        {pendingFriendRequestCount > 9 ? "9+" : pendingFriendRequestCount}
                      </span>
                    )}
                  </button>
                </>
              )}
              <button
                className={navigationMode === "learn" ? "active" : ""}
                type="button"
                role="menuitem"
                onFocus={preloadLearn}
                onPointerEnter={preloadLearn}
                onClick={() => select("learn")}
              >
                <BookOpen size={20} aria-hidden="true" />
                <span>Learn</span>
              </button>
              {hasProfile && (
                <button className={navigationMode === "account" ? "active" : ""} type="button" role="menuitem" onClick={() => select("account")}>
                  <User size={20} aria-hidden="true" />
                  <span>Account</span>
                </button>
              )}
              <button className={navigationMode === "settings" ? "active" : ""} type="button" role="menuitem" onClick={() => select("settings")}>
                <Settings size={20} aria-hidden="true" />
                <span>Settings</span>
              </button>
              {showAuth && (
                <div className="site-menu-auth" aria-label="Account actions">
                  <button
                    className="site-menu-join"
                    type="button"
                    role="menuitem"
                    onClick={() => select("create")}
                  >
                    Join tldr astro
                  </button>
                  <button
                    className="site-menu-login"
                    type="button"
                    role="menuitem"
                    onClick={() => select("login")}
                  >
                    Login
                  </button>
                </div>
              )}
            </div>
    </SiteMenuSheet>
  );
}

function SmileNavIcon({ size = 18 }: { size?: number }) {
  return (
    <svg aria-hidden="true" fill="none" height={size} viewBox="0 0 24 24" width={size} xmlns="http://www.w3.org/2000/svg">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
      <path d="M8.5 14q3.5 3 7 0" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
      <path d="M9.5 10h.01" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
      <path d="M14.5 10h.01" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
    </svg>
  );
}
