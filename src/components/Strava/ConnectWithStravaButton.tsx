import { Loader2 } from 'lucide-react';

interface ConnectWithStravaButtonProps {
  disabled?: boolean;
  connecting?: boolean;
  onClick: () => void;
}

/**
 * Official-style "Connect with Strava" button following Strava Brand Guidelines:
 * #FC4C02 fill, 48px height (@1x), white Strava double-chevron mark & bold lockup.
 */
export function ConnectWithStravaButton({
  disabled = false,
  connecting = false,
  onClick,
}: ConnectWithStravaButtonProps) {
  return (
    <button
      type="button"
      className="strava-connect-svg-btn"
      disabled={disabled || connecting}
      onClick={onClick}
      aria-label="Connect with Strava"
    >
      {connecting ? (
        <span className="strava-connect-loading">
          <Loader2 size={18} className="strava-spin" />
          <span>Connecting to Strava…</span>
        </span>
      ) : (
        <svg
          width="193"
          height="48"
          viewBox="0 0 193 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-hidden="true"
        >
          <rect width="193" height="48" rx="6" fill="#FC4C02" />
          <path
            d="M25.6 28.4L29.5 20.6L33.4 28.4H37.8L29.5 11.8L21.2 28.4H25.6ZM35.8 31.8L33.4 27H29.4L35.8 39.8L42.2 27H38.2L35.8 31.8Z"
            fill="#FFFFFF"
          />
          <text
            x="51"
            y="22"
            fill="#FFFFFF"
            fontFamily="Inter, -apple-system, BlinkMacSystemFont, sans-serif"
            fontSize="11.5"
            fontWeight="500"
            letterSpacing="0.01em"
          >
            Connect with
          </text>
          <text
            x="51"
            y="36.5"
            fill="#FFFFFF"
            fontFamily="Inter, -apple-system, BlinkMacSystemFont, sans-serif"
            fontSize="15.5"
            fontWeight="800"
            letterSpacing="0.09em"
          >
            STRAVA
          </text>
        </svg>
      )}
    </button>
  );
}

export function PoweredByStravaBadge() {
  return (
    <span className="strava-powered-badge" aria-label="Powered by Strava">
      <svg
        width="12"
        height="14"
        viewBox="0 0 16 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M6.8 11.2L9.2 6.4L11.6 11.2H14.6L9.2 0.4L3.8 11.2H6.8ZM11.8 14.2L10.3 11.2H7.9L11.8 19L15.7 11.2H13.3L11.8 14.2Z"
          fill="#FC4C02"
        />
      </svg>
      <span>POWERED BY</span>
      <strong>STRAVA</strong>
    </span>
  );
}
