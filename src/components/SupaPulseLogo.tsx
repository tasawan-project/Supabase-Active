import React, { useId } from 'react';

interface SupaPulseLogoProps {
  className?: string;
}

export const SupaPulseLogo: React.FC<SupaPulseLogoProps> = ({
  className = 'w-8 h-8',
}) => {
  const gradientId = useId();

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="0"
          y1="0"
          x2="0"
          y2="512"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="55%" stopColor="#059669" />
          <stop offset="100%" stopColor="#065f46" />
        </linearGradient>
      </defs>

      <rect x="16" y="16" width="480" height="480" rx="112" fill={`url(#${gradientId})`} />

      {/* Database Cylinder */}
      <ellipse cx="256" cy="176" rx="86" ry="26" stroke="#ffffff" strokeWidth="22" />
      <path
        d="M170 176v56M342 176v56M170 292v44c0 14.36 38.5 26 86 26s86-11.64 86-26v-44"
        stroke="#ffffff"
        strokeWidth="22"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Pulse Waveform */}
      <path
        d="M138 262h48l24-38 26 66 26-102 26 92 20-34 16 16h50"
        stroke="#ffffff"
        strokeWidth="22"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
