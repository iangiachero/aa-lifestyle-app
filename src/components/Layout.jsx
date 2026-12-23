//src/components/Layout.jsx
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { createPageUrl } from '../utils';
import { Home, Calendar, CheckSquare, Heart, User } from 'lucide-react';
import PWAInstallBanner from './PWAInstallBanner';
import { useAuth } from '../context/AuthContext';
import { useModal } from '../context/ModalContext';
import { usePWAInstallBanner } from '../hooks/usePWAInstallBanner';
import { Keyboard } from '@capacitor/keyboard';
import { isNativeApp } from '../lib/platform';

const TEXT_FIELD = 'input, textarea, [contenteditable="true"]';

// Last tap inside a text field, measured from the field's own top edge.
let lastFieldTap = null;
// The field written in since that tap: the caret has moved on from there.
let writtenIn = null;

// Bring the field being typed in into the middle of the space left above the
// keyboard, by moving its own scroll container only. scrollIntoView also
// scrolls the document when the container can't move far enough (a field at
// the top of a sheet), and on iOS that drags any sticky header in a fixed
// sheet down over the form. The app shell is fixed, so the document itself
// never has to move.
function revealFocusedField() {
  const el = document.activeElement;
  if (!el?.matches?.(TEXT_FIELD)) return;
  let box = el.parentElement;
  while (box && box !== document.body) {
    const oy = getComputedStyle(box).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight) break;
    // A sheet with nothing to scroll: past it there is only the page behind,
    // and that moved away without bringing the field any closer.
    if (getComputedStyle(box).position === 'fixed') return;
    box = box.parentElement;
  }
  if (!box || box === document.body) return;
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  let target = r.top + r.height / 2;
  // The note editor is taller than the space above the keyboard, so centering
  // it pushed its first lines off the top. What matters there is the caret:
  // it sits on the tapped line, or on the first one if focus came from code.
  // Once something is written iOS follows it by itself, and going back to the
  // tapped line took the one being written out of sight.
  if (r.height > b.height * 0.8) {
    if (writtenIn === el) return;
    target = r.top + (lastFieldTap?.el === el ? lastFieldTap.y : 0);
  }
  box.scrollBy({ top: target - (b.top + b.height / 2), behavior: 'smooth' });
}

export default function Layout({ children, currentPageName }) {
  const { userProfile } = useAuth();
  const { isAnyModalOpen } = useModal();
  const { showBanner } = usePWAInstallBanner();
  // The native iOS app counts as standalone: WKWebView never matches
  // display-mode: standalone, which left native pages with no top safe-area
  // padding (content under the notch) and showed the PWA install banner.
  const [isStandalone, setIsStandalone] = useState(() =>
    isNativeApp() || window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true
  );
  const mainRef = useRef(null);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [currentPageName]);

  const clampScroll = useCallback((e) => {
    const el = e.currentTarget ?? e.target;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (el.scrollTop < 0) {
      el.scrollTop = 0;
    } else if (el.scrollTop > maxScroll) {
      el.scrollTop = maxScroll;
    }
  }, []);

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    el.addEventListener('scroll', clampScroll, { passive: true });
    return () => el.removeEventListener('scroll', clampScroll);
  }, [clampScroll]);

  useEffect(() => {
    const mq = window.matchMedia('(display-mode: standalone)');
    const handler = (e) => setIsStandalone(isNativeApp() || e.matches || window.navigator.standalone === true);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Keyboard avoidance for iOS (and Android) standalone PWA.
  // On iOS the on-screen keyboard shrinks the visual viewport but NOT the
  // layout viewport, so `fixed` bottom sheets stay pinned behind the keyboard
  // and the caret desyncs ("cursor above the bar until you re-tap"). We publish
  // the keyboard height as --kb-height, flag <body> with .keyboard-open (CSS
  // then lifts the sheets and hides the nav), and keep the layout viewport
  // pinned to the top so the caret stays aligned with its field.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const onFieldTap = (e) => {
      const el = e.target.closest?.(TEXT_FIELD);
      // A tap elsewhere leaves the caret where it is.
      if (!el) return;
      lastFieldTap = { el, y: e.clientY - el.getBoundingClientRect().top };
      writtenIn = null;
    };
    const onWrite = (e) => { writtenIn = e.target; };
    document.addEventListener('pointerdown', onFieldTap, true);
    document.addEventListener('input', onWrite, true);
    return () => {
      document.removeEventListener('pointerdown', onFieldTap, true);
      document.removeEventListener('input', onWrite, true);
    };
  }, []);
  useEffect(() => {
    // In the native app Capacitor's Keyboard plugin owns resizing, and the
    // visualViewport measurement below doesn't see the keyboard reliably: the
    // Create Workout sheet stayed behind it, and the re-measure on every tap
    // could clear keyboard state mid-typing. The plugin's own events report
    // the real height, so native uses those exclusively.
    if (isNativeApp()) {
      const setNativeKeyboard = (kb) => {
        const open = kb > 80;
        document.documentElement.style.setProperty('--kb-height', `${open ? kb : 0}px`);
        document.body.classList.toggle('keyboard-open', open);
        setKeyboardOpen(open);
        // iOS scrolls the page to reveal the focused field; undo it, since
        // nothing in the fixed app shell needs the page moved.
        if (open && window.scrollY !== 0) window.scrollTo(0, 0);
        // The room above the keyboard has only now changed. A fixed delay after
        // focus was a guess: whenever the keyboard came up later than that, the
        // field was centered in the old, taller space and ended up covered.
        if (open) requestAnimationFrame(revealFocusedField);
      };
      const settle = () => {
        revealFocusedField();
        if (window.scrollY !== 0) window.scrollTo(0, 0);
      };
      const onNativeFocusIn = (e) => {
        if (!e.target?.matches?.(TEXT_FIELD)) return;
        // Going from one field to the next leaves the keyboard up and fires no
        // keyboard event, so the move is handled here.
        if (document.body.classList.contains('keyboard-open')) requestAnimationFrame(revealFocusedField);
        setTimeout(settle, 320);
      };
      document.addEventListener('focusin', onNativeFocusIn);

      // addListener returns a real promise (not the plugin proxy), so .then is safe.
      let disposed = false;
      const handles = [];
      const keep = (h) => (disposed ? h.remove() : handles.push(h));
      Keyboard.addListener('keyboardWillShow', (info) => setNativeKeyboard(info?.keyboardHeight ?? 0)).then(keep).catch(() => {});
      Keyboard.addListener('keyboardWillHide', () => setNativeKeyboard(0)).then(keep).catch(() => {});
      Keyboard.addListener('keyboardDidShow', settle).then(keep).catch(() => {});
      Keyboard.addListener('keyboardDidHide', () => {
        if (window.scrollY !== 0) window.scrollTo(0, 0);
      }).then(keep).catch(() => {});

      return () => {
        disposed = true;
        handles.forEach((h) => h.remove());
        document.removeEventListener('focusin', onNativeFocusIn);
        document.body.classList.remove('keyboard-open');
        document.documentElement.style.removeProperty('--kb-height');
      };
    }

    const vv = window.visualViewport;
    if (!vv) return;
    let raf = 0;
    let shownHeight = 0;
    let shownWidth = window.innerWidth;
    const revealSoon = () => setTimeout(() => {
      if (document.body.classList.contains('keyboard-open')) revealFocusedField();
    }, 320);
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        const open = kb > 80;
        document.documentElement.style.setProperty('--kb-height', `${kb}px`);
        document.body.classList.toggle('keyboard-open', open);
        setKeyboardOpen(open);
        if (open && window.scrollY !== 0) window.scrollTo(0, 0);
        // Turned on its side the phone has a lower keyboard, but less room too.
        if (window.innerWidth !== shownWidth) {
          shownWidth = window.innerWidth;
          shownHeight = 0;
          revealSoon();
        }
        // Only when it covers more than before. Dragging the page lowers kb for
        // a moment, and answering to that as well pulled the sheet back to the
        // field each time one scrolled down to reach Save.
        if (open && kb > shownHeight) revealFocusedField();
        shownHeight = open ? Math.max(shownHeight, kb) : 0;
      });
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();

    // Going from one field to the next leaves the keyboard up and fires no
    // resize, so the move is handled here.
    const onFocusIn = (e) => {
      if (e.target?.matches?.(TEXT_FIELD)) revealSoon();
    };
    document.addEventListener('focusin', onFocusIn);

    // Failsafe: iOS sometimes skips the visualViewport resize when the
    // keyboard closes, which would leave keyboard-open (and its padding)
    // stuck on — e.g. wedging pickers/sheets. When focus leaves all text
    // fields, clear the keyboard state explicitly.
    const onFocusOut = () => {
      setTimeout(() => {
        const active = document.activeElement;
        const stillTyping = active && active.matches?.(TEXT_FIELD);
        if (!stillTyping) {
          shownHeight = 0;
          document.documentElement.style.setProperty('--kb-height', '0px');
          document.body.classList.remove('keyboard-open');
          setKeyboardOpen(false);
        }
      }, 250);
    };
    document.addEventListener('focusout', onFocusOut);

    // Self-healing: on any tap, re-derive keyboard state from the
    // visualViewport (source of truth). Even if every focus/resize event
    // was missed, the first touch anywhere un-wedges the UI.
    const onPointerDown = () => update();
    document.addEventListener('pointerdown', onPointerDown, true);

    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('pointerdown', onPointerDown, true);
      cancelAnimationFrame(raf);
      document.body.classList.remove('keyboard-open');
      document.documentElement.style.removeProperty('--kb-height');
    };
  }, []);

  const themeColors = {
    gold: {
      accent: '#B8955A',
      accentLight: 'rgba(184, 149, 90, 0.15)',
      accentVeryLight: 'rgba(184, 149, 90, 0.06)',
      bg: '#F3E8D8',
      bgGradient: '#E8D8C2',
      text: '#000000',
      textLight: '#5D5449',
      card: '#FFFFFF',
      border: 'rgba(184, 149, 90, 0.20)',
      logoFilter: 'brightness(0) saturate(100%) invert(60%) sepia(30%) saturate(520%) hue-rotate(6deg) brightness(88%) contrast(90%)'
    },
    champagne: {
      accent: '#C9A052',
      accentLight: 'rgba(201, 160, 82, 0.15)',
      accentVeryLight: 'rgba(201, 160, 82, 0.06)',
      bg: '#FFFCF7',
      bgGradient: '#FFF9F0',
      text: '#000000',
      textLight: '#5D5449',
      card: '#FFFFFF',
      border: 'rgba(201, 160, 82, 0.20)',
      logoFilter: 'brightness(0) saturate(100%) invert(62%) sepia(48%) saturate(458%) hue-rotate(2deg) brightness(92%) contrast(90%)'
    },
    blush: {
      accent: '#D49FA4',
      accentLight: 'rgba(212, 159, 164, 0.15)',
      accentVeryLight: 'rgba(212, 159, 164, 0.06)',
      bg: '#FFFAFB',
      bgGradient: '#FFF5F7',
      text: '#000000',
      textLight: '#5D5449',
      card: '#FFFFFF',
      border: 'rgba(212, 159, 164, 0.20)',
      logoFilter: 'brightness(0) saturate(100%) invert(70%) sepia(18%) saturate(450%) hue-rotate(300deg) brightness(95%) contrast(88%)'
    },
    slate: {
      accent: '#4A5B6D',
      accentLight: 'rgba(74, 91, 109, 0.15)',
      accentVeryLight: 'rgba(74, 91, 109, 0.06)',
      bg: '#FAFBFC',
      bgGradient: '#F5F7F9',
      text: '#1A1D23',
      textLight: '#4A5568',
      card: '#FFFFFF',
      border: 'rgba(74, 91, 109, 0.20)',
      logoFilter: 'brightness(0) saturate(100%) invert(38%) sepia(18%) saturate(650%) hue-rotate(172deg) brightness(90%) contrast(92%)'
    },
    earth: {
      accent: '#7A6D5E',
      accentLight: 'rgba(122, 109, 94, 0.15)',
      accentVeryLight: 'rgba(122, 109, 94, 0.06)',
      bg: '#FAFAF8',
      bgGradient: '#F6F5F2',
      text: '#000000',
      textLight: '#5D5449',
      card: '#FFFFFF',
      border: 'rgba(122, 109, 94, 0.20)',
      logoFilter: 'brightness(0) saturate(100%) invert(48%) sepia(12%) saturate(540%) hue-rotate(355deg) brightness(88%) contrast(88%)'
    },
  };

  const currentTheme = themeColors.gold;

  const isOnboarding = currentPageName === 'Onboarding';
  const isLogin = currentPageName === 'Login';
  const isSplash = currentPageName === 'Splash';
  const showNav = !isOnboarding && !isLogin && !isSplash && currentPageName !== 'Settings';

  const effectiveTheme = (isOnboarding || isLogin || isSplash) ? themeColors.gold : currentTheme;

  const navItems = [
    { name: 'Tasks', icon: CheckSquare, page: 'Tasks' },
    { name: 'Calendar', icon: Calendar, page: 'CalendarPage' },
    { name: 'Home', icon: Home, page: 'Home' },
    { name: 'Lifestyle', icon: Heart, page: 'Lifestyle' },
    { name: 'Profile', icon: User, page: 'Profile' },
  ];

  React.useEffect(() => {
    document.body.classList.add('app-mode');
    return () => document.body.classList.remove('app-mode');
  }, []);

  const isAuthPage = isOnboarding || isLogin || isSplash;

  const mainPaddingTop = !isAuthPage && showBanner && !isStandalone
    ? 'calc(44px + env(safe-area-inset-top, 0px))'
    : isStandalone
      ? 'env(safe-area-inset-top, 0px)'
      : undefined;

  return (
    // Login and onboarding share this fixed shell too. They used to scroll the
    // document instead, which the keyboard code above keeps pinned at the top,
    // so the password fields stayed behind the keyboard.
    <div
      data-app-shell
      className="fixed inset-0 overflow-hidden"
      style={{
        background: 'var(--app-bg)',
        color: 'var(--app-text)',
        '--accent-color': effectiveTheme.accent,
        '--bg-color': 'var(--app-bg)',
        '--text-color': 'var(--app-text)',
        maxWidth: '100vw',
      }}
    >
      <style>{`
        :root {
          --accent: ${effectiveTheme.accent};
          --accent-light: ${effectiveTheme.accentLight};
          --accent-very-light: ${effectiveTheme.accentVeryLight};
          --bg: var(--app-bg);
          --bg-gradient: var(--app-bg);
          --text: var(--app-text);
          --text-light: var(--app-text-2);
          --card-bg: var(--app-bg);
          --border: ${effectiveTheme.border};
          --logo-filter: ${effectiveTheme.logoFilter};
        }

        .theme-logo {
          filter: ${effectiveTheme.logoFilter};
        }

        .font-serif {
          font-family: 'Cormorant Garamond', Georgia, serif;
        }

        .font-sans {
          font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        }

        body {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-weight: 400;
          letter-spacing: 0.01em;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
          background: var(--app-bg) !important;
        }

        input, textarea, select {
          font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
          letter-spacing: 0;
        }

        h1, h2, h3, h4, h5, h6 {
          font-family: 'Cormorant Garamond', Georgia, serif;
        }

        .accent-text {
          color: var(--accent) !important;
        }

        .accent-bg {
          background-color: var(--accent) !important;
        }

        .accent-border {
          border-color: var(--border) !important;
        }

        .accent-gradient {
          background: linear-gradient(135deg, var(--accent) 0%, var(--accent) 100%) !important;
        }

        .card-luxury {
          background: var(--card-bg);
          border-radius: 16px;
          box-shadow: 0 2px 12px rgba(0,0,0,0.06);
          border: 1px solid var(--border);
        }

        .btn-gold {
          background: linear-gradient(135deg, var(--accent) 0%, var(--accent) 100%);
          color: white;
          border-radius: 12px;
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-weight: 400;
          letter-spacing: 0.04em;
          transition: all 0.2s ease;
        }

        .btn-gold:hover {
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        }

        button, [role="tab"], [role="button"] {
          font-family: 'Cormorant Garamond', Georgia, serif !important;
          font-weight: 400 !important;
          letter-spacing: 0.04em !important;
        }
      `}</style>

      {!isAuthPage && !isStandalone && <PWAInstallBanner />}

      <main
        ref={mainRef}
        className={currentPageName === 'CalendarPage' ? 'h-full overflow-hidden relative' : 'h-full overflow-y-auto scrollbar-hide relative'}
        style={{
          zIndex: 2,
          paddingTop: mainPaddingTop,
          // Whatever is scrolled into view stops above the nav, not behind it.
          scrollPaddingBottom: showNav ? 'calc(7rem + env(safe-area-inset-bottom, 0px))' : undefined,
          overscrollBehavior: 'none',
          overscrollBehaviorY: 'none',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div
          className={isAuthPage ? 'min-h-full grid grid-cols-1' : (currentPageName === 'CalendarPage' ? 'h-full' : '')}
          style={!isAuthPage && currentPageName !== 'CalendarPage' ? { paddingBottom: 'calc(9rem + env(safe-area-inset-bottom, 0px))' } : undefined}
        >
          {children}
        </div>
      </main>

      {showNav && (
        <div
          data-app-nav
          className="fixed bottom-0 left-0 right-0 z-50 flex justify-center px-6"
          style={{
            paddingBottom: `calc(1rem + env(safe-area-inset-bottom, 0px))`,
            paddingTop: '0.75rem',
            background: 'var(--app-bg)',
            transform: (isAnyModalOpen || keyboardOpen) ? 'translateY(120%)' : 'translateY(0)',
            transition: 'transform 0.25s ease',
            pointerEvents: (isAnyModalOpen || keyboardOpen) ? 'none' : 'auto',
          }}
        >
          <nav
            className="rounded-full px-6 py-3 flex items-center gap-6 border-2"
            style={{
              background: 'var(--app-nav)',
              backdropFilter: 'blur(12px)',
              borderColor: 'rgba(201, 169, 98, 0.30)',
              boxShadow: '0 0 20px rgba(201, 169, 98, 0.10)',
            }}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentPageName === item.page;
              const isProfile = item.page === 'Profile';
              const showAvatar = isProfile && userProfile?.pfp_url;
              return (
                <Link
                  key={item.page}
                  to={createPageUrl(item.page)}
                  className="flex flex-col items-center gap-1 transition-all duration-200 hover:scale-105"
                >
                  {showAvatar ? (
                    <div className={`w-6 h-6 rounded-full overflow-hidden border-2 transition-all duration-200 ${isActive ? 'border-[#C9A962]' : 'border-[#C9A962]/40'}`}>
                      <img src={userProfile.pfp_url} alt="Profile" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    </div>
                  ) : (
                    <Icon
                      className={`w-6 h-6 transition-colors duration-200 ${
                        isActive
                          ? 'text-[color:var(--app-gold)]'
                          : 'text-[color:var(--app-gold)]/60 hover:text-[color:var(--app-gold)]'
                      }`}
                      strokeWidth={isActive ? 2.5 : 1.5}
                    />
                  )}
                  <span
                    className={`text-[11px] font-medium transition-colors duration-200 ${
                      isActive
                        ? 'text-[color:var(--app-gold)]'
                        : 'text-[color:var(--app-gold)]/60'
                    }`}
                    style={{ fontFamily: "'Inter', sans-serif" }}
                  >
                    {item.name}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </div>
  );
}