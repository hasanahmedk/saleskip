'use client';

import { memo, useEffect, useRef, type CSSProperties } from 'react';
import { Mail } from 'lucide-react';

import { cn } from '@/lib/utils';

/**
 * ProfileCard — vendored from React Bits (ProfileCard, JavaScript + CSS
 * variant) and adapted to this app. Presentation lives in
 * src/styles/profile-card.css.
 *
 * What changed from the source, and why:
 *
 *   - TypeScript types throughout.
 *   - The contact button's icon comes from lucide-react rather than
 *     @hugeicons/react. The app already draws every icon from one set, and
 *     adding two packages to render a single envelope would break that.
 *   - `settingsRef.current = settings` moved out of the render body into
 *     the post-render effect: React 19's `react-hooks/refs` rule rejects
 *     writing a ref while rendering.
 */

type Theme = 'dark' | 'light';

const THEMES: Record<Theme, Record<string, string>> = {
  dark: {
    '--pc-frame': 'rgba(38, 35, 46, 0.66)',
    '--pc-frame-edge': 'rgba(255, 255, 255, 0.08)',
    '--pc-frame-highlight': 'rgba(255, 255, 255, 0.07)',
    '--pc-frame-shadow':
      '0 22px 44px -20px rgba(0, 0, 0, 0.8), 0 6px 16px -8px rgba(0, 0, 0, 0.5)',
    '--pc-tile': 'linear-gradient(180deg, #3a3644 0%, #27242f 100%)',
    '--pc-tile-edge': 'rgba(255, 255, 255, 0.07)',
    '--pc-tile-highlight': 'rgba(255, 255, 255, 0.12)',
    '--pc-tile-shadow': '0 4px 10px -4px rgba(0, 0, 0, 0.7)',
    '--pc-ink': '#f4f4f5',
    '--pc-muted': 'rgba(244, 244, 245, 0.6)',
    '--pc-hover': 'brightness(1.12)',
    '--pc-press': 'brightness(0.8)',
    '--pc-shade': 'rgba(0, 0, 0, 0.4)',
  },
  light: {
    '--pc-frame': 'rgba(240, 240, 243, 0.8)',
    '--pc-frame-edge': 'rgba(24, 24, 27, 0.07)',
    '--pc-frame-highlight': 'rgba(255, 255, 255, 0.95)',
    '--pc-frame-shadow':
      '0 22px 44px -22px rgba(24, 24, 27, 0.3), 0 6px 16px -10px rgba(24, 24, 27, 0.16)',
    '--pc-tile': 'linear-gradient(180deg, #ffffff 0%, #f6f6f8 100%)',
    '--pc-tile-edge': 'rgba(24, 24, 27, 0.08)',
    '--pc-tile-highlight': 'rgba(255, 255, 255, 1)',
    '--pc-tile-shadow': '0 4px 10px -5px rgba(24, 24, 27, 0.25)',
    '--pc-ink': '#27272a',
    '--pc-muted': 'rgba(39, 39, 42, 0.6)',
    '--pc-hover': 'brightness(0.97)',
    '--pc-press': 'brightness(0.92)',
    '--pc-shade': 'rgba(24, 24, 27, 0.14)',
  },
};

const FOILS: Record<Theme, Record<string, string>> = {
  dark: {
    '--pc-blend': 'color-dodge',
    '--pc-holo-filter': 'hue-rotate(0deg)',
    '--pc-sheen': 'rgba(255, 255, 255, 0.16)',
  },
  light: {
    '--pc-blend': 'multiply',
    '--pc-holo-filter': 'invert(1) hue-rotate(180deg)',
    '--pc-sheen': 'rgba(255, 255, 255, 0)',
  },
};

const GRAIN = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='500' height='500'><filter id='g' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0.55 0 0 0 -0.24 0.55 0 0 0 -0.24 0.55 0 0 0 -0.24 0 0 0 0 1'/></filter><rect width='100%' height='100%' filter='url(#g)'/></svg>"
)}")`;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Luminance test for a hex colour; null when the value is not one. */
function isDark(color: string): boolean | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return null;
  const raw = match[1];
  const hex =
    raw.length === 3 ? raw.replace(/./g, (digit) => digit + digit) : raw;
  const channel = (index: number) =>
    parseInt(hex.slice(index, index + 2), 16) / 255;
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4) < 0.5;
}

export interface ProfileCardProps {
  /** Portrait shown on the card. */
  avatarUrl?: string;
  /** Tileable pattern, like a logo pattern. The holo foil shows only through it. */
  iconUrl?: string;
  /** Small round image next to the handle. Hidden when not set. */
  miniAvatarUrl?: string;
  /** Name shown over the portrait. Pass '' to render none. */
  name?: string;
  /** Role shown under the name. Pass '' to render none. */
  title?: string;
  /** Shown in the footer, without the @. */
  handle?: string;
  status?: string;
  statusColor?: string;
  contactText?: string;
  /** Shows the footer with the handle, status and contact button. */
  showUserInfo?: boolean;
  onContactClick?: () => void;
  theme?: Theme;
  /** Colour behind the portrait. Shows around cut-out photos. */
  backdropColor?: string;
  /** Corner radius of the photo, in px. */
  radius?: number;
  /** Strength of the holographic foil, 0 to 1. */
  holo?: number;
  /** Strength of the light that follows the cursor, 0 to 1. */
  glare?: number;
  enableTilt?: boolean;
  /** Largest tilt angle, in degrees. */
  tiltStrength?: number;
  /** How far the portrait shifts as the card tilts, in px. */
  parallax?: number;
  /** Tilts with the motion of the phone after a tap. Needs HTTPS. */
  enableMobileTilt?: boolean;
  mobileTiltSensitivity?: number;
  /** Catches the light once as the card appears, then settles. */
  intro?: boolean;
  className?: string;
}

interface Engine {
  aim: (nx: number, ny: number, on?: boolean) => void;
  release: () => void;
  write: () => void;
}

interface Axis {
  p: number;
  v: number;
  target: number;
}

interface Settings {
  enableTilt: boolean;
  tiltStrength: number;
  parallax: number;
  mobileTiltSensitivity: number;
  intro: boolean;
}

/** iOS asks for device-motion access on the first tap. */
type DeviceOrientationCtor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

function ProfileCard({
  avatarUrl = '',
  iconUrl,
  miniAvatarUrl,
  name = 'Javi A. Torres',
  title = 'Software Engineer',
  handle = 'javicodes',
  status = 'Online',
  statusColor = '#22c55e',
  contactText = 'Contact',
  showUserInfo = true,
  onContactClick,
  theme = 'dark',
  backdropColor,
  radius = 16,
  holo = 0.8,
  glare = 0.5,
  enableTilt = true,
  tiltStrength = 12,
  parallax = 8,
  enableMobileTilt = false,
  mobileTiltSensitivity = 5,
  intro = true,
  className,
}: ProfileCardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const settings: Settings = {
    enableTilt,
    tiltStrength,
    parallax,
    mobileTiltSensitivity,
    intro,
  };
  const settingsRef = useRef(settings);

  // Runs after every render, so the engine never reads a stale settings
  // object.
  useEffect(() => {
    settingsRef.current = settings;
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    const size = { width: root.offsetWidth, height: root.offsetHeight };
    const x: Axis = { p: 0, v: 0, target: 0 };
    const y: Axis = { p: 0, v: 0, target: 0 };
    const light = { p: 0, target: 0 };
    let raf = 0;
    let last = 0;
    let slowUntil = 0;
    let touchId: number | null = null;

    const write = () => {
      const {
        enableTilt: tiltOn,
        tiltStrength: strength,
        parallax: depth,
      } = settingsRef.current;
      const angle = tiltOn && !reduced ? strength : 0;
      const tilt = Math.min(1, Math.hypot(x.p, y.p));
      const style = root.style;
      style.setProperty(
        '--pc-light-x',
        `${((x.p + 1) * 0.5 * size.width).toFixed(1)}px`
      );
      style.setProperty(
        '--pc-light-y',
        `${((y.p + 1) * 0.5 * size.height).toFixed(1)}px`
      );
      style.setProperty('--pc-pointer-x', `${((x.p + 1) * 50).toFixed(2)}%`);
      style.setProperty('--pc-pointer-y', `${((y.p + 1) * 50).toFixed(2)}%`);
      style.setProperty('--pc-band-x', `${(50 + x.p * 15).toFixed(2)}%`);
      style.setProperty('--pc-band-y', `${(50 + y.p * 15).toFixed(2)}%`);
      style.setProperty('--pc-rotate-x', `${(y.p * angle).toFixed(3)}deg`);
      style.setProperty('--pc-rotate-y', `${(-x.p * angle).toFixed(3)}deg`);
      style.setProperty(
        '--pc-shift-x',
        `${(x.p * (reduced ? 0 : depth)).toFixed(2)}px`
      );
      style.setProperty(
        '--pc-shift-y',
        `${(y.p * (reduced ? 0 : depth)).toFixed(2)}px`
      );
      style.setProperty('--pc-reach', tilt.toFixed(4));
      style.setProperty('--pc-tilt', (tilt * light.p).toFixed(4));
      style.setProperty('--pc-active', light.p.toFixed(4));
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      const slow = now < slowUntil;
      const stiffness = slow ? 24 : 120;
      const damping = slow ? 9 : 16;
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        for (const axis of [x, y]) {
          axis.v += (stiffness * (axis.target - axis.p) - damping * axis.v) * h;
          axis.p += axis.v * h;
        }
      }
      const tau = light.target > light.p ? 0.18 : slow ? 0.9 : 0.45;
      light.p += (light.target - light.p) * (1 - Math.exp(-dt / tau));
      write();
      const moving =
        Math.abs(x.target - x.p) > 0.0005 ||
        Math.abs(y.target - y.p) > 0.0005 ||
        Math.abs(x.v) > 0.0005 ||
        Math.abs(y.v) > 0.0005 ||
        Math.abs(light.target - light.p) > 0.002;
      if (moving) {
        raf = requestAnimationFrame(frame);
      } else {
        x.p = x.target;
        y.p = y.target;
        light.p = light.target;
        write();
        raf = 0;
      }
    };

    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const aim = (nx: number, ny: number, on = true) => {
      x.target = clamp(nx, -1, 1);
      y.target = clamp(ny, -1, 1);
      light.target = on ? 1 : 0;
      slowUntil = 0;
      wake();
    };

    const aimAt = (event: PointerEvent) => {
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      aim(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        ((event.clientY - rect.top) / rect.height) * 2 - 1
      );
    };

    const release = () => aim(0, 0, false);

    const onEnter = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') aimAt(event);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || event.pointerId === touchId) {
        aimAt(event);
      }
    };
    const onLeave = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') release();
    };
    const onDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') return;
      touchId = event.pointerId;
      aimAt(event);
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== touchId) return;
      touchId = null;
      release();
    };

    root.addEventListener('pointerenter', onEnter);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);

    const observer = new ResizeObserver(() => {
      size.width = root.offsetWidth;
      size.height = root.offsetHeight;
      write();
    });
    observer.observe(root);

    engineRef.current = { aim, release, write };

    if (settingsRef.current.intro && !reduced) {
      x.p = 0.62;
      y.p = -0.55;
      light.p = 1;
      slowUntil = performance.now() + 1400;
      write();
      wake();
    } else {
      write();
    }

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      root.removeEventListener('pointerenter', onEnter);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onUp);
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.write();
  }, [enableTilt, tiltStrength, parallax]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !enableMobileTilt) return;

    let listening = false;
    const onOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta == null || event.gamma == null) return;
      const sensitivity = settingsRef.current.mobileTiltSensitivity;
      engineRef.current?.aim(
        (event.gamma * sensitivity) / 150,
        ((event.beta - 20) * sensitivity) / 150
      );
    };
    const listen = () => {
      if (listening) return;
      listening = true;
      window.addEventListener('deviceorientation', onOrientation);
    };
    const onClick = () => {
      const motion = window.DeviceOrientationEvent as
        DeviceOrientationCtor | undefined;
      if (motion && typeof motion.requestPermission === 'function') {
        motion
          .requestPermission()
          .then((state) => {
            if (state === 'granted') listen();
          })
          .catch(() => {});
      } else {
        listen();
      }
    };

    root.addEventListener('click', onClick);
    return () => {
      root.removeEventListener('click', onClick);
      window.removeEventListener('deviceorientation', onOrientation);
    };
  }, [enableMobileTilt]);

  const palette: Theme = theme === 'light' ? 'light' : 'dark';
  const foil: Theme = backdropColor
    ? (isDark(backdropColor) ?? palette === 'dark')
      ? 'dark'
      : 'light'
    : palette;
  const backdrop = backdropColor
    ? `linear-gradient(180deg, color-mix(in srgb, ${backdropColor}, #ffffff 12%) 0%, color-mix(in srgb, ${backdropColor}, #000000 18%) 100%)`
    : 'var(--pc-tile)';

  const styleVars: Record<string, string | number> = {
    ...THEMES[palette],
    ...FOILS[foil],
    '--pc-radius': `${Math.max(0, radius)}px`,
    '--pc-backdrop': backdrop,
    '--pc-holo': clamp(holo, 0, 1),
    '--pc-glare': clamp(glare, 0, 1),
    '--pc-parallax': `${Math.max(0, parallax)}px`,
    '--pc-status': statusColor,
    '--pc-grain': GRAIN,
    '--pc-pattern': iconUrl
      ? `url("${iconUrl}")`
      : 'linear-gradient(#000, #000)',
    '--pc-pattern-size': iconUrl ? '180% auto' : '100% 100%',
    '--pc-holo-gain': iconUrl ? 1.25 : 0.75,
    '--pc-holo-detail': iconUrl && foil === 'dark' ? 1 : 0,
  };

  return (
    <div
      ref={rootRef}
      className={cn('profile-card', className)}
      style={styleVars as CSSProperties}
    >
      <div className="profile-card__body">
        <div className="profile-card__tile">
          <span className="profile-card__sheen" />
          <span className="profile-card__holo">
            <span className="profile-card__holo-glow" />
            <span className="profile-card__holo-shift" />
          </span>
          {avatarUrl && (
            // The portrait is a decorative object inside a card whose whole
            // point is a parallax transform; next/image would wrap it in a
            // span that breaks that.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="profile-card__photo"
              src={avatarUrl}
              alt={name || ''}
              loading="lazy"
              draggable={false}
            />
          )}
          {(name || title) && (
            <>
              <span className="profile-card__scrim" />
              <div className="profile-card__info">
                {name && <h3 className="profile-card__name">{name}</h3>}
                {title && <p className="profile-card__title">{title}</p>}
              </div>
            </>
          )}
          <span className="profile-card__tile-rim" />
        </div>

        {showUserInfo && (
          <div className="profile-card__footer">
            {miniAvatarUrl && (
              <span className="profile-card__avatar">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={miniAvatarUrl}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
              </span>
            )}
            <div className="profile-card__meta">
              {handle && (
                <span className="profile-card__handle">@{handle}</span>
              )}
              {status && <span className="profile-card__status">{status}</span>}
            </div>
            {contactText && (
              <button
                type="button"
                className="profile-card__contact"
                onClick={onContactClick}
                aria-label={name ? `${contactText} ${name}` : contactText}
              >
                <Mail className="size-4" strokeWidth={1.8} aria-hidden />
                {contactText}
              </button>
            )}
          </div>
        )}

        <span className="profile-card__glare" />
        <span className="profile-card__shade" />
        <span className="profile-card__rim" />
      </div>
    </div>
  );
}

export default memo(ProfileCard);
