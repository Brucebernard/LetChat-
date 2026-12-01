import React from 'react';

export default function LeafSendIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
    >
      <path
        d="M20.5 3.5C13.5 3.5 7.2 6.8 4.8 12.6C3.9 14.8 4.1 17.3 5.4 19.1C7.2 20.4 9.7 20.6 11.9 19.7C17.7 17.3 20.5 10.5 20.5 3.5Z"
        fill="rgba(255,255,255,0.22)"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 19.5C8.5 15.5 13 11.2 18.5 6.2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}
