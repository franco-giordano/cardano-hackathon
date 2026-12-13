// The few icons the screens use, drawn inline so they need no icon font and
// never flash as text while one loads. 24 px grid, stroked in the text colour.

const STROKES = {
  // A shop front with its awning.
  shop: (
    <>
      <path d="M3 9.500 4.800 4h14.400L21 9.500" />
      <path d="M3 9.500a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
      <path d="M5 12.500V20h14v-7.500" />
      <path d="M10 20v-4h4v4" />
    </>
  ),
  // A compass: looking around the neighbourhood.
  explore: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.500 8.500-2 5-5 2 2-5 5-2Z" />
    </>
  ),
  // A ticket with its notches: the credits a person holds.
  credits: (
    <>
      <path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4V6Z" />
      <path d="M14 6v2.500M14 11v2M14 15.500V18" />
    </>
  ),
  // A shield with a check: the buyer's protection.
  protected: (
    <>
      <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </>
  ),
  back: (
    <>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </>
  ),
  // Viewfinder corners around a code, for scanning a customer's QR.
  scan: (
    <>
      <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
      <path d="M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 13v3h2" />
    </>
  ),
  done: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  // A padlock: something the shop cannot choose yet.
  lock: (
    <>
      <path d="M6 11h12v9H6z" />
      <path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3" />
    </>
  ),
  // A clock: how long a raise still runs.
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  // A map pin: where the shop is.
  pin: (
    <>
      <path d="M12 21s-6.500-5.600-6.500-10.500a6.500 6.500 0 0 1 13 0C18.500 15.400 12 21 12 21Z" />
      <circle cx="12" cy="10.500" r="2.300" />
    </>
  ),
  // A closed wallet with its clasp.
  wallet: (
    <>
      <path d="M4 7.500A2.500 2.500 0 0 1 6.500 5H17v3" />
      <path d="M4 7.500V17a2 2 0 0 0 2 2h14V8H6.500A2.500 2.500 0 0 1 4 7.500Z" />
      <path d="M16 13.500h.010" />
    </>
  ),
} as const;

export type IconName = keyof typeof STROKES;

export function Icon({
  name,
  className,
}: {
  name: IconName;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {STROKES[name]}
    </svg>
  );
}
